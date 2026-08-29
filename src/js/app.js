/** Orchestration de l'UI : scan, navigation, détails, assistant, actions. */

import { api, IS_TAURI } from "./api.js";
import { Treemap } from "./treemap.js";
import * as fmt from "./format.js";
import * as ai from "./assistant.js";
import * as sec from "./security.js";
import { icon, hydrate, BRAND_MARK, CATEGORY_ICON, VERDICT_ICON } from "./icons.js";

const $ = (id) => document.getElementById(id);

const el = {
  brand: $("brand"),
  path: $("path-input"),
  scan: $("btn-scan"),
  cancel: $("btn-cancel"),
  cancel2: $("btn-cancel-2"),
  search: $("search-input"),
  up: $("btn-up"),
  home: $("btn-home"),
  crumbs: $("crumbs"),
  dirsOnly: $("opt-dirs-only"),
  depth: $("opt-depth"),
  welcome: $("welcome"),
  drives: $("drives"),
  quick: $("quick"),
  scanning: $("scanning"),
  scFiles: $("sc-files"),
  scDirs: $("sc-dirs"),
  scBytes: $("sc-bytes"),
  scCurrent: $("sc-current"),
  error: $("error"),
  errorMsg: $("error-msg"),
  errorOk: $("btn-error-ok"),
  details: $("details"),
  actions: $("details-actions"),
  legend: $("legend"),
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
  setProvider: $("set-provider"),
  setProviderNote: $("set-provider-note"),
  setUrl: $("set-url"),
  setNote: $("set-note"),
  setModel: $("set-model"),
  setModelNote: $("set-model-note"),
  modelList: $("model-list"),
  keyField: $("key-field"),
  setKey: $("set-key"),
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
  selected: null,
  scanning: false,
  searching: false,
};

/** Conversation en cours avec l'assistant, remise à zéro à chaque sélection. */
const chat = { nodeId: null, history: [], busy: false };

let tm = null;

const LEGEND = [
  ["danger", "Système critique", "Windows, System32, WinSxS, pilotes, .dll, .sys — ne pas toucher"],
  ["caution", "Programmes & données", "Program Files, AppData\\Roaming, jeux, .exe — désinstaller proprement"],
  ["safe", "Temporaires & caches", "Temp, caches navigateur, node_modules, logs — suppression sans risque"],
  ["neutral", "Fichiers standards", "Documents, médias, code source — à votre appréciation"],
];

const PROMPTS = [
  "Puis-je supprimer ceci ?",
  "À quoi ça sert ?",
  "Comment libérer cet espace ?",
];

/* ══════════════════════════════════ Démarrage ═════════════════════════════════ */

(async function boot() {
  state.backend = await api();

  el.brand.insertAdjacentHTML("afterbegin", BRAND_MARK);
  hydrate();
  renderLegend();
  renderSettingsForm();

  tm = new Treemap($("treemap"), {
    onHover: showTooltip,
    onSelect: selectNode,
    onZoom: (node, rect) => zoomInto(node.id, rect),
    onExpand: expandAggregate,
    onContext: openContextMenu,
  });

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

  if (!IS_TAURI) {
    toast("Mode démo : arborescence simulée (le backend Rust n'est pas chargé).");
  }
})();

function renderLegend() {
  el.legend.innerHTML = LEGEND.map(
    ([cat, title, desc]) => `
      <li>
        <i class="sw ico ${cat}">${icon(CATEGORY_ICON[cat], 11)}</i>
        <div><b>${title}</b><span>${escapeHtml(desc)}</span></div>
      </li>`
  ).join("");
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
      <div class="d-free">${fmt.bytes(d.free)} libres sur ${fmt.bytes(d.total)}</div>`;
    card.addEventListener("click", () => startScan(d.path));
    el.drives.appendChild(card);
  }
  if (!el.drives.children.length) {
    el.drives.innerHTML = `<p class="d-free">Aucun volume détecté — saisissez un chemin dans la barre du haut.</p>`;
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
    toast("Indiquez un dossier à analyser.", true);
    return;
  }
  el.path.value = target;
  state.scanning = true;
  el.welcome.hidden = true;
  el.error.hidden = true;
  el.scanning.hidden = false;
  el.cancel.hidden = false;
  el.scan.disabled = true;
  el.scFiles.textContent = el.scDirs.textContent = "0";
  el.scBytes.textContent = "0 o";
  el.scCurrent.textContent = target;

  try {
    const summary = await state.backend.startScan(target);
    state.summary = summary;
    state.trail = summary.root.trail;
    state.view = summary.root.node;
    state.selected = null;

    el.scanning.hidden = true;
    el.search.disabled = false;
    tm.render(state.view, null);
    renderCrumbs();
    refreshList();
    refreshLocked();
    renderDetails(null);
    resetAssistant();
    updateStatus();
  } catch (e) {
    const msg = errMsg(e);
    el.scanning.hidden = true;
    if (msg.includes("cancelled")) {
      el.welcome.hidden = false;
    } else {
      el.errorMsg.textContent = msg;
      el.error.hidden = false;
    }
  } finally {
    state.scanning = false;
    el.cancel.hidden = true;
    el.scan.disabled = false;
  }
}

/* ══════════════════════════════════ Navigation ════════════════════════════════ */

const fetchDepth = () => Math.min(8, Number(el.depth.value) + 2);

async function zoomInto(id, rect) {
  if (id < 0 || id === state.view.id) return;
  el.tooltip.hidden = true;
  const res = await state.backend.getNode(id, fetchDepth());
  state.view = res.node;
  state.trail = res.trail;
  tm.render(state.view, rect ? { dir: "in", rect } : null);
  renderCrumbs();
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
    toast("Décochez « Dossiers seuls » pour revoir ces fichiers.");
    return;
  }
  if (!(node.parentId >= 0)) {
    // Reliquat d'une vue déjà déployée : le rouvrir renverrait la même chose.
    // On oriente vers les outils faits pour ça plutôt que de ne rien faire.
    toast(
      `${fmt.count(node.hiddenCount || 0)} éléments trop petits pour être dessinés — voyez « Plus gros fichiers » ou zoomez dans le dossier.`
    );
    return;
  }
  el.tooltip.hidden = true;
  try {
    const res = await state.backend.expandNode(node.parentId);
    state.view = res.node;
    state.trail = res.trail;
    tm.render(state.view, null);
    renderCrumbs();
    refreshList();
    refreshLocked();
    toast(
      `Vue détaillée : ${fmt.count(node.hiddenCount || 0)} élément(s) auparavant regroupé(s) sont maintenant affichés.`
    );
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
  refreshList();
  refreshLocked();
}

function goUp() {
  if (state.trail.length < 2) return;
  zoomOutTo(state.trail[state.trail.length - 2].id);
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

async function selectNode(node) {
  if (!node || node.id < 0) return;
  state.selected = node;
  tm.setSelected(node.id);
  resetAssistant(node);
  try {
    renderDetails(await state.backend.nodeDetails(node.id));
  } catch {
    renderDetails(null);
  }
}

function renderDetails(d) {
  if (!d) {
    el.details.className = "details empty";
    el.details.textContent =
      "Survolez ou cliquez un rectangle pour voir les informations du fichier.";
    el.actions.hidden = true;
    return;
  }
  const it = d.item;
  el.details.className = "details";
  el.details.innerHTML = `
    <div class="d-name"><i class="sw ico ${it.category}">${icon(CATEGORY_ICON[it.category], 11)}</i><span>${escapeHtml(it.name)}</span></div>
    <div class="d-path">${escapeHtml(it.path)}</div>
    <div class="d-grid">
      <span>Taille</span><b>${fmt.bytes(it.size)}</b>
      <span>Type</span><b>${it.isDir ? "Dossier" : "Fichier"}</b>
      ${it.isDir ? `<span>Contenu</span><b>${fmt.count(d.files)} fichiers</b>` : ""}
      <span>Part du parent</span><b>${fmt.percent(d.percentOfParent)}</b>
      <span>Part du scan</span><b>${fmt.percent(d.percentOfRoot)}</b>
      ${d.modified ? `<span>Modifié</span><b>${escapeHtml(d.modified)}</b>` : ""}
    </div>
    <div class="d-note ${it.category}">
      <b>${escapeHtml(it.ruleLabel || fmt.CATEGORY_LABEL[it.category])}</b>
      ${escapeHtml(d.explanation)}
    </div>`;
  el.actions.hidden = false;
}

/* ═══════════════════════════════════ Assistant ════════════════════════════════ */

function resetAssistant(node = null) {
  chat.nodeId = node ? node.id : null;
  chat.history = [];
  chat.busy = false;
  el.aiResult.hidden = true;
  el.aiResult.innerHTML = "";
  const active = Boolean(node);
  el.aiEmpty.hidden = active;
  el.aiPrompts.hidden = !active;
  el.aiForm.hidden = !active;
  if (!active) return;

  el.aiPrompts.innerHTML = "";
  for (const q of PROMPTS) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = q;
    b.addEventListener("click", () => askAssistant(q));
    el.aiPrompts.appendChild(b);
  }
}

async function askAssistant(question) {
  if (chat.busy || chat.nodeId === null) return;
  if (!ai.isReady()) {
    el.aiResult.hidden = false;
    el.aiResult.innerHTML = `<div class="ai-error">Aucun modèle configuré. Ouvrez les réglages pour brancher Ollama (local) ou une clé API.</div>`;
    openSettings();
    return;
  }
  chat.busy = true;
  el.aiResult.hidden = false;
  el.aiResult.innerHTML = `<div class="ai-loading">${icon("spinner", 15)}<span>Analyse en cours…</span></div>`;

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

const VERDICT_LABEL = {
  safe: "Suppression sans risque",
  caution: "Supprimable, avec une contrepartie",
  danger: "À ne pas supprimer",
  unknown: "Impossible de trancher",
};

function renderAnswer(question, a) {
  const parts = [
    `<div class="ai-verdict ${a.verdict}">
       ${icon(VERDICT_ICON[a.verdict], 15)}
       <span>${escapeHtml(a.title || VERDICT_LABEL[a.verdict])}</span>
       ${a.confidence !== null ? `<span class="ai-conf">${a.confidence} %</span>` : ""}
     </div>`,
    `<div class="ai-summary">${escapeHtml(a.summary)}</div>`,
  ];
  if (a.reasons.length) {
    parts.push(`<ul>${a.reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}</ul>`);
  }
  if (a.recommendation) {
    parts.push(
      `<div class="ai-block"><b>À faire</b>${escapeHtml(a.recommendation)}</div>`
    );
  }
  if (a.alternative) {
    parts.push(
      `<div class="ai-block"><b>Méthode plus sûre</b>${escapeHtml(a.alternative)}</div>`
    );
  }
  const s = ai.loadSettings();
  parts.push(
    `<div class="ai-meta">${escapeHtml(question)} — réponse de ${escapeHtml(s.model)} (${escapeHtml(s.provider)}).
     Un modèle peut se tromper : le verdict du moteur de règles reste la référence.</div>`
  );
  el.aiResult.innerHTML = parts.join("");
}

/* ════════════════════════════════════ Réglages ════════════════════════════════ */

function renderSettingsForm() {
  const s = ai.loadSettings();

  // Les fournisseurs sont groupés en `<optgroup>` : les trois moteurs mis en
  // avant d'abord, les compatibles historiques ensuite.
  const groups = new Map();
  for (const [key, p] of Object.entries(ai.PROVIDERS)) {
    const g = p.group || "Autres";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push([key, p]);
  }
  el.setProvider.innerHTML = [...groups]
    .map(
      ([label, items]) => `
      <optgroup label="${escapeHtml(label)}">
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
  el.setProviderNote.textContent = p.note;
  el.setNote.textContent = p.docs;
  el.setModelNote.textContent = p.needsKey
    ? "Saisissez un identifiant de modèle, ou cliquez sur Détecter."
    : "« Détecter » liste les modèles déjà téléchargés sur cette machine.";
  el.keyField.hidden = !p.needsKey;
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

function openSettings() {
  renderSettingsForm();
  el.settings.hidden = false;
  el.setUrl.focus();
}

async function fetchModels() {
  const s = currentForm();
  setStatus("Interrogation du service…");
  try {
    const models = await ai.listModels(s);
    if (!models.length) {
      setStatus("Le service répond mais ne déclare aucun modèle.", "err");
      return;
    }
    el.modelList.innerHTML = models.map((m) => `<option value="${escapeHtml(m)}"></option>`).join("");
    if (!models.includes(s.model)) el.setModel.value = models[0];
    setStatus(`${models.length} modèle(s) détecté(s).`, "ok");
  } catch (e) {
    setStatus(errMsg(e), "err");
  }
}

async function testConnection() {
  const s = currentForm();
  if (!ai.isReady(s)) {
    setStatus("Renseignez au minimum une adresse, un modèle et — si nécessaire — une clé.", "err");
    return;
  }
  setStatus("Envoi d'une requête de test…");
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
    setStatus(`Connexion établie. Réponse : « ${reply.trim().slice(0, 60)} »`, "ok");
  } catch (e) {
    setStatus(errMsg(e), "err");
  } finally {
    el.btnTest.disabled = false;
  }
}

/* ═════════════════════════════ Liste latérale / recherche ═════════════════════ */

async function refreshList() {
  if (state.searching) return;
  el.listTitle.textContent = "Plus gros fichiers";
  const hits = await state.backend.largestFiles(state.view.id, 14);
  paintList(hits, "Aucun fichier dans cette zone.");
}

function paintList(hits, emptyMsg) {
  el.list.innerHTML = "";
  if (!hits.length) {
    el.list.innerHTML = `<li class="empty">${escapeHtml(emptyMsg)}</li>`;
    return;
  }
  for (const h of hits) {
    const li = document.createElement("li");
    li.title = `${h.path}\n${h.ruleLabel || ""}`;
    li.innerHTML = `<i class="sw ${h.category}"></i>
      <span class="h-name">${escapeHtml(h.name)}</span>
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
    ? `Windows a refusé la lecture de ${fmt.count(hits.length)} dossier(s) ici. Leur contenu n'est pas mesuré : ils comptent pour 0 octet dans la carte.`
    : `Aucun dossier bloqué dans cette vue — ${fmt.count(total)} sur l'ensemble du scan.`;

  el.lockedList.innerHTML = "";
  for (const h of hits) {
    const li = document.createElement("li");
    li.title = h.path;
    li.innerHTML = `<i class="sw caution"></i>
      <span class="h-name">${escapeHtml(h.name)}</span>
      <span class="h-size">bloqué</span>`;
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
  const ok = window.confirm(
    "Redémarrer SpaceSniffer RS avec les droits administrateur ?\n\n" +
      "Windows affichera sa demande d'autorisation (UAC). Le scan en cours sera perdu " +
      "et devra être relancé, mais les dossiers protégés seront alors mesurables."
  );
  if (!ok) return;
  try {
    await state.backend.relaunchElevated();
  } catch (e) {
    toast(errMsg(e), true);
  }
}

let searchTimer = null;
function onSearch() {
  clearTimeout(searchTimer);
  const q = el.search.value.trim();
  searchTimer = setTimeout(async () => {
    if (!q) {
      state.searching = false;
      refreshList();
      return;
    }
    state.searching = true;
    const hits = await state.backend.find(q, 40);
    el.listTitle.textContent = `Résultats — ${fmt.count(hits.length)}`;
    paintList(hits, "Aucune correspondance.");
  }, 220);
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
      <div class="t-row"><span>Éléments regroupés</span><b>${fmt.count(node.hiddenCount || 0)}</b></div>
      <div class="t-row"><span>Poids cumulé</span><b>${fmt.bytes(node.size)}</b></div>
      <div class="t-row"><span>Part de la vue</span><b>${fmt.percent(share)}</b></div>
      <div class="t-hint">${
        node.lumpedByFilter
          ? "Masqués par « Dossiers seuls »"
          : openable
            ? "Cliquez pour afficher le détail"
            : "Trop petits pour être dessinés un par un"
      }</div>`;
  } else {
    el.tooltip.innerHTML = `
      <div class="t-name"><i class="sw ${node.category}"></i>${escapeHtml(node.name)}</div>
      <div class="t-row"><span>${node.isDir ? "Dossier" : "Fichier"}</span><b>${fmt.bytes(node.size)}</b></div>
      <div class="t-row"><span>Part de la vue</span><b>${fmt.percent(share)}</b></div>
      ${node.isDir ? `<div class="t-row"><span>Fichiers</span><b>${fmt.count(node.files)}</b></div>` : ""}
      <div class="t-row"><span>Règle</span><b>${escapeHtml(node.ruleLabel || fmt.CATEGORY_LABEL[node.category])}</b></div>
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
  const add = (name, label, fn, cls = "") => {
    const b = document.createElement("button");
    b.innerHTML = `${icon(name, 14)}<span>${label}</span>`;
    if (cls) b.className = cls;
    b.addEventListener("click", () => {
      closeContextMenu();
      fn();
    });
    el.ctx.appendChild(b);
  };

  add("sparkles", "Demander à l'assistant", async () => {
    await selectNode(node);
    askAssistant(PROMPTS[0]);
  });
  el.ctx.appendChild(document.createElement("hr"));
  if (node.isDir) add("chevron", "Zoomer dans ce dossier", () => zoomInto(node.id, null));
  add("external", "Ouvrir", () => guard(state.backend.openItem(node.path)));
  add("folder", "Afficher dans l'explorateur", () => guard(state.backend.revealItem(node.path)));
  add("copy", "Copier le chemin", () => copyPath(node.path));
  el.ctx.appendChild(document.createElement("hr"));
  add("trash", "Mettre à la corbeille…", () => trashNode(node), "danger");

  el.ctx.hidden = false;
  const r = el.ctx.getBoundingClientRect();
  el.ctx.style.left = `${Math.min(event.clientX, window.innerWidth - r.width - 8)}px`;
  el.ctx.style.top = `${Math.min(event.clientY, window.innerHeight - r.height - 8)}px`;
}

const closeContextMenu = () => (el.ctx.hidden = true);

async function trashNode(node) {
  const warn =
    node.category === "danger"
      ? "\n\n⚠ Cet élément est classé « système critique ». Le supprimer peut rendre Windows instable."
      : node.category === "caution"
        ? "\n\n⚠ Cet élément appartient à un programme installé. Préférez une désinstallation propre."
        : "";
  const ok = window.confirm(
    `Envoyer à la corbeille :\n${node.path}\n(${fmt.bytes(node.size)})${warn}`
  );
  if (!ok) return;
  try {
    const freed = await state.backend.trashItem(node.id);
    // La corbeille ne libère pas l'espace disque (les octets restent dans
    // $Recycle.Bin) : on n'ajuste que le total de l'arbre scanné.
    state.summary.totalBytes = Math.max(0, state.summary.totalBytes - freed);
    toast(`${fmt.bytes(freed)} déplacés vers la corbeille.`);
    const res = await state.backend.getNode(state.view.id, fetchDepth());
    state.view = res.node;
    tm.render(state.view, null);
    refreshList();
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
    toast("Chemin copié.");
  } catch {
    const ta = document.createElement("textarea");
    ta.value = path;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    toast("Chemin copié.");
  }
}

/* ═══════════════════════════════ Statut & toasts ══════════════════════════════ */

function updateStatus() {
  const s = state.summary;
  if (!s) return;
  el.stRoot.textContent = state.trail.length ? state.trail[0].name : "—";
  el.stSize.textContent = `${fmt.bytes(s.totalBytes)} analysés`;
  el.stCount.textContent =
    `${fmt.count(s.scannedFiles)} fichiers · ${fmt.count(s.scannedDirs)} dossiers · ` +
    `${fmt.duration(s.durationMs)}` +
    (s.errors ? ` · ${fmt.count(s.errors)} erreurs de lecture` : "") +
    (s.deniedDirs ? ` · ${fmt.count(s.deniedDirs)} dossiers bloqués` : "");

  if (s.diskTotal) {
    const used = s.diskTotal - (s.diskFree ?? 0);
    el.stDisk.hidden = false;
    el.stDiskFill.style.width = `${((used / s.diskTotal) * 100).toFixed(1)}%`;
    el.stDiskLabel.textContent = `${fmt.bytes(s.diskFree ?? 0)} libres / ${fmt.bytes(s.diskTotal)}`;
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
  el.search.addEventListener("input", onSearch);

  el.dirsOnly.addEventListener("change", () => tm.setDirsOnly(el.dirsOnly.checked));
  el.depth.addEventListener("change", () => tm.setDepth(Number(el.depth.value)));

  el.actions.addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (!act || !state.selected) return;
    if (act === "open") guard(state.backend.openItem(state.selected.path));
    if (act === "reveal") guard(state.backend.revealItem(state.selected.path));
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
  el.aiSettings.addEventListener("click", openSettings);

  // Dossiers inaccessibles
  el.elevate.addEventListener("click", elevate);

  // Sécurité
  el.securityBtn.addEventListener("click", sec.open);

  // Réglages
  el.settingsBtn.addEventListener("click", openSettings);
  el.setProvider.addEventListener("change", () => applyProvider(el.setProvider.value, true));
  el.settingsClose.addEventListener("click", () => (el.settings.hidden = true));
  el.settings.addEventListener("click", (e) => {
    if (e.target === el.settings) el.settings.hidden = true;
  });
  el.btnFetchModels.addEventListener("click", fetchModels);
  el.btnTest.addEventListener("click", testConnection);
  el.btnSave.addEventListener("click", () => {
    const s = currentForm();
    ai.saveSettings(s);
    el.settings.hidden = true;
    toast(
      ai.isReady(s)
        ? `Assistant prêt : ${s.model} (${s.provider}).`
        : "Réglages enregistrés, mais la configuration est incomplète."
    );
  });

  window.addEventListener("click", closeContextMenu);
  window.addEventListener("blur", closeContextMenu);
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
      if (e.key === "Escape") e.target.blur();
      return;
    }
    if (e.key === "Backspace" || (e.altKey && e.key === "ArrowLeft")) {
      e.preventDefault();
      goUp();
    } else if (e.key === "Escape") {
      closeContextMenu();
      if (state.scanning) state.backend.cancelScan();
    } else if (e.key === "Home" && state.trail.length) {
      zoomOutTo(state.trail[0].id);
    } else if (e.key === "F5") {
      e.preventDefault();
      startScan(el.path.value);
    }
  });

  $("treemap").addEventListener("mouseleave", () => (el.tooltip.hidden = true));
}
