//! SpaceSniffer RS — backend Tauri.
//!
//! L'arbre complet du scan reste côté Rust ; le frontend ne reçoit que des vues
//! élaguées (`get_node`) au fur et à mesure des zooms. Un scan de C:\ (≈1 M de
//! fichiers) représente ~150 Mo côté Rust mais seulement quelques centaines de
//! Ko de JSON par vue.

mod ai;
mod model;
mod rules;
mod scanner;
mod security;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use model::{Crumb, DriveInfo, ItemHit, NodeResponse, ScanProgress, ScanSummary, Tree};
use scanner::ViewOpts;

#[derive(Default)]
pub struct AppState {
    cancel: Arc<AtomicBool>,
    busy: Arc<AtomicBool>,
    tree: Arc<Mutex<Option<Tree>>>,
    /// Jeton d'annulation de l'analyse de sécurité. Séparé de celui du scan
    /// disque : les deux peuvent tourner en même temps, et un « Stop » sur l'une
    /// ne doit pas tuer l'autre.
    sec_cancel: Arc<AtomicBool>,
    sec_busy: Arc<AtomicBool>,
}

type Cmd<T> = Result<T, String>;

fn with_tree<T>(state: &AppState, f: impl FnOnce(&Tree) -> Cmd<T>) -> Cmd<T> {
    let guard = state.tree.lock().map_err(|_| "état corrompu".to_string())?;
    let tree = guard.as_ref().ok_or("Aucun scan en mémoire.")?;
    f(tree)
}

fn node_id(tree: &Tree, id: i64) -> Cmd<u32> {
    if id < 0 || id as usize >= tree.nodes.len() {
        return Err(format!("Identifiant de nœud invalide ({id}).",));
    }
    Ok(id as u32)
}

// ---------------------------------------------------------------- commandes

/// Volumes montés, avec espace total / libre pour la jauge de l'écran d'accueil.
#[tauri::command]
fn list_drives() -> Vec<DriveInfo> {
    let disks = sysinfo::Disks::new_with_refreshed_list();
    let mut out: Vec<DriveInfo> = disks
        .iter()
        .map(|d| {
            let path = d.mount_point().to_string_lossy().into_owned();
            let name = d.name().to_string_lossy().into_owned();
            DriveInfo {
                label: if name.trim().is_empty() {
                    path.clone()
                } else {
                    name
                },
                path,
                total: d.total_space(),
                free: d.available_space(),
                removable: d.is_removable(),
            }
        })
        .collect();
    out.sort_by(|a, b| a.path.cmp(&b.path));
    out.dedup_by(|a, b| a.path == b.path);
    out
}

/// Dossiers "raccourcis" proposés sur l'écran d'accueil.
#[tauri::command]
fn quick_targets() -> Vec<DriveInfo> {
    let mut out = Vec::new();
    let home = std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .ok();
    if let Some(home) = home {
        for (label, sub) in [
            ("Profil utilisateur", ""),
            ("Téléchargements", "Downloads"),
            ("Documents", "Documents"),
            ("AppData\\Local", "AppData\\Local"),
        ] {
            let p = if sub.is_empty() {
                PathBuf::from(&home)
            } else {
                Path::new(&home).join(sub)
            };
            if p.is_dir() {
                out.push(DriveInfo {
                    path: p.to_string_lossy().into_owned(),
                    label: label.to_string(),
                    total: 0,
                    free: 0,
                    removable: false,
                });
            }
        }
    }
    if let Ok(temp) = std::env::var("TEMP") {
        let p = PathBuf::from(temp);
        if p.is_dir() {
            out.push(DriveInfo {
                path: p.to_string_lossy().into_owned(),
                label: "Dossier temporaire".into(),
                total: 0,
                free: 0,
                removable: false,
            });
        }
    }
    out
}

/// Lance le scan d'un dossier. Émet `scan://progress` pendant l'exploration et,
/// si `live` est vrai, `scan://snapshot` — la carte se remplit alors sous les
/// yeux de l'utilisateur au lieu d'apparaître d'un bloc à la fin.
#[tauri::command]
async fn start_scan(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    live: Option<bool>,
    opts: Option<scanner::ScanOpts>,
) -> Cmd<ScanSummary> {
    if state.busy.swap(true, Ordering::SeqCst) {
        return Err("Un scan est déjà en cours.".into());
    }
    state.cancel.store(false, Ordering::SeqCst);

    let cancel = state.cancel.clone();
    let busy = state.busy.clone();
    let slot = state.tree.clone();
    let root = PathBuf::from(&path);
    let emitter = app.clone();
    let snapshotter = app.clone();
    let mut scan_opts = opts.unwrap_or_default();
    if let Some(l) = live {
        scan_opts.live = l;
    }

    let joined = tauri::async_runtime::spawn_blocking(move || {
        scanner::scan(
            &root,
            cancel,
            scan_opts,
            move |files, dirs, bytes, current| {
                let _ = emitter.emit(
                    "scan://progress",
                    ScanProgress {
                        files,
                        dirs,
                        bytes,
                        current: current.to_string_lossy().into_owned(),
                    },
                );
            },
            move |tree| {
                let _ = snapshotter.emit(
                    "scan://snapshot",
                    NodeResponse {
                        node: scanner::build_view(tree, 0, scanner::live_opts()),
                        trail: scanner::trail_of(tree, 0),
                    },
                );
            },
        )
    })
    .await;

    busy.store(false, Ordering::SeqCst);

    let tree = joined.map_err(|e| format!("Le scan a échoué : {e}"))??;

    let (disk_total, disk_free) = disk_usage_for(&tree.root_path);
    let summary = ScanSummary {
        root: NodeResponse {
            node: scanner::build_view(&tree, 0, ViewOpts::default()),
            trail: scanner::trail_of(&tree, 0),
        },
        scanned_files: tree.scanned_files,
        scanned_dirs: tree.scanned_dirs,
        errors: tree.errors,
        duration_ms: tree.duration_ms,
        total_bytes: tree.root().size,
        disk_total,
        disk_free,
        denied_dirs: tree.denied_dirs,
        elevated: security::is_elevated(),
    };

    *slot.lock().map_err(|_| "état corrompu".to_string())? = Some(tree);
    let _ = app.emit("scan://done", ());
    Ok(summary)
}

#[tauri::command]
fn cancel_scan(state: State<'_, AppState>) {
    state.cancel.store(true, Ordering::SeqCst);
}

/// Sous-arbre élagué à partir d'un nœud (utilisé par le zoom).
#[tauri::command]
fn get_node(state: State<'_, AppState>, id: i64, depth: Option<u32>) -> Cmd<NodeResponse> {
    with_tree(&state, |tree| {
        let id = node_id(tree, id)?;
        let mut opts = ViewOpts {
            max_depth: depth.unwrap_or(5).clamp(1, 8),
            ..ViewOpts::default()
        };
        if id > 0 {
            opts.max_children = 350;
            opts.min_ratio = 0.0004;
        }
        Ok(NodeResponse {
            node: scanner::build_view(tree, id, opts),
            trail: scanner::trail_of(tree, id),
        })
    })
}

/// Vue « tout montrer » d'un dossier — la réponse au clic sur le pseudo-nœud
/// « … N éléments plus petits », qui n'était jusqu'ici qu'un carré gris mort.
#[tauri::command]
fn expand_node(state: State<'_, AppState>, id: i64) -> Cmd<NodeResponse> {
    with_tree(&state, |tree| {
        let id = node_id(tree, id)?;
        if !tree.nodes[id as usize].is_dir {
            return Err("Cet élément n'a pas de contenu à détailler.".into());
        }
        Ok(NodeResponse {
            node: scanner::build_view(tree, id, ViewOpts::expanded()),
            trail: scanner::trail_of(tree, id),
        })
    })
}

/// Dossiers dont Windows a refusé la lecture dans le sous-arbre `id`.
#[tauri::command]
fn locked_items(state: State<'_, AppState>, id: i64, limit: Option<usize>) -> Cmd<Vec<ItemHit>> {
    with_tree(&state, |tree| {
        let id = node_id(tree, id)?;
        Ok(scanner::locked_items(
            tree,
            id,
            limit.unwrap_or(60).min(500),
        ))
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Details {
    item: ItemHit,
    files: u64,
    modified: Option<String>,
    /// Explication longue de la règle appliquée — c'est elle qui rend le verdict
    /// actionnable plutôt que décoratif.
    explanation: String,
    percent_of_root: f64,
    percent_of_parent: f64,
    trail: Vec<Crumb>,
}

/// Fiche détaillée d'un nœud pour le panneau latéral.
#[tauri::command]
fn node_details(state: State<'_, AppState>, id: i64) -> Cmd<Details> {
    with_tree(&state, |tree| {
        let id = node_id(tree, id)?;
        let n = &tree.nodes[id as usize];
        let root_size = tree.root().size.max(1);
        let parent_size = n
            .parent
            .map(|p| tree.nodes[p as usize].size)
            .unwrap_or(root_size)
            .max(1);
        Ok(Details {
            item: ItemHit {
                id: id as i64,
                name: n.name.clone(),
                path: tree.path_of(id).to_string_lossy().into_owned(),
                size: n.size,
                is_dir: n.is_dir,
                category: n.category().as_str(),
                rule: n.rule.key,
                rule_label: n.rule.label,
                denied: n.denied,
            },
            files: n.files,
            modified: scanner::modified_of(tree, id),
            explanation: n.rule.detail.to_string(),
            percent_of_root: n.size as f64 * 100.0 / root_size as f64,
            percent_of_parent: n.size as f64 * 100.0 / parent_size as f64,
            trail: scanner::trail_of(tree, id),
        })
    })
}

#[tauri::command]
fn largest_files(state: State<'_, AppState>, id: i64, limit: Option<usize>) -> Cmd<Vec<ItemHit>> {
    with_tree(&state, |tree| {
        let id = node_id(tree, id)?;
        Ok(scanner::largest_files(
            tree,
            id,
            limit.unwrap_or(15).min(200),
        ))
    })
}

#[tauri::command]
fn find(state: State<'_, AppState>, query: String, limit: Option<usize>) -> Cmd<Vec<ItemHit>> {
    with_tree(&state, |tree| {
        Ok(scanner::search(tree, &query, limit.unwrap_or(40).min(200)))
    })
}

// ─────────────────────────────── Assistant IA ───────────────────────────────

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AiChild {
    name: String,
    size: u64,
    size_human: String,
    is_dir: bool,
    rule_label: &'static str,
}

/// Tout ce que le modèle doit savoir pour juger un élément. Construit côté Rust
/// parce que le frontend n'a qu'une vue élaguée : lui seul connaît le contenu
/// réel du sous-arbre.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AiContext {
    path: String,
    name: String,
    kind: &'static str,
    size: u64,
    size_human: String,
    files: u64,
    modified: Option<String>,
    category: &'static str,
    rule: &'static str,
    rule_label: &'static str,
    rule_detail: &'static str,
    percent_of_scan: f64,
    /// Chemin de navigation, de la racine du scan jusqu'au parent.
    parents: Vec<String>,
    /// Les plus gros enfants directs — ce qui donne au modèle la nature du dossier.
    children: Vec<AiChild>,
    /// Répartition par extension dans le sous-arbre, la plus lourde d'abord.
    extensions: Vec<(String, u64)>,
    /// `true` si le relevé d'extensions a été tronqué (très gros sous-arbre).
    partial: bool,
}

fn human(bytes: u64) -> String {
    const UNITS: [&str; 6] = ["o", "Ko", "Mo", "Go", "To", "Po"];
    let mut v = bytes as f64;
    let mut i = 0;
    while v >= 1024.0 && i < UNITS.len() - 1 {
        v /= 1024.0;
        i += 1;
    }
    if i == 0 {
        format!("{bytes} o")
    } else {
        format!("{v:.1} {}", UNITS[i]).replace('.', ",")
    }
}

/// Contexte complet d'un nœud, prêt à être injecté dans une invite.
#[tauri::command]
fn ai_context(state: State<'_, AppState>, id: i64) -> Cmd<AiContext> {
    with_tree(&state, |tree| {
        let id = node_id(tree, id)?;
        let n = &tree.nodes[id as usize];
        let root_size = tree.root().size.max(1);

        let mut kids: Vec<u32> = n.children.clone();
        kids.sort_unstable_by_key(|&k| std::cmp::Reverse(tree.nodes[k as usize].size));
        let children = kids
            .iter()
            .take(15)
            .map(|&k| {
                let c = &tree.nodes[k as usize];
                AiChild {
                    name: c.name.clone(),
                    size: c.size,
                    size_human: human(c.size),
                    is_dir: c.is_dir,
                    rule_label: c.rule.label,
                }
            })
            .collect();

        // Relevé des extensions, plafonné : sur un node_modules on ne parcourt
        // pas 300 000 nœuds juste pour construire une invite.
        let mut by_ext: HashMap<String, u64> = HashMap::new();
        let mut stack = vec![id];
        let mut visited = 0usize;
        let mut partial = false;
        while let Some(cur) = stack.pop() {
            visited += 1;
            if visited > 40_000 {
                partial = true;
                break;
            }
            let node = &tree.nodes[cur as usize];
            if node.is_dir {
                stack.extend_from_slice(&node.children);
            } else {
                let ext = node
                    .name
                    .rsplit_once('.')
                    .map(|(_, e)| e.to_ascii_lowercase())
                    .filter(|e| !e.is_empty() && e.len() <= 12)
                    .unwrap_or_else(|| "(sans extension)".into());
                *by_ext.entry(ext).or_default() += node.size;
            }
        }
        let mut extensions: Vec<(String, u64)> = by_ext.into_iter().collect();
        extensions.sort_unstable_by_key(|(_, size)| std::cmp::Reverse(*size));
        extensions.truncate(8);

        let mut parents = scanner::trail_of(tree, id);
        parents.pop(); // le nœud lui-même

        Ok(AiContext {
            path: tree.path_of(id).to_string_lossy().into_owned(),
            name: n.name.clone(),
            kind: if n.is_dir { "dossier" } else { "fichier" },
            size: n.size,
            size_human: human(n.size),
            files: n.files,
            modified: scanner::modified_of(tree, id),
            category: n.category().as_str(),
            rule: n.rule.key,
            rule_label: n.rule.label,
            rule_detail: n.rule.detail,
            percent_of_scan: n.size as f64 * 100.0 / root_size as f64,
            parents: parents.into_iter().map(|c| c.name).collect(),
            children,
            extensions,
            partial,
        })
    })
}

/// Relaie une question au modèle choisi dans les réglages (voir `ai.rs`).
#[tauri::command]
async fn ai_ask(req: ai::AiRequest) -> Cmd<String> {
    ai::ask(req).await
}

/// Liste les modèles disponibles chez le fournisseur configuré.
#[tauri::command]
async fn ai_models(provider: String, base_url: String, api_key: String) -> Cmd<Vec<String>> {
    ai::list_models(provider, base_url, api_key).await
}

// ────────────────────────────── Module Cybersécurité ─────────────────────────

/// Lance l'analyse de sécurité. Émet `security://progress`, `security://finding`
/// et `security://done`. Interruptible à tout moment par `security_cancel`.
#[tauri::command]
async fn security_scan(
    app: AppHandle,
    state: State<'_, AppState>,
    req: security::SecRequest,
) -> Cmd<security::SecReport> {
    if state.sec_busy.swap(true, Ordering::SeqCst) {
        return Err("Une analyse de sécurité est déjà en cours.".into());
    }
    state.sec_cancel.store(false, Ordering::SeqCst);

    let cancel = state.sec_cancel.clone();
    let busy = state.sec_busy.clone();
    let joined =
        tauri::async_runtime::spawn_blocking(move || security::run(app, cancel, req)).await;

    // Le drapeau doit retomber même si le fil a paniqué, sinon plus aucune
    // analyse ne serait possible jusqu'au redémarrage de l'application.
    busy.store(false, Ordering::SeqCst);
    joined.map_err(|e| format!("L'analyse de sécurité a échoué : {e}"))
}

/// Demande l'arrêt de l'analyse en cours. Le jeton est relu dans le walk, entre
/// chaque contrôle et dans la boucle d'attente des processus fils, qui sont tués.
#[tauri::command]
fn security_cancel(state: State<'_, AppState>) {
    state.sec_cancel.store(true, Ordering::SeqCst);
}

/// État de Windows Defender seul — affiché à l'ouverture du panneau, avant
/// même de lancer une analyse.
#[tauri::command]
async fn security_status() -> Cmd<security::DefenderStatus> {
    let cancel = Arc::new(AtomicBool::new(false));
    tauri::async_runtime::spawn_blocking(move || security::defender_status(&cancel))
        .await
        .map_err(|e| format!("Lecture de l'état impossible : {e}"))
}

/// Le processus tourne-t-il en administrateur ?
#[tauri::command]
fn is_elevated() -> bool {
    security::is_elevated()
}

/// Redémarre l'application avec une demande d'élévation (invite UAC).
///
/// Seul moyen de mesurer les dossiers que Windows refuse à un utilisateur
/// standard. On passe par `Start-Process -Verb RunAs` : le verbe `runas` est ce
/// qui déclenche l'invite, et l'utilisateur garde le dernier mot dans la boîte
/// de dialogue système.
#[tauri::command]
fn relaunch_elevated(app: AppHandle) -> Cmd<()> {
    if security::is_elevated() {
        return Err("L'application tourne déjà en administrateur.".into());
    }
    let exe = std::env::current_exe().map_err(|e| format!("Exécutable introuvable : {e}"))?;
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        // Guillemets simples doublés : c'est l'échappement de PowerShell.
        let quoted = exe.to_string_lossy().replace('\'', "''");
        std::process::Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                &format!("Start-Process -FilePath '{quoted}' -Verb RunAs"),
            ])
            .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
            .spawn()
            .map_err(|e| format!("Relance impossible : {e}"))?;
        // On laisse à l'invite UAC le temps d'apparaître avant de disparaître.
        let handle = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(900));
            handle.exit(0);
        });
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, exe);
        Err("L'élévation n'est disponible que sous Windows.".into())
    }
}

/// Ouvre l'élément avec l'application par défaut.
#[tauri::command]
fn open_item(path: String) -> Cmd<()> {
    spawn_shell(&path, false)
}

/// Ouvre l'explorateur et sélectionne l'élément.
#[tauri::command]
fn reveal_item(path: String) -> Cmd<()> {
    spawn_shell(&path, true)
}

/// Envoie l'élément à la corbeille (réversible) et met l'arbre à jour sans rescan.
#[tauri::command]
fn trash_item(state: State<'_, AppState>, id: i64) -> Cmd<u64> {
    let mut guard = state.tree.lock().map_err(|_| "état corrompu".to_string())?;
    let tree = guard.as_mut().ok_or("Aucun scan en mémoire.")?;
    if id <= 0 || id as usize >= tree.nodes.len() {
        return Err("Cet élément ne peut pas être supprimé.".into());
    }
    let id = id as u32;
    let path = tree.path_of(id);
    trash::delete(&path).map_err(|e| format!("Mise à la corbeille impossible : {e}"))?;
    Ok(tree.detach(id))
}

/// Vérifie rapidement si des éléments de la vue courante ont été supprimés ou
/// modifiés à l'extérieur de l'application (ex. Explorateur Windows) et met
/// l'arbre à jour sans relancer un scan complet.
#[tauri::command]
fn sync_view(state: State<'_, AppState>, id: u32, depth: Option<u32>) -> Cmd<model::SyncResponse> {
    let mut guard = state.tree.lock().map_err(|_| "état corrompu".to_string())?;
    let tree = guard.as_mut().ok_or("Aucun scan en mémoire.")?;
    if (id as usize) >= tree.nodes.len() {
        return Err("Nœud introuvable.".into());
    }

    let mut changed = false;
    let mut removed = 0u64;
    let mut freed = 0u64;

    // Si le dossier affiché lui-même a été supprimé, remonter au premier ancêtre existant.
    let mut view_id = id;
    while view_id > 0 && !tree.path_of(view_id).exists() {
        let parent = tree.nodes[view_id as usize].parent.unwrap_or(0);
        freed += tree.detach(view_id);
        removed += 1;
        changed = true;
        view_id = parent;
    }

    // Parcours en largeur borné (max 500 vérifications) des enfants visibles.
    let max_depth = depth.unwrap_or(4).min(5);
    let mut queue = std::collections::VecDeque::from([(view_id, 0u32)]);
    let mut checks = 0usize;
    while let Some((cur, d)) = queue.pop_front() {
        if d >= max_depth || checks >= 500 {
            continue;
        }
        let children = tree.nodes[cur as usize].children.clone();
        for child_id in children {
            if checks >= 500 {
                break;
            }
            checks += 1;
            let path = tree.path_of(child_id);
            match std::fs::symlink_metadata(&path) {
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                    freed += tree.detach(child_id);
                    removed += 1;
                    changed = true;
                }
                Ok(meta) => {
                    if tree.nodes[child_id as usize].is_dir {
                        queue.push_back((child_id, d + 1));
                    } else if tree.resize_file(child_id, meta.len()) {
                        changed = true;
                    }
                }
                Err(_) => {}
            }
        }
    }

    let (disk_total, disk_free) = disk_usage_for(&tree.root_path);
    let opts = ViewOpts {
        max_depth: depth.unwrap_or(5).clamp(2, 8),
        ..ViewOpts::default()
    };
    Ok(model::SyncResponse {
        changed,
        removed,
        freed,
        view: NodeResponse {
            node: scanner::build_view(tree, view_id, opts),
            trail: scanner::trail_of(tree, view_id),
        },
        total_bytes: tree.root().size,
        scanned_files: tree.scanned_files,
        disk_total,
        disk_free,
    })
}

// ------------------------------------------------------------------ helpers

/// Ouvre la fenêtre proportionnellement à l'écran courant.
///
/// Une treemap a besoin de place : plutôt qu'une taille fixe qui serait
/// riquiqui sur un 27" et hors écran sur un portable, on prend une fraction du
/// moniteur, bornée pour rester utilisable. La taille de `tauri.conf.json` ne
/// sert plus que le temps de la création (la fenêtre est cachée jusqu'ici).
fn size_to_monitor(window: &tauri::WebviewWindow) {
    let Ok(Some(monitor)) = window.current_monitor() else {
        return;
    };
    let screen = monitor.size();
    let width = ((screen.width as f64 * 0.84) as u32).clamp(960, 2200);
    // 0.80 en hauteur : il faut laisser passer la barre des tâches.
    let height = ((screen.height as f64 * 0.80) as u32).clamp(620, 1400);
    let _ = window.set_size(tauri::PhysicalSize::new(width, height));
    let _ = window.center();
}

fn disk_usage_for(root: &Path) -> (Option<u64>, Option<u64>) {
    let disks = sysinfo::Disks::new_with_refreshed_list();
    let root_str = rules::normalize(&root.to_string_lossy());
    let mut best: Option<(usize, u64, u64)> = None;
    for d in disks.iter() {
        let mount = rules::normalize(&d.mount_point().to_string_lossy());
        if root_str.starts_with(&mount) {
            let len = mount.len();
            if best.map(|(l, _, _)| len > l).unwrap_or(true) {
                best = Some((len, d.total_space(), d.available_space()));
            }
        }
    }
    match best {
        Some((_, total, free)) => (Some(total), Some(free)),
        None => (None, None),
    }
}

/// Remet un chemin « humain » dans une forme que l'explorateur accepte.
///
/// Les chemins ne viennent plus seulement de l'arbre scanné : l'assistant en
/// cite aussi dans ses réponses, avec des variables d'environnement, des barres
/// obliques ou un séparateur final. On nettoie tout ça avant de tenter quoi que
/// ce soit.
fn tidy_path(raw: &str) -> String {
    let mut s = raw.trim().trim_matches('"').to_string();
    // Préfixe « verbatim » (\\?\C:\...) : utile à l'API Win32, refusé par le shell.
    if let Some(rest) = s.strip_prefix(r"\\?\") {
        s = rest.to_string();
    }
    if cfg!(target_os = "windows") {
        s = s.replace('/', "\\");
        s = expand_env(&s);
        // Séparateur final, sauf pour une racine de volume (« C:\ ») qui en a besoin.
        while s.len() > 3 && s.ends_with('\\') {
            s.pop();
        }
    }
    s
}

/// Développe les `%VARIABLES%` d'un chemin, en laissant intactes celles qui
/// n'existent pas — un `%FOO%` inventé par le modèle ne doit pas disparaître
/// silencieusement du chemin testé.
fn expand_env(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        match after.find('%') {
            Some(end) => {
                let name = &after[..end];
                match std::env::var(name) {
                    Ok(v) => out.push_str(&v),
                    Err(_) => {
                        out.push('%');
                        out.push_str(name);
                        out.push('%');
                    }
                }
                rest = &after[end + 1..];
            }
            None => {
                out.push('%');
                rest = after;
                break;
            }
        }
    }
    out.push_str(rest);
    out
}

/// Ouvre le chemin, ou à défaut son ancêtre existant le plus proche.
///
/// Un chemin cité par l'assistant peut avoir disparu, ou ne jamais avoir existé
/// tel quel (dossier propre à une autre machine). Plutôt que de renvoyer une
/// erreur sèche, on remonte jusqu'au dossier parent réellement présent : c'est
/// ce que l'utilisateur voulait voir dans la quasi-totalité des cas. La
/// sélection n'a alors plus lieu d'être — on se contente d'ouvrir le dossier.
fn spawn_shell(path: &str, select: bool) -> Cmd<()> {
    let tidy = tidy_path(path);
    let p = Path::new(&tidy);
    if p.exists() {
        return shell_open(p, select);
    }
    let mut cursor = p.parent();
    while let Some(dir) = cursor {
        if dir.as_os_str().is_empty() {
            break;
        }
        if dir.exists() {
            return shell_open(dir, false);
        }
        cursor = dir.parent();
    }
    Err("Le chemin n'existe plus.".into())
}

#[cfg(target_os = "windows")]
fn shell_open(p: &Path, select: bool) -> Cmd<()> {
    use std::os::windows::process::CommandExt;

    let target = p.display().to_string();
    // Une racine de volume n'a pas d'élément à sélectionner dans un parent.
    let select = select && p.parent().is_some();
    // Guillemets seulement si nécessaire : ils sont indispensables dès qu'il y a
    // une espace, mais nuisibles derrière une barre oblique finale (« C:\ »).
    let quoted = if target.contains(' ') {
        format!("\"{target}\"")
    } else {
        target
    };
    let mut cmd = std::process::Command::new("explorer.exe");
    // `raw_arg` et pas `arg` : explorer.exe analyse lui-même sa ligne de
    // commande. Si Rust met des guillemets autour de tout l'argument — ce qu'il
    // fait dès que le chemin contient une espace — la ligne devient
    // `"/select,C:\Program Files\x"`, le commutateur n'est plus reconnu, et
    // l'explorateur ouvre le dossier Documents à la place. On écrit donc la
    // ligne nous-mêmes, en ne citant que le chemin.
    if select {
        // `/select,` exige que le chemin soit collé au commutateur.
        cmd.raw_arg(format!("/select,{quoted}"));
    } else {
        cmd.raw_arg(quoted);
    }
    // explorer.exe renvoie un code non nul même quand tout s'est bien passé :
    // on ne teste que l'échec du lancement.
    cmd.spawn()
        .map_err(|e| format!("Ouverture impossible : {e}"))?;
    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn shell_open(p: &Path, select: bool) -> Cmd<()> {
    let target = if select {
        p.parent().unwrap_or(p).to_path_buf()
    } else {
        p.to_path_buf()
    };
    let program = if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    };
    std::process::Command::new(program)
        .arg(target)
        .spawn()
        .map_err(|e| format!("Ouverture impossible : {e}"))?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppState::default())
        .setup(|app| {
            if let Some(w) = app.get_webview_window("main") {
                size_to_monitor(&w);
                let _ = w.show();
                let _ = w.set_focus();
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_drives,
            quick_targets,
            start_scan,
            cancel_scan,
            get_node,
            expand_node,
            locked_items,
            node_details,
            largest_files,
            find,
            open_item,
            reveal_item,
            trash_item,
            sync_view,
            ai_context,
            ai_ask,
            ai_models,
            security_scan,
            security_cancel,
            security_status,
            is_elevated,
            relaunch_elevated,
        ])
        .run(tauri::generate_context!())
        .expect("erreur au démarrage de l'application Tauri");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn expand_env_leaves_unknown_variables_alone() {
        std::env::set_var("SS_TEST_HOME", r"C:\Users\test");
        assert_eq!(
            expand_env(r"%SS_TEST_HOME%\Temp"),
            r"C:\Users\test\Temp".to_string()
        );
        assert_eq!(expand_env(r"%SS_NOPE%\x"), r"%SS_NOPE%\x".to_string());
        assert_eq!(expand_env("100 % plein"), "100 % plein".to_string());
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn tidy_path_normalizes_windows_paths() {
        assert_eq!(tidy_path(r"  C:\Windows\Temp\  "), r"C:\Windows\Temp");
        assert_eq!(tidy_path(r#""C:/Windows/Temp""#), r"C:\Windows\Temp");
        assert_eq!(tidy_path(r"\\?\C:\Windows"), r"C:\Windows");
        // La racine d'un volume garde son séparateur : « C: » seul désigne
        // le répertoire courant du lecteur, pas sa racine.
        assert_eq!(tidy_path(r"C:\"), r"C:\");
    }
}
