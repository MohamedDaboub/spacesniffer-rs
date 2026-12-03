/**
 * Panneau d'analyse de sécurité.
 *
 * Le backend (`src-tauri/src/security.rs`) émet ses constats **au fil de l'eau**
 * plutôt qu'en bloc à la fin : une analyse complète dure plusieurs minutes, et
 * une barre de progression muette pendant tout ce temps donne l'impression que
 * rien ne se passe. La liste se remplit donc pendant que le scan tourne, et le
 * bouton « Stop » reste actif du début à la fin.
 */

import * as fmt from "./format.js";
import { t, lang } from "./i18n.js";
import { icon, hydrate, SEVERITY_ICON } from "./icons.js";

const $ = (id) => document.getElementById(id);

/** Gravités, de la plus grave à la plus anodine — c'est aussi l'ordre du tri. */
const SEVERITIES = ["critical", "high", "medium", "low", "info"];
const severityLabel = (k) => t(`sec.${k}`) || k;

let deps = null;
let el = null;
const state = {
  running: false,
  filter: "all",
  findings: [],
  report: null,
  defender: null, // dernier état lu, rejoué au changement de langue
  bound: false,
};

/**
 * @param {object} d  { backend, toast, escapeHtml, currentPath }
 */
export function init(d) {
  deps = d;
  el = {
    modal: $("security"),
    close: $("security-close"),
    defender: $("sec-defender"),
    full: $("btn-sec-full"),
    path: $("sec-path"),
    pathBtn: $("btn-sec-path"),
    stop: $("btn-sec-stop"),
    optDefender: $("sec-opt-defender"),
    optDeep: $("sec-opt-deep"),
    optSystem: $("sec-opt-system"),
    progress: $("sec-progress"),
    phase: $("sec-phase"),
    step: $("sec-step"),
    barFill: $("sec-bar-fill"),
    current: $("sec-current"),
    summary: $("sec-summary"),
    filters: $("sec-filters"),
    findings: $("sec-findings"),
    notes: $("sec-notes"),
  };

  if (!state.bound) {
    bind();
    state.bound = true;
  }
}

function bind() {
  el.close.addEventListener("click", close);
  el.modal.addEventListener("click", (e) => {
    // Fermer en cliquant à côté, mais jamais pendant une analyse : le clic
    // serait interprété comme un abandon silencieux.
    if (e.target === el.modal && !state.running) close();
  });
  el.full.addEventListener("click", () => start("full"));
  el.pathBtn.addEventListener("click", () => start("path"));
  el.path.addEventListener("keydown", (e) => {
    if (e.key === "Enter") start("path");
  });
  el.stop.addEventListener("click", stop);

  el.filters.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-sev]");
    if (!chip) return;
    state.filter = chip.dataset.sev;
    renderFilters();
    renderFindings();
  });

  el.findings.addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]");
    if (act) {
      e.stopPropagation();
      runAction(act.dataset.act, act.dataset.path || "");
      return;
    }
    const li = e.target.closest("li.finding");
    if (li) li.classList.toggle("open");
  });

  deps.backend.onSecurity({
    progress: onProgress,
    finding: onFinding,
    done: onDone,
  });
}

/* ═══════════════════════════════ Ouverture ═══════════════════════════════ */

export function open() {
  el.modal.hidden = false;
  if (!el.path.value) el.path.value = deps.currentPath() || "";
  el.path.focus();
  refreshDefender();
}

export function close() {
  if (state.running) {
    deps.toast(t("sec.busyClose"), true);
    return;
  }
  el.modal.hidden = true;
}

export const isOpen = () => !el.modal.hidden;
export const isRunning = () => state.running;

/**
 * Rejoue tout ce que ce panneau construit en JavaScript après un changement de
 * langue. Appelé par `app.js`, qui s'occupe déjà du HTML statique.
 */
export function relocalize() {
  if (!el) return;
  if (state.defender) renderDefender(state.defender);
  if (state.report) {
    renderSummary(state.report);
    renderNotes(state.report);
  }
  if (state.findings.length) {
    renderFilters();
    renderFindings();
  }
}

async function refreshDefender() {
  el.defender.innerHTML = `<div class="sec-loading">${icon("spinner", 14)}<span>${deps.escapeHtml(
    t("sec.loadingState")
  )}</span></div>`;
  try {
    const status = await deps.backend.securityStatus();
    state.defender = status;
    renderDefender(status);
  } catch (e) {
    el.defender.innerHTML = `<div class="sec-line err">${deps.escapeHtml(msg(e))}</div>`;
  }
}

/** Trois états, trois couleurs : actif, dégradé, absent. */
function renderDefender(d) {
  if (!d || (!d.available && d.error)) {
    el.defender.innerHTML = `<div class="sec-line warn">${icon("warn", 14)}<span>${deps.escapeHtml(
      d?.error || t("sec.stateUnavailable")
    )}</span></div>`;
    return;
  }
  const rows = [];
  // Trois issues distinctes — activé, désactivé, indéterminé — et un libellé
  // volontairement criard pour la protection temps réel coupée : c'est la seule
  // ligne de ce tableau qui appelle une action immédiate.
  const bool = (v, on, off) =>
    v === true ? ["ok", on] : v === false ? ["err", off] : ["dim", t("sec.unknown")];

  const [rtKind, rtText] = bool(d.realtimeEnabled, t("sec.on"), t("sec.offLoud"));
  rows.push([t("sec.realtime"), rtKind, rtText]);
  const [tpKind, tpText] = bool(d.tamperProtection, t("sec.on"), t("sec.off"));
  rows.push([t("sec.tamper"), tpKind, tpText]);
  rows.push([
    t("sec.signatures"),
    d.signatureAgeDays > 7 ? "warn" : "ok",
    d.signatureVersion
      ? `${d.signatureVersion}${
          d.signatureAgeDays !== null && d.signatureAgeDays !== undefined
            ? ` — ${t("sec.days", { n: d.signatureAgeDays })}`
            : ""
        }`
      : t("sec.signaturesUnknown"),
  ]);
  if (d.lastQuickScan) rows.push([t("sec.lastQuick"), "dim", d.lastQuickScan]);
  if (d.firewallOff?.length) {
    rows.push([t("sec.firewallOff"), "err", d.firewallOff.join(", ")]);
  }

  const pill =
    rtKind === "ok" ? "sec.pillActive" : rtKind === "err" ? "sec.pillInactive" : "sec.pillPartial";
  el.defender.innerHTML = `
    <div class="sec-card-head">${icon("admin", 15)}<b>Windows Defender</b>
      <span class="sec-pill ${rtKind}">${deps.escapeHtml(t(pill))}</span>
    </div>
    <div class="sec-grid">
      ${rows
        .map(
          ([k, kind, v]) =>
            `<span>${deps.escapeHtml(k)}</span><b class="${kind}">${deps.escapeHtml(v)}</b>`
        )
        .join("")}
    </div>`;
}

/* ═════════════════════════════════ Analyse ═══════════════════════════════ */

async function start(mode) {
  if (state.running) return;
  const path = el.path.value.trim();
  if (mode === "path" && !path) {
    deps.toast(t("sec.pickFolder"), true);
    el.path.focus();
    return;
  }

  state.running = true;
  state.findings = [];
  state.report = null;
  state.filter = "all";
  setBusy(true);
  el.findings.innerHTML = "";
  el.summary.hidden = true;
  el.notes.hidden = true;
  el.filters.hidden = true;
  el.progress.hidden = false;
  el.phase.textContent = t("sec.prep");
  el.step.textContent = "";
  el.current.textContent = mode === "path" ? path : t("sec.riskZones");
  el.barFill.style.width = "4%";

  const req = {
    mode,
    path,
    useDefender: el.optDefender.checked,
    deepDefender: el.optDeep.checked,
    systemChecks: el.optSystem.checked,
  };

  try {
    // Le rapport final arrive aussi par `security://done` : on ignore la valeur
    // de retour, le rendu est déjà fait par le gestionnaire d'événement.
    await deps.backend.securityScan(req);
  } catch (e) {
    el.progress.hidden = true;
    el.summary.hidden = false;
    el.summary.innerHTML = `<div class="sec-line err">${icon("danger", 14)}<span>${deps.escapeHtml(
      msg(e)
    )}</span></div>`;
  } finally {
    state.running = false;
    setBusy(false);
  }
}

function stop() {
  if (!state.running) return;
  el.phase.textContent = t("sec.stopping");
  deps.backend.securityCancel();
}

function setBusy(busy) {
  el.full.disabled = busy;
  el.pathBtn.disabled = busy;
  el.path.disabled = busy;
  el.optDefender.disabled = busy;
  el.optDeep.disabled = busy;
  el.optSystem.disabled = busy;
  el.stop.hidden = !busy;
}

function onProgress(p) {
  if (!state.running) return;
  el.phase.textContent = p.phaseLabel || t("sec.running");
  el.step.textContent = t("sec.step", {
    step: p.step,
    steps: p.steps,
    n: fmt.count(p.scanned),
  });
  el.current.textContent = p.current || " ";
  const ratio = p.steps ? Math.min(1, (p.step - 0.5) / p.steps) : 0.5;
  el.barFill.style.width = `${Math.max(4, ratio * 100).toFixed(0)}%`;
}

function onFinding(f) {
  state.findings.push(f);
  el.filters.hidden = false;
  renderFilters();
  // Le constat n'est ajouté au DOM que s'il passe le filtre courant ; sinon le
  // compteur de la puce suffit à signaler qu'il existe.
  if (state.filter === "all" || state.filter === f.severity) {
    el.findings.insertAdjacentHTML("beforeend", findingHtml(f));
    hydrate(el.findings.lastElementChild);
  }
}

function onDone(report) {
  state.report = report;
  state.findings = report.findings;
  el.progress.hidden = true;
  renderSummary(report);
  renderFilters();
  renderFindings();
  renderNotes(report);
}

/* ═════════════════════════════════ Rendu ═════════════════════════════════ */

function renderSummary(r) {
  const c = r.counts || {};
  const total = r.findings.length;
  const worst = SEVERITIES.find((k) => c[k] > 0);
  const verdict = r.cancelled
    ? ["dim", t("sec.cancelledTitle"), t("sec.cancelledDesc")]
    : !total
      ? ["ok", t("sec.cleanTitle"), t("sec.cleanDesc")]
      : worst === "critical" || worst === "high"
        ? ["err", t("sec.foundTitle", { n: total }), t("sec.badDesc")]
        : ["warn", t("sec.foundTitle", { n: total }), t("sec.warnDesc")];

  el.summary.hidden = false;
  el.summary.innerHTML = `
    <div class="sec-verdict ${verdict[0]}">
      ${icon(verdict[0] === "ok" ? "check" : verdict[0] === "err" ? "danger" : "warn", 16)}
      <b>${deps.escapeHtml(verdict[1])}</b>
      <span>${deps.escapeHtml(verdict[2])}</span>
    </div>
    <div class="sec-meta">
      ${deps.escapeHtml(
        t("sec.meta", {
          files: fmt.count(r.scannedFiles),
          hashes: fmt.count(r.hashedFiles),
          time: fmt.duration(r.durationMs),
        })
      )} · ${deps.escapeHtml(t(r.elevated ? "sec.admin" : "sec.userRights"))}
      <br /><span class="dim">${deps.escapeHtml(
        t("sec.scope", { targets: r.targets.join(" · ") || "—" })
      )}</span>
    </div>`;
}

function renderFilters() {
  const counts = { all: state.findings.length };
  for (const k of SEVERITIES) counts[k] = 0;
  for (const f of state.findings) counts[f.severity] = (counts[f.severity] || 0) + 1;

  const chips = ["all", ...SEVERITIES]
    .filter((k) => k === "all" || counts[k] > 0)
    .map(
      (k) =>
        `<button type="button" data-sev="${k}" class="chip ${k}${
          state.filter === k ? " on" : ""
        }">${deps.escapeHtml(k === "all" ? t("sec.all") : severityLabel(k))} <b>${
          counts[k]
        }</b></button>`
    )
    .join("");
  el.filters.innerHTML = chips;
  el.filters.hidden = !state.findings.length;
}

function renderFindings() {
  const list = state.findings.filter(
    (f) => state.filter === "all" || f.severity === state.filter
  );
  if (!list.length) {
    el.findings.innerHTML = `<li class="sec-empty">${deps.escapeHtml(t("sec.emptyCat"))}</li>`;
    return;
  }
  // Le moteur d'analyse rédige ses constats en français : une note l'annonce
  // plutôt que de laisser l'utilisateur croire à un bug d'affichage.
  const note =
    lang() === "fr"
      ? ""
      : `<li class="sec-empty">${deps.escapeHtml(t("sec.langNote"))}</li>`;
  el.findings.innerHTML = note + list.map(findingHtml).join("");
  hydrate(el.findings);
}

function findingHtml(f) {
  const esc = deps.escapeHtml;
  const actions = [];
  if (f.onDisk) {
    actions.push(
      `<button class="btn small" data-act="reveal" data-path="${esc(f.path)}" data-icon="folder">${esc(t("sec.reveal"))}</button>`
    );
  }
  if (f.path) {
    actions.push(
      `<button class="btn small" data-act="copy" data-path="${esc(f.path)}" data-icon="copy">${esc(t("sec.copyPath"))}</button>`
    );
  }

  return `
    <li class="finding sev-${esc(f.severity)}">
      <div class="f-head">
        <i class="f-dot">${icon(SEVERITY_ICON[f.severity] || "info", 13)}</i>
        <span class="f-title">${esc(f.title)}</span>
        <span class="f-badge">${esc(severityLabel(f.severity))}</span>
      </div>
      ${f.path ? `<div class="f-path">${esc(f.path)}</div>` : ""}
      <div class="f-body">
        <p class="f-detail">${esc(f.detail)}</p>
        ${f.evidence ? `<pre class="f-evidence">${esc(f.evidence)}</pre>` : ""}
        ${f.sha256 ? `<div class="f-hash">SHA-256 · ${esc(f.sha256)}</div>` : ""}
        <div class="f-advice"><b>${esc(t("sec.whatToDo"))}</b>${esc(f.advice)}</div>
        <div class="f-src">${esc(t("sec.control", { label: f.checkLabel, key: f.check }))}</div>
        ${actions.length ? `<div class="f-actions">${actions.join("")}</div>` : ""}
      </div>
    </li>`;
}

function renderNotes(r) {
  if (!r.notes?.length) {
    el.notes.hidden = true;
    return;
  }
  el.notes.hidden = false;
  el.notes.innerHTML = `<b>${deps.escapeHtml(t("sec.notesTitle"))}</b><ul>${r.notes
    .map((n) => `<li>${deps.escapeHtml(n)}</li>`)
    .join("")}</ul>`;
}

/* ════════════════════════════════ Actions ════════════════════════════════ */

function runAction(act, path) {
  if (!path) return;
  if (act === "reveal") {
    Promise.resolve(deps.backend.revealItem(path)).catch((e) => deps.toast(msg(e), true));
  } else if (act === "copy") {
    navigator.clipboard
      .writeText(path)
      .then(() => deps.toast(t("toast.copied")))
      .catch(() => deps.toast(t("toast.copyFailed"), true));
  }
}

const msg = (e) => String(e && e.message ? e.message : e);
