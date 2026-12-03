/**
 * Pont IPC vers le backend Rust.
 *
 * Si la page ne tourne pas dans Tauri (ouverture directe de src/index.html dans
 * un navigateur), on bascule sur le backend de démonstration `mock.js` : l'UI
 * reste entièrement manipulable sans compiler le Rust.
 */

const tauri = window.__TAURI__;
export const IS_TAURI = Boolean(tauri && tauri.core && tauri.core.invoke);

let backend = null;

async function real() {
  const { invoke } = tauri.core;
  const { listen } = tauri.event;
  return {
    isMock: false,
    listDrives: () => invoke("list_drives"),
    quickTargets: () => invoke("quick_targets"),
    startScan: (path, live = false, opts = {}) =>
      invoke("start_scan", { path, live, opts: { live, ...opts } }),
    cancelScan: () => invoke("cancel_scan"),
    getNode: (id, depth = 5) => invoke("get_node", { id, depth }),
    expandNode: (id) => invoke("expand_node", { id }),
    lockedItems: (id, limit = 60) => invoke("locked_items", { id, limit }),
    nodeDetails: (id) => invoke("node_details", { id }),
    largestFiles: (id, limit = 15) => invoke("largest_files", { id, limit }),
    find: (query, limit = 40) => invoke("find", { query, limit }),
    openItem: (path) => invoke("open_item", { path }),
    revealItem: (path) => invoke("reveal_item", { path }),
    trashItem: (id) => invoke("trash_item", { id }),
    syncView: (id, depth = 5) => invoke("sync_view", { id, depth }),
    aiContext: (id) => invoke("ai_context", { id }),
    aiAsk: (req) => invoke("ai_ask", { req }),
    aiModels: (provider, baseUrl, apiKey) =>
      invoke("ai_models", { provider, baseUrl, apiKey }),
    isElevated: () => invoke("is_elevated"),
    relaunchElevated: () => invoke("relaunch_elevated"),
    securityScan: (req) => invoke("security_scan", { req }),
    securityCancel: () => invoke("security_cancel"),
    securityStatus: () => invoke("security_status"),
    onProgress: (cb) => {
      const p = listen("scan://progress", (e) => cb(e.payload));
      return () => p.then((un) => un());
    },
    /**
     * Vues partielles émises pendant un scan en mode progressif. Le backend n'en
     * envoie que si `startScan` a été appelé avec `live`.
     */
    onSnapshot: (cb) => {
      const p = listen("scan://snapshot", (e) => cb(e.payload));
      return () => p.then((un) => un());
    },
    /**
     * Flux de l'analyse de sécurité. Les constats arrivent un par un pendant
     * l'analyse : l'utilisateur voit les résultats se remplir au lieu d'attendre
     * plusieurs minutes devant une barre muette.
     */
    onSecurity: ({ progress, finding, done }) => {
      const subs = [
        listen("security://progress", (e) => progress && progress(e.payload)),
        listen("security://finding", (e) => finding && finding(e.payload)),
        listen("security://done", (e) => done && done(e.payload)),
      ];
      return () => subs.forEach((p) => p.then((un) => un()));
    },
  };
}

/** Résout le backend une seule fois, puis le mémorise. */
export async function api() {
  if (backend) return backend;
  if (IS_TAURI) {
    backend = await real();
  } else {
    const { mock } = await import("./mock.js");
    backend = mock;
  }
  return backend;
}
