/**
 * Backend de démonstration.
 *
 * Utilisé uniquement quand la page tourne hors de Tauri (simple ouverture de
 * src/index.html dans un navigateur) : il génère une fausse arborescence
 * Windows pour pouvoir travailler l'UI sans compiler le Rust. En production,
 * `api.js` détecte `window.__TAURI__` et n'importe jamais ce module.
 */

/* ── Générateur pseudo-aléatoire déterministe (mulberry32) ─────────────────── */
function rng(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = rng(20260828);

/** Taille log-normale autour de `avg` : quelques gros fichiers, beaucoup de petits. */
function sizeAround(avg) {
  const u = Math.max(rnd(), 1e-6);
  return Math.max(1024, Math.round(avg * Math.exp(2.1 * (Math.log(u) + 0.9))));
}

/* ── Squelette d'un C:\ crédible ───────────────────────────────────────────── */
const L = (files, ext, avg) => ({ files, ext, avg });

const SKELETON = [
  ["Windows", [
    ["System32", L(2400, ["dll", "sys", "exe", "mui", "cpl"], 320e3)],
    ["SysWOW64", L(1400, ["dll", "sys", "exe"], 260e3)],
    ["WinSxS", L(6000, ["dll", "cat", "manifest"], 190e3)],
    ["assembly", L(700, ["dll"], 240e3)],
    ["Fonts", L(420, ["ttf", "otf"], 640e3)],
    ["Installer", L(300, ["msi", "msp"], 12e6)],
    ["Temp", L(260, ["tmp", "log", "dmp"], 3.5e6)],
    ["Logs", L(340, ["log", "etl"], 2.2e6)],
    ["Prefetch", L(180, ["pf"], 90e3)],
    ["SoftwareDistribution", [["Download", L(90, ["cab", "msu", "esd"], 42e6)]]],
    ["Minidump", L(24, ["dmp"], 180e6)],
  ]],
  ["Program Files", [
    ["Microsoft Office", [
      ["root", L(1200, ["dll", "exe"], 900e3)],
      ["Updates", L(60, ["msp"], 24e6)],
    ]],
    ["Adobe", [["Photoshop 2026", L(900, ["dll", "exe", "dat"], 2.4e6)]]],
    ["Docker", [["resources", L(120, ["exe", "iso", "dll"], 60e6)]]],
    ["Git", [["mingw64", L(1800, ["exe", "dll"], 400e3)]]],
    ["NVIDIA Corporation", L(600, ["dll", "exe", "sys"], 3.2e6)],
  ]],
  ["Program Files (x86)", [
    ["Steam", [
      ["steamapps", [
        ["common", [
          ["Cyberpunk 2077", L(340, ["archive", "dat", "exe"], 320e6)],
          ["Baldurs Gate 3", L(280, ["pak", "exe"], 260e6)],
        ]],
        ["downloading", L(40, ["tmp", "part"], 180e6)],
        ["shadercache", L(900, ["cache", "bin"], 1.8e6)],
      ]],
    ]],
    ["Common Files", L(700, ["dll", "exe"], 600e3)],
  ]],
  ["ProgramData", [
    ["Package Cache", L(220, ["msi", "exe"], 18e6)],
    ["Microsoft", [["Windows Defender", L(400, ["dll", "vdm", "exe"], 4e6)]]],
    ["chocolatey", L(180, ["exe", "nupkg"], 6e6)],
  ]],
  ["Users", [
    ["33665", [
      ["Documents", [
        ["Projets", L(2200, ["js", "rs", "md", "json", "png"], 120e3)],
        ["Factures", L(180, ["pdf"], 900e3)],
        ["Rapports", L(90, ["docx", "xlsx", "pdf"], 3.4e6)],
      ]],
      ["Downloads", L(420, ["zip", "exe", "iso", "pdf", "mp4", "crdownload"], 48e6)],
      ["Pictures", L(3400, ["jpg", "png", "heic", "raw"], 4.2e6)],
      ["Videos", L(220, ["mp4", "mkv", "mov"], 620e6)],
      ["Music", L(1800, ["mp3", "flac"], 9e6)],
      ["Desktop", L(140, ["lnk", "txt", "png", "xlsx"], 1.2e6)],
      ["AppData", [
        ["Local", [
          ["Temp", L(1400, ["tmp", "log", "dat", "dmp"], 5.5e6)],
          ["Packages", L(2600, ["dat", "db", "dll"], 1.4e6)],
          ["Google", [["Chrome", [
            ["User Data", [["Default", [["Cache", L(2200, ["cache", "bin"], 900e3)]]]]],
          ]]]],
          ["Microsoft", [["Edge", [["User Data", [["Default", [["Code Cache", L(1400, ["cache"], 700e3)]]]]]]]]],
          ["CrashDumps", L(60, ["dmp"], 220e6)],
          ["Programs", [["Microsoft VS Code", L(1900, ["exe", "dll", "js", "json"], 320e3)]]],
          ["pip", [["cache", L(900, ["whl", "bin"], 3.6e6)]]],
        ]],
        ["Roaming", [
          ["npm-cache", [["_cacache", L(4200, ["json", "bin"], 260e3)]]],
          ["Code", [["logs", L(600, ["log"], 400e3)], ["User", L(240, ["json"], 40e3)]]],
        ]],
      ]],
      ["source", [["repos", [
        ["api-gateway", [["node_modules", L(6800, ["js", "json", "ts", "map"], 42e3)], ["src", L(320, ["ts", "tsx"], 18e3)]]],
        ["moteur-3d", [["target", [["debug", L(1800, ["rlib", "d", "exe", "pdb"], 2.8e6)]]], ["src", L(180, ["rs"], 22e3)]]],
      ]]]],
    ]],
    ["Public", L(120, ["jpg", "mp4"], 8e6)],
  ]],
  ["$Recycle.Bin", L(240, ["dat", "zip", "docx", "mp4"], 22e6)],
  // Dossiers vides côté démo : ils tiennent le rôle des dossiers que Windows
  // refuse de lire, pour pouvoir travailler le panneau « inaccessibles ».
  ["System Volume Information", []],
  ["Config.Msi", []],
  ["Documents and Settings", []],
  ["hiberfil.sys", L(0, [], 0)],
];

/** Dossiers simulés comme refusés par Windows (`PermissionDenied`). */
const DENIED_NAMES = new Set([
  "system volume information",
  "config.msi",
  "documents and settings",
]);

const BASENAMES = [
  "core", "engine", "index", "module", "driver", "runtime", "service", "client", "vendor",
  "config", "bundle", "helper", "shell", "render", "audio", "video", "network", "cache",
  "session", "update", "install", "profile", "backup", "archive", "report", "capture",
  "sample", "asset", "texture", "shader", "locale", "policy", "manifest", "worker",
];

let NODES = [];

function push(name, parent, isDir, size) {
  const id = NODES.length;
  NODES.push({
    id,
    name,
    parent,
    children: [],
    size,
    files: 0,
    isDir,
    rule: ruleOf("file"),
    modified: Date.now() - Math.floor(rnd() * 730) * 86400e3,
  });
  if (parent !== null) NODES[parent].children.push(id);
  return id;
}

function materialize(spec, parent) {
  for (const [name, body] of spec) {
    if (Array.isArray(body)) {
      materialize(body, push(name, parent, true, 0));
    } else if (body.files === 0) {
      // Entrée « fichier unique » du squelette (ex. hiberfil.sys).
      push(name, parent, false, 12 * 1024 ** 3);
    } else {
      const dir = push(name, parent, true, 0);
      for (let i = 0; i < body.files; i++) {
        const base = BASENAMES[Math.floor(rnd() * BASENAMES.length)];
        const ext = body.ext[Math.floor(rnd() * body.ext.length)];
        const n = `${base}${i % 7 === 0 ? "" : "_" + (100 + Math.floor(rnd() * 899))}.${ext}`;
        push(n, dir, false, sizeAround(body.avg));
      }
    }
  }
}

/* ── Moteur de règles simplifié, calqué sur rules.rs ───────────────────────── */

/** Sous-ensemble des règles de rules.rs, suffisant pour la démo. */
const RULE = {
  win_system32: ["System32 / SysWOW64", "danger", "Bibliothèques et exécutables du système. Supprimer un seul fichier ici peut empêcher Windows de démarrer."],
  win_sxs: ["WinSxS — magasin de composants", "danger", "Sa taille affichée est trompeuse : la plupart des fichiers sont des liens durs déjà comptés ailleurs. Se nettoie via DISM uniquement."],
  win_installer: ["Windows\\Installer", "danger", "Caches MSI nécessaires pour réparer, mettre à jour ou désinstaller les logiciels."],
  win_root: ["Dossier Windows", "danger", "Le cœur du système d'exploitation."],
  swapfile: ["Mémoire virtuelle / veille prolongée", "danger", "Géré par Windows et verrouillé en permanence."],
  ext_system: ["Composant système", "danger", "Bibliothèque ou pilote dont dépend un logiciel ou Windows."],
  program_files: ["Programme installé", "caution", "Passez par « Applications et fonctionnalités » plutôt que par une suppression manuelle."],
  programdata: ["Données de programme", "caution", "Données partagées entre utilisateurs : licences, bases, configurations."],
  appdata_roaming: ["Profil d'application", "caution", "Réglages et comptes de vos applications — pas un cache."],
  game_library: ["Bibliothèque de jeux", "caution", "Désinstallez depuis le launcher pour garder les sauvegardes."],
  package_cache: ["Cache d'installeurs", "caution", "Conservé pour la réparation et la mise à jour."],
  ext_executable: ["Exécutable ou installeur", "caution", "Sans risque système, mais vous perdez le logiciel."],
  temp_dir: ["Dossier temporaire", "safe", "Fichiers de travail que les applications oublient de nettoyer."],
  browser_cache: ["Cache de navigateur", "safe", "Ni mots de passe ni historique : juste des pages en cache."],
  shader_cache: ["Cache de shaders / GPU", "safe", "Régénéré automatiquement par le pilote graphique."],
  pkg_cache: ["Cache de gestionnaire de paquets", "safe", "Archives retéléchargées à la demande."],
  build_output: ["Artefacts de compilation", "safe", "Régénéré par une simple recompilation."],
  node_modules: ["Dépendances node_modules", "safe", "Reconstruit intégralement par « npm install »."],
  logs: ["Journaux", "safe", "Utiles quelques jours, inutiles ensuite."],
  crash_dump: ["Rapport de plantage", "safe", "Vidage mémoire de plusieurs centaines de Mo, sans usage passé le diagnostic."],
  win_update_cache: ["Cache de Windows Update", "safe", "Paquets déjà installés, recréés au besoin."],
  prefetch: ["Prefetch", "safe", "Statistiques de démarrage reconstruites en quelques lancements."],
  recycle_bin: ["Corbeille", "safe", "Fichiers déjà supprimés qui occupent encore le disque."],
  download_cache: ["Téléchargement interrompu", "safe", "Fichier partiel inutilisable en l'état."],
  temp_file: ["Fichier temporaire", "safe", "Fichier de travail laissé derrière par une application."],
  user_data: ["Données personnelles", "neutral", "Rien ne les régénérera : vérifiez qu'une sauvegarde existe."],
  downloads: ["Téléchargements", "neutral", "Presque toujours récupérable, mais jetez-y un œil avant."],
  media: ["Photo, vidéo ou audio", "neutral", "Poids lourd typique d'un disque personnel."],
  document: ["Document", "neutral", "Document bureautique ou PDF."],
  archive: ["Archive ou image disque", "neutral", "Souvent un doublon compressé de données déjà extraites."],
  source_code: ["Code source", "neutral", "Léger, et normalement versionné dans un dépôt Git."],
  folder: ["Dossier", "neutral", "C'est son contenu qui compte."],
  access_denied: [
    "Accès refusé",
    "caution",
    "Windows a refusé la lecture de ce dossier : son contenu n'a pas pu être mesuré et la taille affichée (0 octet) est donc fausse. Relancez l'analyse en administrateur pour le mesurer.",
  ],
  file: ["Fichier standard", "neutral", "Aucune règle ne s'applique — demandez à l'assistant."],
};

const ruleOf = (key) => ({ key, label: RULE[key][0], category: RULE[key][1], detail: RULE[key][2] });
const DISPOSABLE = /(^|\\)(temp|tmp|cache|caches|code cache|shadercache|logs|prefetch|crashdumps|node_modules|_cacache|npm-cache|\$recycle\.bin|minidump|downloading)$/i;
const DISPOSABLE_PATH = /\\(appdata\\local\\temp|windows\\temp|windows\\logs|windows\\prefetch|softwaredistribution\\download|pip\\cache)/i;
const CRITICAL = /\\windows\\(system32|syswow64|winsxs|assembly|fonts|boot|servicing)/i;
const PROGRAMS = /\\(program files( \(x86\))?|programdata|appdata\\local\\programs)(\\|$)/i;
const SAFE_EXT = /\.(tmp|temp|log|log1|bak|old|cache|dmp|chk|crdownload|part|etl|pf)$/i;
const DANGER_EXT = /\.(dll|sys|drv|ocx|cpl|efi|mui|cat|winmd|vdm)$/i;
const CAUTION_EXT = /\.(exe|msi|msu|msp|com|bat|cmd|ps1|appx|msix|nupkg|whl|esd|cab)$/i;

/** Renvoie une règle (et non une simple couleur), comme le fait rules.rs. */
function classify(node, path, parentRule) {
  const lower = node.name.toLowerCase();
  if (parentRule.category === "safe") return parentRule;

  if (node.isDir) {
    if (/(^|\\)(temp|tmp)$/i.test(path) || /\\(appdata\\local\\temp|windows\\temp)/i.test(path))
      return ruleOf("temp_dir");
    if (/(^|\\)(cache|caches|code cache|gpucache|inetcache)$/i.test(path)) return ruleOf("browser_cache");
    if (/(^|\\)shadercache$/i.test(path)) return ruleOf("shader_cache");
    if (/(^|\\)(node_modules)$/i.test(path)) return ruleOf("node_modules");
    if (/(^|\\)(target|build|dist|obj|debug|__pycache__)$/i.test(path)) return ruleOf("build_output");
    if (/(^|\\)(_cacache|npm-cache|pip|yarn)$/i.test(path) || /pip\\cache/i.test(path)) return ruleOf("pkg_cache");
    if (/(^|\\)logs?$/i.test(path)) return ruleOf("logs");
    if (/(^|\\)(crashdumps|minidump)$/i.test(path)) return ruleOf("crash_dump");
    if (/(^|\\)prefetch$/i.test(path)) return ruleOf("prefetch");
    if (/(^|\\)\$recycle\.bin$/i.test(path)) return ruleOf("recycle_bin");
    if (/(^|\\)downloading$/i.test(path)) return ruleOf("download_cache");
    if (/softwaredistribution\\download/i.test(path)) return ruleOf("win_update_cache");
    if (/(^|\\)(documents|pictures|videos|music|desktop)$/i.test(path)) return ruleOf("user_data");
    if (/(^|\\)downloads$/i.test(path)) return ruleOf("downloads");
    if (/\\windows\\(system32|syswow64)/i.test(path)) return ruleOf("win_system32");
    if (/\\windows\\winsxs/i.test(path)) return ruleOf("win_sxs");
    if (/\\windows\\installer/i.test(path)) return ruleOf("win_installer");
    if (CRITICAL.test(path) || /^[a-z]:\\windows$/i.test(path)) return ruleOf("win_root");
    if (parentRule.category === "danger") return parentRule;
    if (/(^|\\)steamapps$/i.test(path)) return ruleOf("game_library");
    if (/(^|\\)package cache$/i.test(path)) return ruleOf("package_cache");
    if (/\\appdata\\roaming\\/i.test(path)) return ruleOf("appdata_roaming");
    if (/\\programdata\\/i.test(path)) return ruleOf("programdata");
    if (PROGRAMS.test(path)) return ruleOf("program_files");
    return parentRule.category === "caution" ? parentRule : ruleOf("folder");
  }

  if (/^(pagefile|hiberfil|swapfile)\.sys$/i.test(lower)) return ruleOf("swapfile");
  if (/\.(log|log1|etl)$/i.test(lower)) return ruleOf("logs");
  if (/\.(dmp|mdmp)$/i.test(lower)) return ruleOf("crash_dump");
  if (/\.(crdownload|part|partial)$/i.test(lower)) return ruleOf("download_cache");
  if (SAFE_EXT.test(lower)) return ruleOf("temp_file");
  if (parentRule.category === "danger") return parentRule;
  if (DANGER_EXT.test(lower)) return ruleOf("ext_system");
  if (CAUTION_EXT.test(lower)) return ruleOf("ext_executable");
  if (parentRule.category === "caution") return parentRule;
  if (/\.(jpg|jpeg|png|heic|raw|mp4|mkv|mov|mp3|flac|webp)$/i.test(lower)) return ruleOf("media");
  if (/\.(pdf|docx?|xlsx?|pptx?|txt|md)$/i.test(lower)) return ruleOf("document");
  if (/\.(zip|rar|7z|iso|cab|esd|archive|pak)$/i.test(lower)) return ruleOf("archive");
  if (/\.(rs|js|ts|tsx|py|json|yml|toml|html|css)$/i.test(lower)) return ruleOf("source_code");
  return ruleOf("file");
}

function pathOf(id) {
  const parts = [];
  let cur = id;
  while (NODES[cur].parent !== null) {
    parts.push(NODES[cur].name);
    cur = NODES[cur].parent;
  }
  const root = NODES[0].name.replace(/\\$/, "");
  return parts.length ? `${root}\\${parts.reverse().join("\\")}` : NODES[0].name;
}

function build(rootLabel) {
  NODES = [];
  push(rootLabel, null, true, 0);
  materialize(SKELETON, 0);
  // Règles (descendant) puis tailles cumulées (remontant).
  for (let i = 0; i < NODES.length; i++) {
    const n = NODES[i];
    const parentRule = n.parent === null ? ruleOf("folder") : NODES[n.parent].rule;
    n.rule = classify(n, pathOf(i), parentRule);
    // Équivalent de `scanner::mark_denied` : un dossier vide dont le nom fait
    // partie des emplacements protégés est marqué inaccessible.
    if (n.isDir && !n.children.length && DENIED_NAMES.has(n.name.toLowerCase())) {
      n.denied = true;
      n.rule = ruleOf("access_denied");
    }
  }
  for (let i = NODES.length - 1; i > 0; i--) {
    const n = NODES[i];
    NODES[n.parent].size += n.size;
    NODES[n.parent].files += n.isDir ? n.files : 1;
  }
}

/* ── Vues élaguées, mêmes règles que scanner.rs ────────────────────────────── */
const OPTS = { maxDepth: 5, maxChildren: 80, minChildren: 12, minRatio: 0.0008 };

function view(id) {
  const n = NODES[id];
  return {
    id,
    name: n.name,
    path: pathOf(id),
    size: n.size,
    isDir: n.isDir,
    files: n.files,
    category: n.rule.category,
    rule: n.rule.key,
    ruleLabel: n.rule.label,
    denied: Boolean(n.denied),
    children: [],
  };
}

function buildView(id, depthLeft, opts = OPTS, topLevel = true) {
  const v = view(id);
  const n = NODES[id];
  if (!n.children.length) return v;
  if (depthLeft === 0) {
    v.hasMore = true;
    return v;
  }
  const kids = [...n.children].sort((a, b) => NODES[b].size - NODES[a].size);
  const maxChildren = topLevel ? Math.max(opts.maxChildren, 350) : opts.maxChildren;
  const threshold = n.size * (topLevel ? opts.minRatio * 0.5 : opts.minRatio);
  let restSize = 0,
    restFiles = 0,
    restCount = 0;
  kids.forEach((kid, i) => {
    const k = NODES[kid];
    // Un dossier inaccessible pèse 0 : il serait toujours regroupé, alors que
    // c'est justement l'information à montrer.
    if (!k.denied && i >= opts.minChildren && (i >= maxChildren || k.size < threshold)) {
      restSize += k.size;
      restFiles += k.isDir ? k.files : 1;
      restCount++;
    } else {
      v.children.push(buildView(kid, depthLeft - 1, opts, false));
    }
  });
  if (restCount && restSize > 0) {
    v.hasMore = true;
    v.children.push({
      id: -1,
      name: `… ${restCount} éléments plus petits`,
      path: v.path,
      size: restSize,
      isDir: false,
      files: restFiles,
      category: "neutral",
      rule: "aggregate",
      ruleLabel: "Regroupement",
      aggregated: true,
      parentId: id,
      hiddenCount: restCount,
      children: [],
    });
  }
  return v;
}

function trailOf(id) {
  const out = [];
  let cur = id;
  while (cur !== null) {
    out.push({ id: cur, name: NODES[cur].name });
    cur = NODES[cur].parent;
  }
  return out.reverse();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let progressCb = null;
let snapshotCb = null;
let cancelled = false;

export const mock = {
  isMock: true,

  async listDrives() {
    return [
      { path: "C:\\", label: "Système (C:)", total: 1023 * 1024 ** 3, free: 93 * 1024 ** 3, removable: false },
      { path: "D:\\", label: "Données (D:)", total: 2047 * 1024 ** 3, free: 1340 * 1024 ** 3, removable: false },
      { path: "E:\\", label: "Sauvegarde USB", total: 465 * 1024 ** 3, free: 41 * 1024 ** 3, removable: true },
    ];
  },

  async quickTargets() {
    return [
      { path: "C:\\Users\\33665", label: "Profil utilisateur" },
      { path: "C:\\Users\\33665\\Downloads", label: "Téléchargements" },
      { path: "C:\\Users\\33665\\AppData\\Local", label: "AppData\\Local" },
    ];
  },

  async startScan(path, live = false, opts = {}) {
    cancelled = false;
    build(path.replace(/[\\/]+$/, "") + "\\");
    // Fausse progression pour montrer l'écran d'analyse.
    const total = NODES.length;
    const delay = opts.skipDeniedProbe || (opts.threads && opts.threads >= 16) ? 55 : 90;
    for (let step = 0; step < 14 && !cancelled; step++) {
      await sleep(delay);
      const done = Math.round((total * (step + 1)) / 14);
      if (progressCb) {
        progressCb({
          files: Math.round(done * 0.93),
          dirs: Math.round(done * 0.07),
          bytes: Math.round((NODES[0].size * (step + 1)) / 14),
          current: pathOf(Math.min(done, total - 1)),
        });
      }
      // Mode progressif : on simule la carte qui se remplit en dévoilant de
      // plus en plus de niveaux, faute de pouvoir simuler un walk réel.
      if (live && snapshotCb) {
        snapshotCb({
          node: buildView(0, Math.max(1, Math.round(((step + 1) / 14) * OPTS.maxDepth))),
          trail: trailOf(0),
        });
      }
    }
    if (cancelled) throw new Error("cancelled");
    return {
      root: { node: buildView(0, OPTS.maxDepth), trail: trailOf(0) },
      scannedFiles: NODES.filter((n) => !n.isDir).length,
      scannedDirs: NODES.filter((n) => n.isDir).length,
      errors: 3,
      durationMs: 1260,
      totalBytes: NODES[0].size,
      diskTotal: 1023 * 1024 ** 3,
      diskFree: 1023 * 1024 ** 3 - NODES[0].size,
      deniedDirs: opts.skipDeniedProbe ? 0 : NODES.filter((n) => n.denied).length,
      elevated: false,
    };
  },

  async cancelScan() {
    cancelled = true;
  },

  async getNode(id, depth = 5) {
    return { node: buildView(id, depth), trail: trailOf(id) };
  },

  async expandNode(id) {
    const all = { maxDepth: 1, maxChildren: 4000, minChildren: 4000, minRatio: 0 };
    return { node: buildView(id, 1, all), trail: trailOf(id) };
  },

  async lockedItems(id, limit = 60) {
    const out = [];
    const queue = [id];
    while (queue.length && out.length < limit) {
      const cur = queue.shift();
      if (NODES[cur].denied && cur !== id) out.push(view(cur));
      queue.push(...NODES[cur].children);
    }
    return out;
  },

  async nodeDetails(id) {
    const n = NODES[id];
    const rootSize = Math.max(NODES[0].size, 1);
    const parentSize = Math.max(n.parent === null ? rootSize : NODES[n.parent].size, 1);
    return {
      item: {
        id,
        name: n.name,
        path: pathOf(id),
        size: n.size,
        isDir: n.isDir,
        category: n.rule.category,
        rule: n.rule.key,
        ruleLabel: n.rule.label,
      },
      files: n.files,
      modified: new Date(n.modified).toISOString().slice(0, 16).replace("T", " "),
      explanation: n.rule.detail,
      percentOfRoot: (n.size * 100) / rootSize,
      percentOfParent: (n.size * 100) / parentSize,
      trail: trailOf(id),
    };
  },

  async largestFiles(id, limit = 15) {
    const out = [];
    const stack = [id];
    while (stack.length) {
      const cur = stack.pop();
      const n = NODES[cur];
      if (n.isDir) stack.push(...n.children);
      else out.push(cur);
    }
    return out
      .sort((a, b) => NODES[b].size - NODES[a].size)
      .slice(0, limit)
      .map((i) => ({ ...view(i), files: undefined }));
  },

  async find(query, limit = 40) {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return NODES.filter((n) => n.name.toLowerCase().includes(q))
      .sort((a, b) => b.size - a.size)
      .slice(0, limit)
      .map((n) => view(n.id));
  },

  async openItem() {
    throw new Error("Indisponible en mode démo (hors Tauri).");
  },
  async revealItem() {
    throw new Error("Indisponible en mode démo (hors Tauri).");
  },
  async trashItem(id) {
    const n = NODES[id];
    const freed = n.size;
    const filesRemoved = n.isDir ? n.files : 1;
    let cur = n.parent;
    NODES[n.parent].children = NODES[n.parent].children.filter((c) => c !== id);
    while (cur !== null) {
      NODES[cur].size = Math.max(0, NODES[cur].size - freed);
      NODES[cur].files = Math.max(0, (NODES[cur].files || 0) - filesRemoved);
      cur = NODES[cur].parent;
    }
    n.size = 0;
    n.files = 0;
    return freed;
  },
  async syncView(id, depth = 5) {
    return {
      changed: false,
      removed: 0,
      freed: 0,
      view: { node: buildView(id, depth), trail: trailOf(id) },
      totalBytes: NODES[0].size,
      scannedFiles: NODES.filter((n) => !n.isDir && n.size > 0).length,
      diskTotal: 1023 * 1024 ** 3,
      diskFree: 1023 * 1024 ** 3 - NODES[0].size,
    };
  },

  /* ── Assistant : contexte réel, réponse simulée ─────────────────────────── */

  async aiContext(id) {
    const n = NODES[id];
    const human = (b) => {
      const u = ["o", "Ko", "Mo", "Go", "To"];
      let v = b,
        i = 0;
      while (v >= 1024 && i < u.length - 1) {
        v /= 1024;
        i++;
      }
      return `${i ? v.toFixed(1).replace(".", ",") : v} ${u[i]}`;
    };
    const kids = [...n.children]
      .sort((a, b) => NODES[b].size - NODES[a].size)
      .slice(0, 15)
      .map((k) => ({
        name: NODES[k].name,
        size: NODES[k].size,
        sizeHuman: human(NODES[k].size),
        isDir: NODES[k].isDir,
        ruleLabel: NODES[k].rule.label,
      }));
    const byExt = new Map();
    const stack = [id];
    while (stack.length) {
      const cur = stack.pop();
      const node = NODES[cur];
      if (node.isDir) stack.push(...node.children);
      else {
        const e = node.name.includes(".") ? node.name.split(".").pop().toLowerCase() : "(sans extension)";
        byExt.set(e, (byExt.get(e) || 0) + node.size);
      }
    }
    const trail = trailOf(id).map((c) => c.name);
    trail.pop();
    return {
      path: pathOf(id),
      name: n.name,
      kind: n.isDir ? "dossier" : "fichier",
      size: n.size,
      sizeHuman: human(n.size),
      files: n.files,
      modified: new Date(n.modified).toISOString().slice(0, 16).replace("T", " "),
      category: n.rule.category,
      rule: n.rule.key,
      ruleLabel: n.rule.label,
      ruleDetail: n.rule.detail,
      percentOfScan: (n.size * 100) / Math.max(NODES[0].size, 1),
      parents: trail,
      children: kids,
      extensions: [...byExt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8),
      partial: false,
    };
  },

  async aiAsk() {
    await sleep(700);
    throw new Error(
      "Mode démo : l'assistant a besoin du backend Rust. Lancez « npm run dev » pour interroger un vrai modèle."
    );
  },

  async aiModels() {
    throw new Error("Mode démo : liste de modèles indisponible sans le backend Rust.");
  },

  onProgress(cb) {
    progressCb = cb;
    return () => {
      progressCb = null;
    };
  },

  onSnapshot(cb) {
    snapshotCb = cb;
    return () => {
      snapshotCb = null;
    };
  },

  /* ── Sécurité : constats fictifs, même contrat que security.rs ──────────── */

  async isElevated() {
    return false;
  },

  async relaunchElevated() {
    throw new Error("Indisponible en mode démo (hors Tauri).");
  },

  async securityStatus() {
    return DEMO_DEFENDER;
  },

  async securityCancel() {
    secCancelled = true;
  },

  async securityScan(req) {
    secCancelled = false;
    const started = Date.now();
    const findings = [];
    const phases = ["defender", "system", "acl", "files"];
    for (let i = 0; i < phases.length && !secCancelled; i++) {
      for (let t = 0; t < 4 && !secCancelled; t++) {
        await sleep(160);
        secEmit.progress?.({
          phase: phases[i],
          phaseLabel: DEMO_PHASES[phases[i]],
          step: i + 1,
          steps: phases.length,
          scanned: (i * 4 + t) * 1450,
          hashed: i * 12,
          findings: findings.length,
          current: DEMO_PATHS[(i * 4 + t) % DEMO_PATHS.length],
        });
      }
      for (const f of DEMO_FINDINGS.filter((f) => f.phase === phases[i])) {
        if (secCancelled) break;
        const finding = { ...f, id: `f${findings.length + 1}`, onDisk: false };
        delete finding.phase;
        findings.push(finding);
        secEmit.finding?.(finding);
        await sleep(90);
      }
    }
    const counts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
    for (const f of findings) counts[f.severity]++;
    const report = {
      mode: req?.mode === "path" ? "path" : "full",
      targets: [req?.path || "Zones à risque du système"],
      durationMs: Date.now() - started,
      scannedFiles: 23_140,
      hashedFiles: 48,
      findings,
      cancelled: secCancelled,
      elevated: false,
      defender: DEMO_DEFENDER,
      notes: [
        "Mode démo : constats fictifs produits par mock.js. Lancez « npm run dev » pour une vraie analyse.",
      ],
      counts,
    };
    secEmit.done?.(report);
    return report;
  },

  onSecurity(handlers) {
    Object.assign(secEmit, handlers);
    return () => {
      secEmit.progress = secEmit.finding = secEmit.done = null;
    };
  },
};

/* ── Données de démonstration du module de sécurité ─────────────────────────── */

let secCancelled = false;
const secEmit = { progress: null, finding: null, done: null };

const DEMO_PHASES = {
  defender: "Lecture de l'état de Windows Defender",
  system: "Contrôle de la configuration système",
  acl: "Recherche d'anomalies de permissions",
  files: "Analyse heuristique des fichiers",
};

const DEMO_PATHS = [
  "C:\\Users\\33665\\AppData\\Local\\Temp",
  "C:\\Users\\33665\\Downloads",
  "C:\\ProgramData\\Microsoft",
  "C:\\Windows\\Temp",
];

const DEMO_DEFENDER = {
  available: true,
  realtimeEnabled: true,
  antivirusEnabled: true,
  tamperProtection: false,
  signatureVersion: "1.421.1183.0",
  signatureAgeDays: 9,
  engineVersion: "1.1.24090.11",
  lastQuickScan: "2026-08-27 03:14",
  lastFullScan: null,
  threats: [],
  firewallOff: ["Public"],
  error: null,
};

const DEMO_FINDINGS = [
  {
    phase: "defender",
    severity: "medium",
    check: "defender_sig_old",
    checkLabel: "Signatures",
    title: "Signatures antivirus vieilles de 9 jours",
    path: "",
    detail:
      "Des définitions périmées ne reconnaissent pas les menaces récentes. Au-delà d'une semaine, un blocage de la mise à jour est probable.",
    evidence: "1.421.1183.0",
    advice: "Lancez la mise à jour depuis Sécurité Windows, ou « MpCmdRun.exe -SignatureUpdate ».",
    sha256: null,
  },
  {
    phase: "defender",
    severity: "high",
    check: "firewall_off",
    checkLabel: "Pare-feu",
    title: "Le profil de pare-feu « Public » est désactivé",
    path: "",
    detail:
      "Un profil de pare-feu éteint expose tous les services en écoute de la machine au réseau correspondant.",
    evidence: null,
    advice: "Réactivez-le dans Sécurité Windows > Pare-feu et protection du réseau.",
    sha256: null,
  },
  {
    phase: "system",
    severity: "high",
    check: "persistence_run",
    checkLabel: "Démarrage automatique",
    title: "« UpdateHelper » démarre depuis un dossier temporaire",
    path: "C:\\Users\\33665\\AppData\\Local\\Temp\\uphlp.exe",
    detail:
      "Un programme légitime ne s'installe pas dans un dossier temporaire : ces dossiers sont vidés, et n'importe quel processus peut y écrire.",
    evidence: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\\UpdateHelper = C:\\Users\\33665\\AppData\\Local\\Temp\\uphlp.exe",
    advice: "Vérifiez l'éditeur du programme, puis désactivez l'entrée depuis le Gestionnaire des tâches.",
    sha256: null,
  },
  {
    phase: "acl",
    severity: "high",
    check: "path_writable",
    checkLabel: "Permissions du PATH",
    title: "« C:\\Outils » est dans le PATH et inscriptible sans privilège",
    path: "C:\\Outils",
    detail:
      "Un dossier du PATH où un utilisateur standard peut écrire permet de déposer un faux cmd.exe qui sera chargé à la place du vrai.",
    evidence: "C:\\Outils BUILTIN\\Utilisateurs:(OI)(CI)(M)",
    advice: 'icacls "C:\\Outils" /remove:g "*S-1-5-32-545"',
    sha256: null,
  },
  {
    phase: "files",
    severity: "critical",
    check: "bidi_trick",
    checkLabel: "Nom de fichier truqué",
    title: "Nom masqué par un caractère de réécriture (U+202E)",
    path: "C:\\Users\\33665\\Downloads\\facture\u202Egpj.exe",
    detail:
      "Le nom contient un caractère Unicode qui inverse le sens de lecture. L'explorateur affiche une extension inoffensive alors que le fichier est exécutable.",
    evidence: "facture\u202Egpj.exe",
    advice: "Ne l'ouvrez pas. Mettez-le en quarantaine via Sécurité Windows.",
    sha256: null,
  },
  {
    phase: "files",
    severity: "high",
    check: "masquerade_pe",
    checkLabel: "Exécutable déguisé",
    title: "« rapport.pdf » est un exécutable Windows déguisé en .pdf",
    path: "C:\\Users\\33665\\Downloads\\rapport.pdf",
    detail:
      "Le contenu commence par la signature « MZ » d'un binaire Windows alors que l'extension annonce une donnée inerte.",
    evidence: "En-tête du fichier : 4D 5A (« MZ »)",
    advice: "Faites-le analyser (clic droit > Analyser avec Microsoft Defender).",
    sha256: "9f2c1b7a4e5d6c8b0a3f1e2d4c5b6a7980f1e2d3c4b5a69788f0e1d2c3b4a5968",
  },
  {
    phase: "files",
    severity: "medium",
    check: "exec_in_zone",
    checkLabel: "Exécutable en zone sensible",
    title: "Exécutable dans un dossier temporaire",
    path: "C:\\Windows\\Temp\\setup_9182.exe",
    detail:
      "Ces emplacements sont inscriptibles sans privilège : c'est là qu'un code hostile s'installe en premier.",
    evidence: null,
    advice: "Les dossiers temporaires peuvent être vidés sans risque.",
    sha256: null,
  },
  {
    phase: "system",
    severity: "info",
    check: "hosts_entries",
    checkLabel: "Fichier hosts",
    title: "2 redirection(s) active(s) dans le fichier hosts",
    path: "C:\\Windows\\System32\\drivers\\etc\\hosts",
    detail:
      "C'est souvent volontaire (bloqueur de publicité, développement local), mais cela mérite un coup d'œil.",
    evidence: "127.0.0.1 analytics.example.com",
    advice: "Relisez le fichier : chaque ligne doit correspondre à quelque chose que vous avez mis là.",
    sha256: null,
  },
];
