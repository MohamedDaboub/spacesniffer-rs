/** Orchestration de l'UI : scan, navigation, détails, assistant, actions. */

import { api, IS_TAURI } from "./api.js";
import { Treemap } from "./treemap.js";
import * as fmt from "./format.js";
import * as ai from "./assistant.js";
import * as sec from "./security.js";
import * as i18n from "./i18n.js";
import { t } from "./i18n.js";
import { icon, hydrate, BRAND_MARK, CATEGORY_ICON, VERDICT_ICON } from "./icons.js";

const $ = (id) => document.getElementById(id);

const el = {
  app: document.querySelector(".app"),
  brand: $("brand"),
  sidebar: $("sidebar"),
  sidebarToggle: $("btn-sidebar-toggle"),
  sidebarExpand: $("btn-sidebar-expand"),
  sidebarClose: $("btn-sidebar-close"),
  sidebarResizer: $("sidebar-resizer"),
  sidebarBackdrop: $("sidebar-backdrop"),
  path: $("path-input"),
  scan: $("btn-scan"),
  cancel: $("btn-cancel"),
  cancel2: $("btn-cancel-2"),
  search: $("search-input"),
  searchClear: $("btn-search-clear"),
  up: $("btn-up"),
  home: $("btn-home"),
  rescan: $("btn-rescan"),
  crumbs: $("crumbs"),
  dirsOnly: $("opt-dirs-only"),
  depth: $("opt-depth"),
  welcome: $("welcome"),
  drives: $("drives"),
  quick: $("quick"),
  stage: document.querySelector(".stage"),
  treemap: $("treemap"),
  scanning: $("scanning"),
  scTitle: $("sc-title"),
  scHint: $("sc-hint"),
  scFiles: $("sc-files"),
  scDirs: $("sc-dirs"),
  scBytes: $("sc-bytes"),
  scCurrent: $("sc-current"),
  error: $("error"),
  errorMsg: $("error-msg"),
  errorOk: $("btn-error-ok"),
  details: $("details"),
  actions: $("details-actions"),
  catBar: $("cat-bar"),
  legend: $("legend"),
  legendClear: $("btn-legend-clear"),
  list: $("list"),
  listTitle: $("list-title"),
  lockedPanel: $("locked-panel"),
  lockedLead: $("locked-lead"),
  lockedList: $("locked-list"),
  elevate: $("btn-elevate"),
  stRoot: $("st-root"),
  stSize: $("st-size"),
  stCount: $("st-count"),
  stDisk: $("st-disk"),
  stDiskFill: $("st-disk-fill"),
  stDiskLabel: $("st-disk-label"),
  tooltip: $("tooltip"),
  ctx: $("ctxmenu"),
  toast: $("toast"),
  // assistant
  aiEmpty: $("ai-empty"),
  aiPrompts: $("ai-prompts"),
  aiResult: $("ai-result"),
  aiForm: $("ai-form"),
  aiQuestion: $("ai-question"),
  aiSettings: $("btn-ai-settings"),
  // réglages
  settings: $("settings"),
  settingsBtn: $("btn-settings"),
  settingsClose: $("settings-close"),
  securityBtn: $("btn-security"),
  setTabs: $("set-tabs"),
  setLang: $("set-lang"),
  setDefaultDepth: $("set-default-depth"),
  setDefaultDirs: $("set-default-dirs"),
  setAnimations: $("set-animations"),
  setMode: $("set-mode"),
  setThreads: $("set-threads"),
  setFastScan: $("set-fast-scan"),
  setSkipHidden: $("set-skip-hidden"),
  setExcludes: $("set-excludes"),
  excludeChips: $("exclude-chips"),
  setProvider: $("set-provider"),
  setProviderNote: $("set-provider-note"),
  setUrl: $("set-url"),
  setNote: $("set-note"),
  setModel: $("set-model"),
  setModelNote: $("set-model-note"),
  modelList: $("model-list"),
  keyField: $("key-field"),
  setKey: $("set-key"),
  setKeyNote: $("set-key-note"),
  setStatus: $("set-status"),
  btnFetchModels: $("btn-fetch-models"),
  btnTest: $("btn-test"),
  btnSave: $("btn-save"),
};

const state = {
  backend: null,
  summary: null,
  view: null, // vue actuellement affichée (racine du zoom)
  trail: [],
  forwardStack: [],
  selected: null,
  details: null, // dernière fiche reçue, rejouée au changement de langue
  scanning: false,
  searching: false,
  activeCategory: null,
  answer: null, // dernière réponse de l'assistant, pour la re-rendre traduite
  answerQuestion: "",
};

/** Conversation en cours avec l'assistant, remise à zéro à chaque sélection. */
const chat = { nodeId: null, history: [], busy: false };

let tm = null;

/* ═════════════════════════════ Préférences d'affichage ════════════════════════ */

const PREFS_KEY = "spacesniffer.prefs";

/**
 * `scanMode` — `live` dessine la carte pendant l'exploration (le comportement
 * du SpaceSniffer d'origine), `final` attend la fin et affiche tout d'un coup.
 * Le défaut est `live` : c'est ce que la plupart des gens attendent d'un
 * analyseur de disque, et l'attente devant un écran figé est ce qui donne
 * l'impression que l'application est bloquée.
 */
const DEFAULT_PREFS = {
  scanMode: "live",
  defaultDepth: 3,
  defaultDirsOnly: false,
  animations: true,
  threads: 0,
  skipDeniedProbe: false,
  skipHidden: false,
  excludes: [],
  sidebarCollapsed: false,
  sidebarWide: false,
  sidebarWidth: 296,
};

function loadPrefs() {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) || "{}") };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function savePrefs(p) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  } catch {
    /* mode privé : les réglages ne valent que pour cette session */
  }
}

let prefs = loadPrefs();
if (window.innerWidth <= 820 && localStorage.getItem(PREFS_KEY) === null) {
  prefs.sidebarCollapsed = true;
}
const isLive = () => prefs.scanMode === "live";
const scanOpts = () => ({
  threads: Number(prefs.threads) || 0,
  skipDeniedProbe: Boolean(prefs.skipDeniedProbe),
  skipHidden: Boolean(prefs.skipHidden),
  excludes: Array.isArray(prefs.excludes) ? prefs.excludes : [],
});

const LEGEND = ["danger", "caution", "safe", "neutral"];
const PROMPTS = ["ai.prompt1", "ai.prompt2", "ai.prompt3"];

/* ══════════════════════════════════ Démarrage ═════════════════════════════════ */

(async function boot() {
  i18n.setLang(i18n.detect(), false);
  i18n.apply();

  state.backend = await api();

  el.brand.insertAdjacentHTML("afterbegin", BRAND_MARK);
  hydrate();
  applySidebarState();
  renderLegend();
  renderSettingsForm();

  tm = new Treemap(el.treemap, {
    onHover: showTooltip,
    onSelect: selectNode,
    onZoom: (node, rect) => zoomInto(node.id, rect),
    onExpand: expandAggregate,
    onContext: openContextMenu,
  });
  el.depth.value = String(prefs.defaultDepth || 3);
  el.dirsOnly.checked = Boolean(prefs.defaultDirsOnly);
  tm.setDepth(Number(el.depth.value));
  tm.setDirsOnly(el.dirsOnly.checked);
  tm.setAnimate(prefs.animations !== false);

  sec.init({
    backend: state.backend,
    toast,
    escapeHtml,
    currentPath: () => (state.view ? state.view.path : el.path.value.trim()),
  });

  await renderWelcome();
  bindEvents();

  state.backend.onProgress((p) => {
    if (!state.scanning) return;
    el.scFiles.textContent = fmt.count(p.files);
    el.scDirs.textContent = fmt.count(p.dirs);
    el.scBytes.textContent = fmt.bytes(p.bytes);
    el.scCurrent.textContent = p.current;
  });

  // Instantanés du mode progressif. Le backend n'en émet que si le scan a été
  // lancé avec `live`, donc pas besoin de tester la préférence ici.
  if (state.backend.onSnapshot) {
    state.backend.onSnapshot((res) => {
      if (!state.scanning || !res || !res.node) return;
      state.view = res.node;
      state.trail = res.trail;
      tm.render(state.view, { live: true });
    });
  }

  if (!IS_TAURI) {
    toast(t("toast.demo"));
  }
})();

function computeCategoryTotals(node) {
  const totals = { danger: 0, caution: 0, safe: 0, neutral: 0 };
  if (!node) return totals;
  const walk = (n) => {
    if (!n.children || !n.children.length) {
      const k = n.category && totals[n.category] !== undefined ? n.category : "neutral";
      totals[k] += Math.max(0, n.size || 0);
      return;
    }
    for (const c of n.children) walk(c);
  };
  walk(node);
  return totals;
}

function toggleCategoryFilter(cat) {
  if (!state.view) return;
  state.activeCategory = tm.setFilter(cat);
  renderLegend();
}

function applySidebarState() {
  const collapsed = Boolean(prefs.sidebarCollapsed);
  const wide = Boolean(prefs.sidebarWide);
  el.app.classList.toggle("sidebar-collapsed", collapsed);
  el.app.classList.toggle("sidebar-wide", wide);
  if (!wide && prefs.sidebarWidth) {
    el.app.style.setProperty("--sidebar-w", `${prefs.sidebarWidth}px`);
  } else {
    el.app.style.removeProperty("--sidebar-w");
  }
  el.sidebarToggle.classList.toggle("on", !collapsed);
  el.sidebarToggle.setAttribute("aria-expanded", String(!collapsed));
  el.sidebarExpand.innerHTML = icon(wide ? "narrow" : "widen", 14);
  el.sidebarExpand.title = t(wide ? "ui.sidebarLess" : "ui.sidebarMore");
  el.sidebarBackdrop.hidden = collapsed;
}

function toggleSidebarCollapsed(force) {
  const next = force !== undefined ? Boolean(force) : !prefs.sidebarCollapsed;
  prefs = { ...prefs, sidebarCollapsed: next };
  savePrefs(prefs);
  applySidebarState();
}

function toggleSidebarWide() {
  const next = !prefs.sidebarWide;
  prefs = {
    ...prefs,
    sidebarWide: next,
    sidebarCollapsed: false,
    sidebarWidth: next ? 440 : 296,
  };
  savePrefs(prefs);
  applySidebarState();
}

function renderLegend() {
  const totals = state.view ? computeCategoryTotals(state.view) : null;
  const sum = totals ? LEGEND.reduce((s, k) => s + totals[k], 0) : 0;

  if (sum > 0) {
    el.catBar.hidden = false;
    el.catBar.innerHTML = LEGEND.filter((cat) => totals[cat] > 0)
      .map((cat) => {
        const pct = (totals[cat] * 100) / sum;
        const dim = state.activeCategory && state.activeCategory !== cat ? " dim" : "";
        return `<i class="${cat}${dim}" data-cat="${cat}" style="width:${pct.toFixed(2)}%" title="${escapeHtml(
          `${t(`legend.${cat}`)} · ${fmt.bytes(totals[cat])} (${fmt.percent(pct)})`
        )}"></i>`;
      })
      .join("");
  } else {
    el.catBar.hidden = true;
    el.catBar.innerHTML = "";
  }

  el.legendClear.hidden = !state.activeCategory;
  el.legend.innerHTML = LEGEND.map((cat) => {
    const active = state.activeCategory === cat ? " active" : "";
    const dim = state.activeCategory && state.activeCategory !== cat ? " dim" : "";
    const pctText = sum > 0 ? fmt.percent((totals[cat] * 100) / sum) : "";
    const bytesText = sum > 0 ? fmt.bytes(totals[cat]) : "";
    return `
      <li class="${active}${dim}" data-cat="${cat}" title="${escapeHtml(t("legend.filterHint"))}">
        <i class="sw ico ${cat}">${icon(CATEGORY_ICON[cat], 11)}</i>
        <div style="flex:1;min-width:0">
          <div class="leg-head">
            <b>${escapeHtml(t(`legend.${cat}`))}</b>
            ${
              pctText
                ? `<span class="leg-pct"><span class="extra-info">${bytesText} · </span>${pctText}</span>`
                : ""
            }
          </div>
          <span>${escapeHtml(t(`legend.${cat}Desc`))}</span>
        </div>
      </li>`;
  }).join("");
}

/**
 * Rejoue toutes les parties de l'interface construites en JavaScript après un
 * changement de langue. Le HTML statique est traité par `i18n.apply()` ; tout ce
 * qui est ci-dessous a été généré à partir de données et doit être refait.
 */
async function relocalize() {
  i18n.apply();
  applySidebarState();
  renderLegend();
  renderSettingsForm();
  sec.relocalize();

  if (state.summary) {
    if (state.view) tm.render(state.view, null);
    renderDetails(state.details);
    renderPrompts();
    if (state.answer) renderAnswer(state.answerQuestion, state.answer);
    await refreshList();
    await refreshLocked();
    updateStatus();
  } else {
    await renderWelcome();
  }
}

/* ═════════════════════════════════ Écran d'accueil ════════════════════════════ */

async function renderWelcome() {
  const drives = await state.backend.listDrives();
  el.drives.innerHTML = "";
  for (const d of drives) {
    if (!d.total) continue;
    const used = d.total - d.free;
    const ratio = d.total ? used / d.total : 0;
    const card = document.createElement("button");
    card.className = `drive${ratio > 0.92 ? " full" : ratio > 0.8 ? " warn" : ""}`;
    card.innerHTML = `
      <div class="d-top">
        <span class="d-letter">${escapeHtml(d.path)}</span>
        <span class="d-label">${escapeHtml(d.label)}</span>
      </div>
      <div class="bar"><i style="width:${(ratio * 100).toFixed(1)}%"></i></div>
      <div class="d-free">${escapeHtml(
        t("welcome.free", { free: fmt.bytes(d.free), total: fmt.bytes(d.total) })
      )}</div>`;
    card.addEventListener("click", () => startScan(d.path));
    el.drives.appendChild(card);
  }
  if (!el.drives.children.length) {
    el.drives.innerHTML = `<p class="d-free">${escapeHtml(t("welcome.noDrives"))}</p>`;
  }

  const quick = await state.backend.quickTargets();
  el.quick.innerHTML = "";
  for (const q of quick) {
    const b = document.createElement("button");
    b.textContent = q.label;
    b.title = q.path;
    b.addEventListener("click", () => startScan(q.path));
    el.quick.appendChild(b);
  }
}

/* ════════════════════════════════════ Scan ════════════════════════════════════ */

async function startScan(path) {
  if (state.scanning) return;
  const target = (path || el.path.value).trim();
  if (!target) {
    toast(t("toast.pickFolder"), true);
    return;
  }
  const live = isLive();
  el.path.value = target;
  state.scanning = true;
  state.answer = null;
  el.welcome.hidden = true;
  el.error.hidden = true;
  el.scanning.hidden = false;
  el.cancel.hidden = false;
  el.scan.disabled = true;
  el.search.disabled = true;
  el.rescan.disabled = true;
  clearSearch();
  el.scFiles.textContent = el.scDirs.textContent = "0";
  el.scBytes.textContent = fmt.bytes(0);
  el.scCurrent.textContent = target;

  // Mode progressif : l'écran de scan se réduit à une carte flottante et la
  // treemap devient visible derrière, mais inerte — les identifiants de nœuds
  // ne sont interrogeables qu'une fois l'arbre déposé côté Rust.
  el.scanning.classList.toggle("live", live);
  el.stage.classList.toggle("live-scan", live);
  el.scTitle.textContent = t(live ? "scan.titleLive" : "scan.title");
  el.scHint.hidden = !live;
  if (!live) tm.clear();

  try {
    const summary = await state.backend.startScan(target, live, scanOpts());
    state.summary = summary;
    state.trail = summary.root.trail;
    state.view = summary.root.node;
    state.selected = null;

    el.scanning.hidden = true;
    el.search.disabled = false;
    el.rescan.disabled = false;
    state.activeCategory = null;
    if (tm.filterCategory) tm.setFilter(tm.filterCategory);
    tm.render(state.view, null);
    renderCrumbs();
    renderLegend();
    refreshList();
    refreshLocked();
    renderDetails(null);
    resetAssistant();
    updateStatus();
  } catch (e) {
    const msg = errMsg(e);
    el.scanning.hidden = true;
    tm.clear();
    if (msg.includes("cancelled")) {
      el.welcome.hidden = false;
    } else {
      el.errorMsg.textContent = msg;
      el.error.hidden = false;
    }
  } finally {
    state.scanning = false;
    el.stage.classList.remove("live-scan");
    el.cancel.hidden = true;
    el.scan.disabled = false;
  }
}

/* ══════════════════════════════════ Navigation ════════════════════════════════ */

const fetchDepth = () => Math.min(8, Number(el.depth.value) + 2);

async function zoomInto(id, rect, fromForward = false) {
  if (id < 0 || id === state.view.id) return;
  if (!fromForward) state.forwardStack = [];
  el.tooltip.hidden = true;
  const res = await state.backend.getNode(id, fetchDepth());
  state.view = res.node;
  state.trail = res.trail;
  tm.render(state.view, rect ? { dir: "in", rect } : null);
  renderCrumbs();
  renderLegend();
  refreshList();
  refreshLocked();
}

/**
 * Clic sur le pseudo-nœud « … N éléments plus petits ».
 *
 * Ce rectangle gris était un cul-de-sac : dessiné, il absorbait le clic sans
 * rien faire. Il connaît maintenant le dossier dont il masque le contenu, et
 * demande au backend la vue **complète** de ce dossier — un seul niveau, mais
 * tous les enfants, sans seuil de taille.
 */
async function expandAggregate(node) {
  if (node.lumpedByFilter) {
    // Regroupement produit côté frontend par l'option « Dossiers seuls ».
    toast(t("toast.uncheckDirsOnly"));
    return;
  }
  if (!(node.parentId >= 0)) {
    // Reliquat d'une vue déjà déployée : le rouvrir renverrait la même chose.
    // On oriente vers les outils faits pour ça plutôt que de ne rien faire.
    toast(t("toast.tooSmall", { n: fmt.count(node.hiddenCount || 0) }));
    return;
  }
  el.tooltip.hidden = true;
  try {
    const res = await state.backend.expandNode(node.parentId);
    state.view = res.node;
    state.trail = res.trail;
    tm.render(state.view, null);
    renderCrumbs();
    renderLegend();
    refreshList();
    refreshLocked();
    toast(t("toast.expanded", { n: fmt.count(node.hiddenCount || 0) }));
  } catch (e) {
    toast(errMsg(e), true);
  }
}

async function zoomOutTo(id) {
  if (id === state.view.id) return;
  el.tooltip.hidden = true;
  const previous = state.view.id;
  const res = await state.backend.getNode(id, fetchDepth());
  const rect = tm.rectOf(previous, res.node);
  state.view = res.node;
  state.trail = res.trail;
  tm.render(state.view, rect ? { dir: "out", rect } : null);
  renderCrumbs();
  renderLegend();
  refreshList();
  refreshLocked();
}

function goUp() {
  if (state.trail.length < 2) return;
  state.forwardStack.push(state.view.id);
  zoomOutTo(state.trail[state.trail.length - 2].id);
}

function goForward() {
  if (!state.forwardStack.length) return;
  const nextId = state.forwardStack.pop();
  zoomInto(nextId, null, true);
}

function renderCrumbs() {
  el.crumbs.innerHTML = "";
  state.trail.forEach((c, i) => {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.textContent = c.name;
    b.title = c.name;
    b.addEventListener("click", () => (i === state.trail.length - 1 ? null : zoomOutTo(c.id)));
    li.appendChild(b);
    el.crumbs.appendChild(li);
  });
  el.up.disabled = state.trail.length < 2;
  el.home.disabled = state.trail.length < 2;
}

/* ════════════════════════════════ Panneau détails ═════════════════════════════ */

/** Libellé de règle traduit, avec repli sur le texte français du backend. */
const ruleLabelOf = (node) => i18n.ruleLabel(node.rule, node.ruleLabel || t(`cat.${node.category}`));

async function selectNode(node) {
  if (!node || node.id < 0) return;
  state.selected = node;
  tm.setSelected(node.id);
  resetAssistant(node);
  if (window.innerWidth <= 820 && !node.isDir && prefs.sidebarCollapsed) {
    toggleSidebarCollapsed(false);
  }
  try {
    renderDetails(await state.backend.nodeDetails(node.id));
  } catch {
    renderDetails(null);
  }
}

function renderDetails(d) {
  state.details = d;
  if (!d) {
    el.details.className = "details empty";
    el.details.textContent = t("details.empty");
    el.actions.hidden = true;
    return;
  }
  const it = d.item;
  el.details.className = "details";
  el.details.innerHTML = `
    <div class="d-name"><i class="sw ico ${it.category}">${icon(CATEGORY_ICON[it.category], 11)}</i><span>${escapeHtml(it.name)}</span></div>
    <div class="d-path">${escapeHtml(it.path)}</div>
    <div class="d-grid">
      <span>${t("details.size")}</span><b>${fmt.bytes(it.size)}</b>
      <span>${t("details.type")}</span><b>${t(it.isDir ? "details.dir" : "details.file")}</b>
      ${
        it.isDir
          ? `<span>${t("details.content")}</span><b>${escapeHtml(
              t("details.fileCount", { n: fmt.count(d.files) })
            )}</b>`
          : ""
      }
      <span>${t("details.shareParent")}</span><b>${fmt.percent(d.percentOfParent)}</b>
      <span>${t("details.shareScan")}</span><b>${fmt.percent(d.percentOfRoot)}</b>
      ${d.modified ? `<span>${t("details.modified")}</span><b>${escapeHtml(d.modified)}</b>` : ""}
      <div class="d-extra extra-info">
        <span>${t("details.exactBytes")}</span><b>${fmt.count(it.size)}</b>
        <span>${t("details.ruleId")}</span><b>${escapeHtml(it.rule || "—")}</b>
      </div>
    </div>
    <div class="d-note ${it.category}">
      <b>${escapeHtml(ruleLabelOf(it))}</b>
      ${escapeHtml(i18n.ruleDetail(it.rule, d.explanation))}
    </div>`;
  el.actions.hidden = false;
}

/* ═══════════════════════════════════ Assistant ════════════════════════════════ */

function renderPrompts() {
  el.aiPrompts.innerHTML = "";
  for (const key of PROMPTS) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = t(key);
    b.addEventListener("click", () => askAssistant(b.textContent));
    el.aiPrompts.appendChild(b);
  }
}

function resetAssistant(node = null) {
  chat.nodeId = node ? node.id : null;
  chat.history = [];
  chat.busy = false;
  state.answer = null;
  el.aiResult.hidden = true;
  el.aiResult.innerHTML = "";
  const active = Boolean(node);
  el.aiEmpty.hidden = active;
  el.aiPrompts.hidden = !active;
  el.aiForm.hidden = !active;
  if (active) renderPrompts();
}

async function askAssistant(question) {
  if (chat.busy || chat.nodeId === null) return;
  if (!ai.isReady()) {
    el.aiResult.hidden = false;
    el.aiResult.innerHTML = `<div class="ai-error">${escapeHtml(t("ai.notConfigured"))}</div>`;
    openSettings("assistant");
    return;
  }
  chat.busy = true;
  el.aiResult.hidden = false;
  el.aiResult.innerHTML = `<div class="ai-loading">${icon("spinner", 15)}<span>${escapeHtml(
    t("ai.loading")
  )}</span></div>`;

  try {
    const answer = await ai.ask(chat.nodeId, question, chat.history);
    chat.history.push({ question, summary: answer.summary });
    renderAnswer(question, answer);
  } catch (e) {
    el.aiResult.innerHTML = `<div class="ai-error">${escapeHtml(errMsg(e))}</div>`;
  } finally {
    chat.busy = false;
  }
}

/* Chemins cliquables dans les réponses de l'assistant ------------------------- */

/**
 * Repère les chemins dans un texte libre.
 *
 * Deux branches : ce que le modèle a entouré d'accents graves (on le lui
 * demande dans l'invite système, c'est la seule forme qui survit aux espaces
 * de « C:\Program Files »), et les chemins écrits nus, qu'on arrête au premier
 * blanc pour ne pas avaler la fin de la phrase.
 */
const AI_PATH_RE =
  /`([^`\n]+)`|((?:[A-Za-z]:\\|\\\\[^\s\\]+\\|%[A-Za-z0-9_()]+%\\?)[^\s"'`<>|*?]*)/g;

const PATH_START = /^(?:[A-Za-z]:[\\/]|\\\\[^\\/\s]+|%[A-Za-z0-9_()]+%|~[\\/])/;

/** Ponctuation de fin de phrase collée au chemin — elle n'en fait pas partie. */
const trimTrailing = (s) => s.replace(/[.,;:!?)\]}»]+$/, "");

function pathLink(path) {
  return `<button type="button" class="path-link" data-path="${escapeHtml(path)}" title="${escapeHtml(
    t("ctx.reveal")
  )}">${icon("folder", 12)}<span>${escapeHtml(path)}</span></button>`;
}

/** Échappe le texte et transforme les chemins reconnus en boutons. */
function linkifyPaths(text) {
  const src = String(text ?? "");
  let out = "";
  let last = 0;
  for (const m of src.matchAll(AI_PATH_RE)) {
    out += escapeHtml(src.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[1] !== undefined) {
      // Entre accents graves : un chemin devient un lien, une commande reste du code.
      const inner = m[1].trim();
      out += PATH_START.test(inner) ? pathLink(inner) : `<code>${escapeHtml(inner)}</code>`;
    } else {
      const kept = trimTrailing(m[2]);
      out += pathLink(kept) + escapeHtml(m[2].slice(kept.length));
    }
  }
  return out + escapeHtml(src.slice(last));
}

function renderAnswer(question, a) {
  state.answer = a;
  state.answerQuestion = question;
  const parts = [
    `<div class="ai-verdict ${a.verdict}">
       ${icon(VERDICT_ICON[a.verdict], 15)}
       <span>${escapeHtml(a.title || t(`verdict.${a.verdict}`))}</span>
       ${a.confidence !== null ? `<span class="ai-conf">${a.confidence} %</span>` : ""}
     </div>`,
  ];
  // L'élément sur lequel porte la réponse, en tête et cliquable : c'est le
  // chemin que l'utilisateur veut ouvrir neuf fois sur dix.
  if (a.context?.path) parts.push(`<div class="ai-paths">${pathLink(a.context.path)}</div>`);
  parts.push(`<div class="ai-summary">${linkifyPaths(a.summary)}</div>`);
  if (a.reasons.length) {
    parts.push(`<ul>${a.reasons.map((r) => `<li>${linkifyPaths(r)}</li>`).join("")}</ul>`);
  }
  if (a.recommendation) {
    parts.push(
      `<div class="ai-block"><b>${t("ai.todo")}</b>${linkifyPaths(a.recommendation)}</div>`
    );
  }
  if (a.alternative) {
    parts.push(`<div class="ai-block"><b>${t("ai.safer")}</b>${linkifyPaths(a.alternative)}</div>`);
  }
  const s = ai.loadSettings();
  parts.push(
    `<div class="ai-meta">${escapeHtml(
      t("ai.meta", { question, model: s.model, provider: s.provider })
    )}</div>`
  );
  el.aiResult.hidden = false;
  el.aiResult.innerHTML = parts.join("");
}

/* ════════════════════════════════════ Réglages ════════════════════════════════ */

function renderSettingsForm() {
  // Onglet « Affichage »
  el.setLang.innerHTML = i18n.LANGS.map(
    (l) => `<option value="${l.code}"${l.code === i18n.lang() ? " selected" : ""}>${l.label}</option>`
  ).join("");
  el.setDefaultDepth.value = String(prefs.defaultDepth || 3);
  el.setDefaultDirs.checked = Boolean(prefs.defaultDirsOnly);
  el.setAnimations.checked = prefs.animations !== false;

  // Onglet « Analyse »
  for (const input of el.setMode.querySelectorAll("input[name='scan-mode']")) {
    input.checked = input.value === prefs.scanMode;
  }
  el.setThreads.value = String(prefs.threads || 0);
  el.setFastScan.checked = Boolean(prefs.skipDeniedProbe);
  el.setSkipHidden.checked = Boolean(prefs.skipHidden);
  el.setExcludes.value = (prefs.excludes || []).join(", ");

  // Onglet « Assistant IA »
  const s = ai.loadSettings();
  const groups = new Map();
  for (const [key, p] of Object.entries(ai.PROVIDERS)) {
    const g = p.groupKey || "prov.group.other";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push([key, p]);
  }
  el.setProvider.innerHTML = [...groups]
    .map(
      ([groupKey, items]) => `
      <optgroup label="${escapeHtml(t(groupKey))}">
        ${items
          .map(
            ([key, p]) =>
              `<option value="${key}"${key === s.provider ? " selected" : ""}>${escapeHtml(
                p.label
              )}</option>`
          )
          .join("")}
      </optgroup>`
    )
    .join("");

  el.setUrl.value = s.baseUrl;
  el.setModel.value = s.model;
  el.setKey.value = s.apiKey;
  applyProvider(s.provider, false);
}

/** Reflète le fournisseur choisi dans le formulaire. */
function applyProvider(key, resetFields) {
  const p = ai.PROVIDERS[key];
  if (!p) return;
  el.setProvider.value = key;
  if (resetFields) {
    el.setUrl.value = p.baseUrl;
    el.setModel.value = p.model;
    // Les modèles détectés chez le fournisseur précédent n'ont plus de sens.
    el.modelList.innerHTML = "";
  }
  el.setProviderNote.textContent = t(p.noteKey);
  el.setNote.textContent = t(p.docsKey);
  el.setModelNote.textContent = t(p.needsKey ? "set.modelHintKey" : "set.modelHintLocal");
  // Le champ « clé » reste visible pour un fournisseur où elle est facultative :
  // c'est exactement le cas d'un Ollama distant protégé par un proxy, et le
  // masquer rendrait cette configuration impossible à saisir.
  el.keyField.hidden = !p.needsKey && !p.optionalKey;
  el.setKeyNote.textContent = t(p.needsKey ? "set.keyNote" : "set.keyOptionalNote");
  setStatus("");
}

function currentForm() {
  const provider = el.setProvider.value || "ollama";
  return {
    provider,
    baseUrl: el.setUrl.value.trim(),
    model: el.setModel.value.trim(),
    apiKey: el.setKey.value.trim(),
  };
}

function setStatus(text, kind = "") {
  el.setStatus.hidden = !text;
  el.setStatus.className = `set-status ${kind}`;
  el.setStatus.textContent = text;
}

function showTab(name) {
  for (const b of el.setTabs.querySelectorAll(".tab")) {
    b.classList.toggle("on", b.dataset.tab === name);
  }
  for (const pane of el.settings.querySelectorAll(".tabpane")) {
    pane.hidden = pane.dataset.pane !== name;
  }
  // Les boutons du pied de page ne concernent que l'assistant.
  el.btnTest.hidden = name !== "assistant";
}

function openSettings(tab = "display") {
  renderSettingsForm();
  showTab(tab);
  el.settings.hidden = false;
}

async function fetchModels() {
  const s = currentForm();
  setStatus(t("set.statusQuery"));
  try {
    const models = await ai.listModels(s);
    if (!models.length) {
      setStatus(t("set.statusNoModel"), "err");
      return;
    }
    el.modelList.innerHTML = models.map((m) => `<option value="${escapeHtml(m)}"></option>`).join("");
    if (!models.includes(s.model)) el.setModel.value = models[0];
    setStatus(t("set.statusDetected", { n: models.length }), "ok");
  } catch (e) {
    setStatus(errMsg(e), "err");
  }
}

async function testConnection() {
  const s = currentForm();
  if (!ai.isReady(s)) {
    setStatus(t("set.statusIncomplete"), "err");
    return;
  }
  setStatus(t("set.statusTesting"));
  el.btnTest.disabled = true;
  try {
    const reply = await state.backend.aiAsk({
      provider: s.provider,
      baseUrl: s.baseUrl,
      model: s.model,
      apiKey: s.apiKey,
      system: "Réponds uniquement par le mot OK.",
      prompt: "Test de connexion.",
      maxTokens: 12,
    });
    setStatus(t("set.statusOk", { reply: reply.trim().slice(0, 60) }), "ok");
  } catch (e) {
    setStatus(errMsg(e), "err");
  } finally {
    el.btnTest.disabled = false;
  }
}

/* ═════════════════════════════ Liste latérale / recherche ═════════════════════ */

async function refreshList() {
  if (state.searching) return;
  el.listTitle.textContent = t("list.largest");
  const hits = await state.backend.largestFiles(state.view.id, 14);
  paintList(hits, t("list.emptyZone"));
}

function paintList(hits, emptyMsg) {
  el.list.innerHTML = "";
  if (!hits.length) {
    el.list.innerHTML = `<li class="empty">${escapeHtml(emptyMsg)}</li>`;
    return;
  }
  for (const h of hits) {
    const li = document.createElement("li");
    li.title = `${h.path}\n${ruleLabelOf(h)}`;
    li.innerHTML = `<i class="sw ${h.category}"></i>
      <span class="h-name">${escapeHtml(h.name)}</span>
      <span class="h-rule extra-info">${escapeHtml(ruleLabelOf(h))}</span>
      <span class="h-size">${fmt.bytes(h.size)}</span>`;
    li.addEventListener("click", async () => {
      await selectNode(h);
      if (h.isDir) zoomInto(h.id, null);
    });
    li.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      openContextMenu(h, e);
    });
    el.list.appendChild(li);
  }
}

/**
 * Dossiers refusés par Windows dans la vue courante.
 *
 * Ils pèsent 0 octet : la treemap ne peut donc pas leur donner de surface, et
 * ils disparaissaient purement et simplement. Ce panneau est le seul endroit où
 * ils redeviennent atteignables — sélectionnables, ouvrables dans l'explorateur,
 * et accompagnés du bouton de relance en administrateur qui les rendrait
 * mesurables.
 */
async function refreshLocked() {
  if (!state.summary) {
    el.lockedPanel.hidden = true;
    return;
  }
  const total = state.summary.deniedDirs || 0;
  let hits = [];
  try {
    hits = await state.backend.lockedItems(state.view.id, 60);
  } catch {
    hits = [];
  }
  if (!total && !hits.length) {
    el.lockedPanel.hidden = true;
    return;
  }

  el.lockedPanel.hidden = false;
  el.lockedLead.textContent = hits.length
    ? t("locked.leadSome", { n: fmt.count(hits.length) })
    : t("locked.leadNone", { n: fmt.count(total) });

  el.lockedList.innerHTML = "";
  for (const h of hits) {
    const li = document.createElement("li");
    li.title = h.path;
    li.innerHTML = `<i class="sw caution"></i>
      <span class="h-name">${escapeHtml(h.name)}</span>
      <span class="h-size">${escapeHtml(t("locked.blocked"))}</span>`;
    li.addEventListener("click", () => selectNode(h));
    li.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      openContextMenu(h, e);
    });
    el.lockedList.appendChild(li);
  }
  // Inutile de proposer l'élévation si on l'a déjà, ou s'il n'y a rien à gagner.
  el.elevate.hidden = Boolean(state.summary.elevated) || !total;
}

async function elevate() {
  if (!window.confirm(t("locked.confirm"))) return;
  try {
    await state.backend.relaunchElevated();
  } catch (e) {
    toast(errMsg(e), true);
  }
}

let searchTimer = null;
let searchSeq = 0;
function onSearch() {
  clearTimeout(searchTimer);
  searchSeq += 1;
  const q = el.search.value.trim();
  el.searchClear.hidden = !el.search.value.length;
  if (!q) {
    state.searching = false;
    if (state.view) refreshList();
    return;
  }
  const seq = searchSeq;
  searchTimer = setTimeout(async () => {
    state.searching = true;
    const hits = await state.backend.find(q, 40);
    if (seq !== searchSeq) return;
    el.listTitle.textContent = t("list.results", { n: fmt.count(hits.length) });
    paintList(hits, t("list.noMatch"));
  }, 220);
}

function clearSearch() {
  clearTimeout(searchTimer);
  searchSeq += 1;
  el.search.value = "";
  el.searchClear.hidden = true;
  state.searching = false;
  if (state.view) refreshList();
}

/* ═══════════════════════════════ Tooltip & menu ═══════════════════════════════ */

function showTooltip(node, event) {
  if (!node) {
    el.tooltip.hidden = true;
    return;
  }
  const rootSize = state.view ? state.view.size : 0;
  const share = rootSize ? (node.size * 100) / rootSize : 0;
  // Le regroupement gris a sa propre fiche : sans elle, rien ne dit qu'il
  // cache N éléments ni qu'un clic les fait apparaître.
  if (node.aggregated) {
    const openable = node.parentId >= 0;
    el.tooltip.innerHTML = `
      <div class="t-name"><i class="sw ${node.category}"></i>${escapeHtml(node.name)}</div>
      <div class="t-row"><span>${t("tip.grouped")}</span><b>${fmt.count(node.hiddenCount || 0)}</b></div>
      <div class="t-row"><span>${t("tip.weight")}</span><b>${fmt.bytes(node.size)}</b></div>
      <div class="t-row"><span>${t("tip.share")}</span><b>${fmt.percent(share)}</b></div>
      <div class="t-hint">${escapeHtml(
        t(
          node.lumpedByFilter
            ? "tip.hintFilter"
            : openable
              ? "tip.hintOpen"
              : "tip.hintTooSmall"
        )
      )}</div>`;
  } else {
    el.tooltip.innerHTML = `
      <div class="t-name"><i class="sw ${node.category}"></i>${escapeHtml(node.name)}</div>
      <div class="t-row"><span>${t(node.isDir ? "details.dir" : "details.file")}</span><b>${fmt.bytes(node.size)}</b></div>
      <div class="t-row"><span>${t("tip.share")}</span><b>${fmt.percent(share)}</b></div>
      ${node.isDir ? `<div class="t-row"><span>${t("tip.files")}</span><b>${fmt.count(node.files)}</b></div>` : ""}
      <div class="t-row"><span>${t("tip.rule")}</span><b>${escapeHtml(ruleLabelOf(node))}</b></div>
      <div class="t-path">${escapeHtml(node.path)}</div>`;
  }
  el.tooltip.hidden = false;
  const r = el.tooltip.getBoundingClientRect();
  const x = Math.min(event.clientX + 16, window.innerWidth - r.width - 10);
  const y = Math.min(event.clientY + 18, window.innerHeight - r.height - 10);
  el.tooltip.style.left = `${Math.max(8, x)}px`;
  el.tooltip.style.top = `${Math.max(8, y)}px`;
}

function openContextMenu(node, event) {
  el.tooltip.hidden = true;
  el.ctx.innerHTML = "";
  const add = (name, key, fn, cls = "") => {
    const b = document.createElement("button");
    b.innerHTML = `${icon(name, 14)}<span>${escapeHtml(t(key))}</span>`;
    if (cls) b.className = cls;
    b.addEventListener("click", () => {
      closeContextMenu();
      fn();
    });
    el.ctx.appendChild(b);
  };

  add("sparkles", "ctx.ask", async () => {
    await selectNode(node);
    askAssistant(t(PROMPTS[0]));
  });
  el.ctx.appendChild(document.createElement("hr"));
  if (node.isDir) add("chevron", "ctx.zoom", () => zoomInto(node.id, null));
  add("external", "ctx.open", () => guard(state.backend.openItem(node.path)));
  add("folder", "ctx.reveal", () => guard(state.backend.revealItem(node.path)));
  add("copy", "ctx.copy", () => copyPath(node.path));
  el.ctx.appendChild(document.createElement("hr"));
  add("trash", "ctx.trash", () => trashNode(node), "danger");

  el.ctx.hidden = false;
  const r = el.ctx.getBoundingClientRect();
  el.ctx.style.left = `${Math.min(event.clientX, window.innerWidth - r.width - 8)}px`;
  el.ctx.style.top = `${Math.min(event.clientY, window.innerHeight - r.height - 8)}px`;
}

const closeContextMenu = () => (el.ctx.hidden = true);

async function trashNode(node) {
  const warn =
    node.category === "danger"
      ? t("trash.warnDanger")
      : node.category === "caution"
        ? t("trash.warnCaution")
        : "";
  const ok = window.confirm(
    t("trash.confirm", { path: node.path, size: fmt.bytes(node.size), warn })
  );
  if (!ok) return;
  try {
    const freed = await state.backend.trashItem(node.id);
    const filesRemoved = node.isDir ? node.files || 0 : 1;
    state.summary.totalBytes = Math.max(0, state.summary.totalBytes - freed);
    state.summary.scannedFiles = Math.max(0, (state.summary.scannedFiles || 0) - filesRemoved);
    toast(t("toast.trashed", { size: fmt.bytes(freed) }));

    const targetId =
      node.id === state.view.id && state.trail.length >= 2
        ? state.trail[state.trail.length - 2].id
        : state.view.id;
    const res = await state.backend.getNode(targetId, fetchDepth());
    state.view = res.node;
    state.trail = res.trail;
    tm.render(state.view, null);
    renderCrumbs();
    renderLegend();
    if (state.searching) onSearch();
    else refreshList();
    refreshLocked();
    renderDetails(null);
    resetAssistant();
    updateStatus();
  } catch (e) {
    toast(errMsg(e), true);
  }
}

async function copyPath(path) {
  try {
    await navigator.clipboard.writeText(path);
    toast(t("toast.copied"));
  } catch {
    const ta = document.createElement("textarea");
    ta.value = path;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    toast(t("toast.copied"));
  }
}

/* ═══════════════════════════════ Statut & toasts ══════════════════════════════ */

function updateStatus() {
  const s = state.summary;
  if (!s) return;
  el.stRoot.textContent = state.trail.length ? state.trail[0].name : "—";
  el.stSize.textContent = t("status.analyzed", { size: fmt.bytes(s.totalBytes) });
  el.stCount.textContent =
    t("status.counts", {
      files: fmt.count(s.scannedFiles),
      dirs: fmt.count(s.scannedDirs),
      time: fmt.duration(s.durationMs),
    }) +
    (s.errors ? ` · ${t("status.errors", { n: fmt.count(s.errors) })}` : "") +
    (s.deniedDirs ? ` · ${t("status.denied", { n: fmt.count(s.deniedDirs) })}` : "");

  if (s.diskTotal) {
    const used = s.diskTotal - (s.diskFree ?? 0);
    el.stDisk.hidden = false;
    el.stDiskFill.style.width = `${((used / s.diskTotal) * 100).toFixed(1)}%`;
    el.stDiskLabel.textContent = t("status.disk", {
      free: fmt.bytes(s.diskFree ?? 0),
      total: fmt.bytes(s.diskTotal),
    });
  } else {
    el.stDisk.hidden = true;
  }
}

let toastTimer = null;
function toast(msg, isError = false) {
  el.toast.textContent = msg;
  el.toast.className = `toast${isError ? " err" : ""}`;
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.toast.hidden = true), 4200);
}

const errMsg = (e) => String(e && e.message ? e.message : e);

function guard(promise) {
  Promise.resolve(promise).catch((e) => toast(errMsg(e), true));
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/* ═════════════════════════════════ Événements ═════════════════════════════════ */

function bindEvents() {
  el.scan.addEventListener("click", () => startScan(null));
  el.path.addEventListener("keydown", (e) => {
    if (e.key === "Enter") startScan(null);
  });
  const stop = () => state.backend.cancelScan();
  el.cancel.addEventListener("click", stop);
  el.cancel2.addEventListener("click", stop);
  el.errorOk.addEventListener("click", () => {
    el.error.hidden = true;
    el.welcome.hidden = false;
  });

  el.up.addEventListener("click", goUp);
  el.home.addEventListener("click", () => zoomOutTo(state.trail[0].id));
  el.rescan.addEventListener("click", () => startScan(el.path.value));
  el.search.addEventListener("input", onSearch);
  el.searchClear.addEventListener("click", () => {
    clearSearch();
    el.search.focus();
  });

  el.legend.addEventListener("click", (e) => {
    const li = e.target.closest("li[data-cat]");
    if (li) toggleCategoryFilter(li.dataset.cat);
  });
  el.catBar.addEventListener("click", (e) => {
    const seg = e.target.closest("i[data-cat]");
    if (seg) toggleCategoryFilter(seg.dataset.cat);
  });
  el.legendClear.addEventListener("click", () => {
    if (state.activeCategory) toggleCategoryFilter(state.activeCategory);
  });

  el.dirsOnly.addEventListener("change", () => tm.setDirsOnly(el.dirsOnly.checked));
  el.depth.addEventListener("change", () => tm.setDepth(Number(el.depth.value)));

  el.actions.addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (!act || !state.selected) return;
    if (act === "open") guard(state.backend.openItem(state.selected.path));
    if (act === "reveal") guard(state.backend.revealItem(state.selected.path));
    if (act === "copy") copyPath(state.selected.path);
    if (act === "trash") trashNode(state.selected);
  });

  // Assistant
  el.aiForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = el.aiQuestion.value.trim();
    if (!q) return;
    el.aiQuestion.value = "";
    askAssistant(q);
  });
  el.aiSettings.addEventListener("click", () => openSettings("assistant"));
  // Les chemins cités par l'assistant ouvrent l'explorateur au bon endroit.
  el.aiResult.addEventListener("click", (e) => {
    const link = e.target.closest("button.path-link");
    if (link) guard(state.backend.revealItem(link.dataset.path));
  });

  // Dossiers inaccessibles
  el.elevate.addEventListener("click", elevate);

  // Barre latérale droite : réduire, agrandir, redimensionner
  el.sidebarToggle.addEventListener("click", () => toggleSidebarCollapsed());
  el.sidebarClose.addEventListener("click", () => toggleSidebarCollapsed(true));
  el.sidebarBackdrop.addEventListener("click", () => toggleSidebarCollapsed(true));
  el.sidebarExpand.addEventListener("click", toggleSidebarWide);

  el.sidebarResizer.addEventListener("pointerdown", (e) => {
    if (window.innerWidth <= 820) return;
    e.preventDefault();
    const startX = e.clientX;
    const startW = el.sidebar.getBoundingClientRect().width;
    const rtl = document.documentElement.dir === "rtl";
    el.app.classList.add("sidebar-resizing");

    const onMove = (ev) => {
      const dx = rtl ? ev.clientX - startX : startX - ev.clientX;
      const w = Math.max(240, Math.min(540, Math.round(startW + dx)));
      const wide = w >= 380;
      prefs.sidebarWidth = w;
      prefs.sidebarWide = wide;
      el.app.classList.toggle("sidebar-wide", wide);
      el.app.style.setProperty("--sidebar-w", `${w}px`);
      el.sidebarExpand.innerHTML = icon(wide ? "narrow" : "widen", 14);
      el.sidebarExpand.title = t(wide ? "ui.sidebarLess" : "ui.sidebarMore");
    };
    const onUp = () => {
      el.app.classList.remove("sidebar-resizing");
      savePrefs(prefs);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  });

  // Sécurité
  el.securityBtn.addEventListener("click", sec.open);

  // Réglages
  el.settingsBtn.addEventListener("click", () => openSettings("display"));
  el.setTabs.addEventListener("click", (e) => {
    const tab = e.target.closest(".tab");
    if (tab) showTab(tab.dataset.tab);
  });
  // La langue s'applique tout de suite : attendre « Enregistrer » pour voir
  // l'effet d'un choix aussi visuel n'apporte rien.
  el.setLang.addEventListener("change", async () => {
    i18n.setLang(el.setLang.value);
    await relocalize();
    showTab("display");
  });
  el.setDefaultDepth.addEventListener("change", () => {
    const depth = Number(el.setDefaultDepth.value) || 3;
    prefs = { ...prefs, defaultDepth: depth };
    savePrefs(prefs);
    el.depth.value = String(depth);
    tm.setDepth(depth);
  });
  el.setDefaultDirs.addEventListener("change", () => {
    const v = el.setDefaultDirs.checked;
    prefs = { ...prefs, defaultDirsOnly: v };
    savePrefs(prefs);
    el.dirsOnly.checked = v;
    tm.setDirsOnly(v);
  });
  el.setAnimations.addEventListener("change", () => {
    const v = el.setAnimations.checked;
    prefs = { ...prefs, animations: v };
    savePrefs(prefs);
    tm.setAnimate(v);
  });
  el.setMode.addEventListener("change", (e) => {
    if (e.target.name !== "scan-mode") return;
    prefs = { ...prefs, scanMode: e.target.value };
    savePrefs(prefs);
  });
  el.setThreads.addEventListener("change", () => {
    prefs = { ...prefs, threads: Number(el.setThreads.value) || 0 };
    savePrefs(prefs);
  });
  el.setFastScan.addEventListener("change", () => {
    prefs = { ...prefs, skipDeniedProbe: el.setFastScan.checked };
    savePrefs(prefs);
  });
  el.setSkipHidden.addEventListener("change", () => {
    prefs = { ...prefs, skipHidden: el.setSkipHidden.checked };
    savePrefs(prefs);
  });
  const syncExcludes = () => {
    const list = el.setExcludes.value
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    prefs = { ...prefs, excludes: [...new Set(list)] };
    savePrefs(prefs);
  };
  el.setExcludes.addEventListener("change", syncExcludes);
  el.excludeChips.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-ex]");
    if (!btn) return;
    const item = btn.dataset.ex;
    const current = el.setExcludes.value
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!current.some((c) => c.toLowerCase() === item.toLowerCase())) {
      current.push(item);
      el.setExcludes.value = current.join(", ");
      syncExcludes();
    }
  });
  el.setProvider.addEventListener("change", () => applyProvider(el.setProvider.value, true));
  el.settingsClose.addEventListener("click", () => (el.settings.hidden = true));
  el.settings.addEventListener("click", (e) => {
    if (e.target === el.settings) el.settings.hidden = true;
  });
  el.btnFetchModels.addEventListener("click", fetchModels);
  el.btnTest.addEventListener("click", testConnection);
  el.btnSave.addEventListener("click", () => {
    const onAssistant = !el.settings.querySelector("[data-pane='assistant']").hidden;
    const onScan = !el.settings.querySelector("[data-pane='scan']").hidden;
    syncExcludes();
    const s = currentForm();
    ai.saveSettings(s);
    el.settings.hidden = true;
    if (onScan) {
      toast(t("set.savedScan"));
      return;
    }
    if (!onAssistant) {
      toast(t("set.savedDisplay"));
      return;
    }
    toast(
      ai.isReady(s)
        ? t("set.savedReady", { model: s.model, provider: s.provider })
        : t("set.savedPartial")
    );
  });

  window.addEventListener("click", closeContextMenu);
  window.addEventListener("blur", closeContextMenu);

  // Boutons latéraux de la souris : Précédent (3) → remonter au dossier parent,
  // Suivant (4) → avancer dans le sous-dossier quitté.
  window.addEventListener("mousedown", (e) => {
    if (e.button === 3 || e.button === 4) e.preventDefault();
  });
  window.addEventListener("auxclick", (e) => {
    if (e.button === 3 || e.button === 4) e.preventDefault();
  });
  window.addEventListener("mouseup", (e) => {
    if (e.button === 3) {
      e.preventDefault();
      if (sec.isOpen()) sec.close();
      else if (!el.settings.hidden) el.settings.hidden = true;
      else goUp();
    } else if (e.button === 4) {
      e.preventDefault();
      if (!sec.isOpen() && el.settings.hidden) goForward();
    }
  });

  // Synchronisation automatique (focus + passage au premier plan + veille légère
  // toutes les 2,5 s) pour détecter toute suppression externe sans cliquer sur Actualiser.
  let lastSyncAt = 0;
  let syncing = false;
  const syncCurrentView = async (force = false) => {
    if (syncing || !state.summary || !state.view || state.scanning || !state.backend.syncView) return;
    const now = Date.now();
    if (!force && now - lastSyncAt < 1200) return;
    lastSyncAt = now;
    syncing = true;
    try {
      const res = await state.backend.syncView(state.view.id, fetchDepth());
      if (!res || !res.changed) return;
      state.view = res.view.node;
      state.trail = res.view.trail;
      state.summary.totalBytes = res.totalBytes;
      state.summary.scannedFiles = res.scannedFiles;
      if (res.diskFree !== undefined) state.summary.diskFree = res.diskFree;
      tm.render(state.view, null);
      renderCrumbs();
      renderLegend();
      if (state.searching) onSearch();
      else refreshList();
      refreshLocked();
      updateStatus();
      if (res.removed > 0) {
        toast(t("toast.synced", { n: fmt.count(res.removed), size: fmt.bytes(res.freed) }));
      }
    } catch {
      /* ignore sync errors */
    } finally {
      syncing = false;
    }
  };
  window.addEventListener("focus", () => syncCurrentView(true));
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) syncCurrentView(true);
  });
  setInterval(() => {
    if (!document.hidden) syncCurrentView(false);
  }, 2500);
  window.addEventListener("contextmenu", (e) => {
    // Pas de menu natif : l'application fournit le sien sur les cellules.
    if (!e.target.closest("input, .d-path, .details, .ai-result")) e.preventDefault();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && sec.isOpen()) {
      // Pendant une analyse, `close()` refuse et rappelle qu'il faut « Stop ».
      sec.close();
      return;
    }
    if (e.key === "Escape" && !el.settings.hidden) {
      el.settings.hidden = true;
      return;
    }
    if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") {
      if (e.key === "Escape") {
        if (e.target === el.search && el.search.value) clearSearch();
        else e.target.blur();
      }
      return;
    }
    if ((e.key === "/" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f")) && !el.search.disabled) {
      e.preventDefault();
      el.search.focus();
      el.search.select();
    } else if (e.key === "Backspace" || (e.altKey && e.key === "ArrowLeft")) {
      e.preventDefault();
      goUp();
    } else if (e.key === "Escape") {
      closeContextMenu();
      if (window.innerWidth <= 820 && !prefs.sidebarCollapsed) toggleSidebarCollapsed(true);
      if (state.scanning) state.backend.cancelScan();
    } else if (e.key === "Home" && state.trail.length) {
      zoomOutTo(state.trail[0].id);
    } else if (e.key === "F5") {
      e.preventDefault();
      startScan(el.path.value);
    }
  });

  el.treemap.addEventListener("mouseleave", () => (el.tooltip.hidden = true));
}
