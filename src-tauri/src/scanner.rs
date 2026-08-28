//! Scan parallèle du disque (jwalk + rayon) et construction de l'arbre.
//!
//! Le walk est fait en parallèle ; la consommation des entrées est séquentielle
//! mais triviale (un `push` dans une arena). jwalk garantit un ordre DFS où le
//! parent apparaît toujours avant ses enfants, ce qui permet :
//!   - de résoudre l'index du parent en O(1) via une `HashMap`,
//!   - de cumuler les tailles en une seule passe inversée sur l'arena.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Instant, UNIX_EPOCH};

use jwalk::{Parallelism, WalkDirGeneric};

use crate::model::{Crumb, ItemHit, Node, NodeView, Tree};
use crate::rules;

/// `client_state` porté par chaque entrée : (taille en octets, date de modif epoch).
type EntryState = (u64, i64);
type Walk = WalkDirGeneric<((), EntryState)>;

/// Paramètres d'élagage de la vue envoyée au frontend.
#[derive(Clone, Copy, Debug)]
pub struct ViewOpts {
    /// Profondeur de récursion (1 = uniquement les enfants directs).
    pub max_depth: u32,
    /// Nombre max d'enfants détaillés par dossier.
    pub max_children: usize,
    /// Plancher d'enfants gardés au premier niveau, même minuscules. Il **fond
    /// de moitié à chaque niveau** : un plancher constant se multiplie
    /// (12⁵ ≈ 250 000 nœuds) et noie la webview sous le JSON.
    pub min_children: usize,
    /// Un enfant plus petit que `parent.size * min_ratio` est regroupé.
    pub min_ratio: f64,
    /// Plafond dur du nombre de nœuds envoyés, tous niveaux confondus.
    /// La treemap n'en dessine jamais plus de quelques milliers.
    pub max_nodes: usize,
}

impl Default for ViewOpts {
    fn default() -> Self {
        Self {
            max_depth: 5,
            max_children: 80,
            min_children: 12,
            min_ratio: 0.0008,
            max_nodes: 12_000,
        }
    }
}

/// Lance le scan. `on_progress` est appelé périodiquement (jamais à chaque fichier).
pub fn scan<F>(root: &Path, cancel: Arc<AtomicBool>, mut on_progress: F) -> Result<Tree, String>
where
    F: FnMut(u64, u64, u64, &Path),
{
    let meta = std::fs::metadata(root)
        .map_err(|e| format!("Impossible d'ouvrir « {} » : {}", root.display(), e))?;
    if !meta.is_dir() {
        return Err(format!("« {} » n'est pas un dossier.", root.display()));
    }

    let started = Instant::now();
    let cancel_walk = cancel.clone();

    let walker = Walk::new(root)
        .skip_hidden(false)
        .follow_links(false)
        .parallelism(Parallelism::RayonNewPool(0))
        .process_read_dir(move |_depth, _dir, _state, children| {
            if cancel_walk.load(Ordering::Relaxed) {
                children.clear();
                return;
            }
            // Les points de reparse (jonctions, liens symboliques) sont ignorés :
            // ils feraient compter deux fois les mêmes octets, voire boucler.
            children.retain(|c| match c {
                Ok(e) => !e.file_type().is_symlink(),
                Err(_) => true,
            });
            // La lecture des métadonnées se fait ici : ce closure tourne sur le
            // pool rayon, donc les stat() sont parallélisés.
            for child in children.iter_mut().flatten() {
                if child.file_type().is_dir() {
                    continue;
                }
                if let Ok(m) = child.metadata() {
                    let mtime = m
                        .modified()
                        .ok()
                        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                        .map(|d| d.as_secs() as i64)
                        .unwrap_or(0);
                    child.client_state = (m.len(), mtime);
                }
            }
        });

    let mut nodes: Vec<Node> = Vec::with_capacity(64 * 1024);
    let mut dir_index: HashMap<PathBuf, u32> = HashMap::with_capacity(16 * 1024);
    let mut scanned_files = 0u64;
    let mut scanned_dirs = 0u64;
    let mut errors = 0u64;
    let mut raw_bytes = 0u64;
    let mut last_tick = Instant::now();

    for entry in walker {
        if cancel.load(Ordering::Relaxed) {
            return Err("cancelled".into());
        }
        let entry = match entry {
            Ok(e) => e,
            Err(_) => {
                errors += 1;
                continue;
            }
        };

        if entry.depth == 0 {
            let norm = rules::normalize(&entry.path().to_string_lossy());
            let name = crate::model::display_name(&entry.path());
            let rule = rules::root_rule(&norm, &name.to_ascii_lowercase());
            nodes.push(Node {
                name,
                parent: None,
                children: Vec::new(),
                size: 0,
                files: 0,
                is_dir: true,
                rule,
                modified: None,
            });
            dir_index.insert(entry.path(), 0);
            scanned_dirs += 1;
            continue;
        }

        let parent_id = match dir_index.get(entry.parent_path()) {
            Some(&id) => id,
            // Le parent a été filtré (lien symbolique, accès refusé) : on ignore.
            None => continue,
        };
        let parent_rule = nodes[parent_id as usize].rule;
        let name = entry.file_name().to_string_lossy().into_owned();
        let name_lower = name.to_ascii_lowercase();
        let is_dir = entry.file_type().is_dir();

        let (size, mtime) = entry.client_state;
        // Le chemin complet minuscule n'est calculé que pour les dossiers : ils
        // sont ~6 fois moins nombreux que les fichiers, dont le nom suffit.
        let rule = if is_dir {
            let norm = rules::normalize(&entry.path().to_string_lossy());
            rules::classify_dir(&norm, &name_lower, parent_rule)
        } else {
            rules::classify_file(&name_lower, parent_rule)
        };

        let id = nodes.len() as u32;
        nodes.push(Node {
            name,
            parent: Some(parent_id),
            children: Vec::new(),
            size: if is_dir { 0 } else { size },
            files: 0,
            is_dir,
            rule,
            modified: if mtime > 0 { Some(mtime) } else { None },
        });
        nodes[parent_id as usize].children.push(id);

        if is_dir {
            dir_index.insert(entry.path(), id);
            scanned_dirs += 1;
        } else {
            scanned_files += 1;
            raw_bytes += size;
        }

        if last_tick.elapsed().as_millis() >= 120 {
            last_tick = Instant::now();
            on_progress(scanned_files, scanned_dirs, raw_bytes, &entry.path());
        }
    }

    // Le walk peut s'arrêter sans rien produire : annulation avant la première
    // entrée, ou racine illisible. Sans ce garde-fou on renverrait un arbre vide
    // dont `root()` paniquerait au premier accès.
    if cancel.load(Ordering::Relaxed) {
        return Err("cancelled".into());
    }
    if nodes.is_empty() {
        return Err(format!("Rien de lisible dans « {} ».", root.display()));
    }

    // Cumul des tailles : un enfant a toujours un index supérieur à son parent.
    for i in (1..nodes.len()).rev() {
        let (size, files, parent) = {
            let n = &nodes[i];
            (n.size, if n.is_dir { n.files } else { 1 }, n.parent)
        };
        if let Some(p) = parent {
            let pn = &mut nodes[p as usize];
            pn.size += size;
            pn.files += files;
        }
    }

    Ok(Tree {
        nodes,
        root_path: root.to_path_buf(),
        scanned_files,
        scanned_dirs,
        errors,
        duration_ms: started.elapsed().as_millis() as u64,
    })
}

/// Construit la vue JSON élaguée d'un sous-arbre.
pub fn build_view(tree: &Tree, id: u32, opts: ViewOpts) -> NodeView {
    let mut budget = opts.max_nodes;
    build_recursive(tree, id, opts.max_depth, opts, &mut budget)
}

fn node_view(tree: &Tree, id: u32) -> NodeView {
    let n = &tree.nodes[id as usize];
    NodeView {
        id: id as i64,
        name: n.name.clone(),
        path: tree.path_of(id).to_string_lossy().into_owned(),
        size: n.size,
        is_dir: n.is_dir,
        files: n.files,
        category: n.category().as_str(),
        rule: n.rule.key,
        rule_label: n.rule.label,
        aggregated: false,
        has_more: false,
        children: Vec::new(),
    }
}

fn build_recursive(
    tree: &Tree,
    id: u32,
    depth_left: u32,
    opts: ViewOpts,
    budget: &mut usize,
) -> NodeView {
    let mut view = node_view(tree, id);
    let node = &tree.nodes[id as usize];
    if node.children.is_empty() {
        return view;
    }
    if depth_left == 0 {
        view.has_more = true;
        return view;
    }

    let mut kids = node.children.clone();
    kids.sort_unstable_by(|a, b| {
        tree.nodes[*b as usize]
            .size
            .cmp(&tree.nodes[*a as usize].size)
    });

    let threshold = (node.size as f64 * opts.min_ratio) as u64;
    // Le plancher fond avec la profondeur : garder 12 enfants à tous les
    // niveaux revient à en promettre 12⁵, soit un quart de million de nœuds.
    let depth = (opts.max_depth - depth_left) as u32;
    let floor = (opts.min_children >> depth.min(5)).max(2);

    let mut rest_size = 0u64;
    let mut rest_files = 0u64;
    let mut rest_count = 0u64;

    for (i, &kid) in kids.iter().enumerate() {
        let k = &tree.nodes[kid as usize];
        let too_small = i >= floor && (i >= opts.max_children || k.size < threshold);
        if too_small || *budget == 0 {
            rest_size += k.size;
            rest_files += if k.is_dir { k.files } else { 1 };
            rest_count += 1;
        } else {
            *budget -= 1;
            view.children
                .push(build_recursive(tree, kid, depth_left - 1, opts, budget));
        }
    }

    if rest_count > 0 {
        view.has_more = true;
        if rest_size > 0 {
            view.children.push(NodeView {
                id: -1,
                name: format!("… {} éléments plus petits", rest_count),
                path: view.path.clone(),
                size: rest_size,
                is_dir: false,
                files: rest_files,
                category: "neutral",
                rule: "aggregate",
                rule_label: "Regroupement",
                aggregated: true,
                has_more: false,
                children: Vec::new(),
            });
        }
    }
    view
}

/// Fil d'Ariane de la racine jusqu'à `id`.
pub fn trail_of(tree: &Tree, id: u32) -> Vec<Crumb> {
    let mut out = Vec::new();
    let mut cur = Some(id);
    while let Some(i) = cur {
        let n = &tree.nodes[i as usize];
        out.push(Crumb {
            id: i as i64,
            name: n.name.clone(),
        });
        cur = n.parent;
    }
    out.reverse();
    out
}

fn hit(tree: &Tree, id: u32) -> ItemHit {
    let n = &tree.nodes[id as usize];
    ItemHit {
        id: id as i64,
        name: n.name.clone(),
        path: tree.path_of(id).to_string_lossy().into_owned(),
        size: n.size,
        is_dir: n.is_dir,
        category: n.category().as_str(),
        rule: n.rule.key,
        rule_label: n.rule.label,
    }
}

/// Les `limit` plus gros fichiers du sous-arbre `id`.
pub fn largest_files(tree: &Tree, id: u32, limit: usize) -> Vec<ItemHit> {
    let mut found: Vec<(u64, u32)> = Vec::new();
    let mut stack = vec![id];
    while let Some(cur) = stack.pop() {
        let n = &tree.nodes[cur as usize];
        if n.is_dir {
            stack.extend_from_slice(&n.children);
        } else if n.size > 0 {
            found.push((n.size, cur));
        }
    }
    found.sort_unstable_by(|a, b| b.0.cmp(&a.0));
    found.truncate(limit);
    found.into_iter().map(|(_, i)| hit(tree, i)).collect()
}

/// Recherche par sous-chaîne dans les noms, triée par taille décroissante.
pub fn search(tree: &Tree, query: &str, limit: usize) -> Vec<ItemHit> {
    let q = query.trim().to_ascii_lowercase();
    if q.is_empty() {
        return Vec::new();
    }
    let mut found: Vec<(u64, u32)> = tree
        .nodes
        .iter()
        .enumerate()
        .filter(|(_, n)| n.name.to_ascii_lowercase().contains(&q))
        .map(|(i, n)| (n.size, i as u32))
        .collect();
    found.sort_unstable_by(|a, b| b.0.cmp(&a.0));
    found.truncate(limit);
    found.into_iter().map(|(_, i)| hit(tree, i)).collect()
}

/// Date de modification lisible (ISO court) pour le panneau de détails.
pub fn modified_of(tree: &Tree, id: u32) -> Option<String> {
    let ts = tree.nodes[id as usize].modified?;
    if ts <= 0 {
        return None;
    }
    Some(format_epoch(ts as u64))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Scan réel du crate lui-même : vérifie le walk, l'arena et le cumul des tailles.
    #[test]
    fn scan_du_crate() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        let tree = scan(&root, Arc::new(AtomicBool::new(false)), |_, _, _, _| {})
            .expect("le scan doit réussir");

        assert!(tree.scanned_files >= 5, "attendu ≥ 5 fichiers Rust");
        assert!(tree.root().size > 0);
        assert!(tree.root().is_dir);

        // La taille de la racine doit être exactement la somme des feuilles.
        let leaves: u64 = tree.nodes.iter().filter(|n| !n.is_dir).map(|n| n.size).sum();
        assert_eq!(tree.root().size, leaves);
        assert_eq!(tree.root().files, tree.scanned_files);

        // lib.rs doit être retrouvable et son chemin reconstruit correctement.
        let (id, _) = tree
            .nodes
            .iter()
            .enumerate()
            .find(|(_, n)| n.name == "lib.rs")
            .expect("lib.rs doit être dans l'arbre");
        assert_eq!(tree.path_of(id as u32), root.join("lib.rs"));
    }

    #[test]
    fn la_vue_est_elaguee_et_totalise_juste() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        let tree = scan(&root, Arc::new(AtomicBool::new(false)), |_, _, _, _| {}).unwrap();
        let view = build_view(&tree, 0, ViewOpts::default());
        assert_eq!(view.size, tree.root().size);
        let sum: u64 = view.children.iter().map(|c| c.size).sum();
        assert_eq!(sum, view.size, "les enfants (agrégat compris) couvrent le parent");
    }

    #[test]
    fn scan_annulable() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).to_path_buf();
        let cancel = Arc::new(AtomicBool::new(true));
        assert!(scan(&root, cancel, |_, _, _, _| {}).is_err());
    }

    #[test]
    fn epoch_formate() {
        assert_eq!(format_epoch(1_700_000_000), "2023-11-14 22:13");
    }

    /// Arbre synthétique large et profond : `branching` enfants par niveau.
    fn arbre_dense(depth: u32, branching: usize) -> Tree {
        let mut nodes = vec![Node {
            name: "root".into(),
            parent: None,
            children: Vec::new(),
            size: 0,
            files: 0,
            is_dir: true,
            rule: &crate::rules::R_DEFAULT_DIR,
            modified: None,
        }];
        let mut frontier = vec![0u32];
        for level in 0..depth {
            let mut next = Vec::new();
            for &parent in &frontier {
                for i in 0..branching {
                    let id = nodes.len() as u32;
                    let leaf = level == depth - 1;
                    nodes.push(Node {
                        name: format!("n{level}_{i}"),
                        parent: Some(parent),
                        children: Vec::new(),
                        // Tailles décroissantes mais toutes non nulles : le
                        // seuil relatif ne suffit donc pas à élaguer.
                        size: if leaf { 1_000_000 - (i as u64) * 1000 } else { 0 },
                        files: 0,
                        is_dir: !leaf,
                        rule: &crate::rules::R_DEFAULT_DIR,
                        modified: None,
                    });
                    nodes[parent as usize].children.push(id);
                    if !leaf {
                        next.push(id);
                    }
                }
            }
            frontier = next;
        }
        for i in (1..nodes.len()).rev() {
            let (size, files, parent) = {
                let n = &nodes[i];
                (n.size, if n.is_dir { n.files } else { 1 }, n.parent)
            };
            if let Some(p) = parent {
                nodes[p as usize].size += size;
                nodes[p as usize].files += files;
            }
        }
        Tree {
            nodes,
            root_path: PathBuf::from("X:\\"),
            scanned_files: 0,
            scanned_dirs: 0,
            errors: 0,
            duration_ms: 0,
        }
    }

    fn compter(view: &NodeView) -> usize {
        1 + view.children.iter().map(compter).sum::<usize>()
    }

    /// Garde-fou anti-régression : un plancher d'enfants constant se multipliait
    /// à chaque niveau (12⁵ ≈ 250 000 nœuds), la vue pesait des dizaines de Mo
    /// de JSON et la webview mourait en la recevant.
    #[test]
    fn la_vue_reste_sous_le_plafond_sur_un_arbre_dense() {
        let tree = arbre_dense(6, 8);
        assert!(tree.nodes.len() > 200_000, "l'arbre de test doit être gros");

        let opts = ViewOpts::default();
        let view = build_view(&tree, 0, opts);
        let total = compter(&view);
        assert!(
            total <= opts.max_nodes + 64,
            "vue de {total} nœuds, plafond {}",
            opts.max_nodes
        );
        // Le budget ne doit pas amputer le total : les enfants coupés sont
        // regroupés, pas oubliés.
        let somme: u64 = view.children.iter().map(|c| c.size).sum();
        assert_eq!(somme, view.size);
    }}

/// Formatage epoch → "AAAA-MM-JJ HH:MM" (UTC) sans dépendance chrono.
fn format_epoch(secs: u64) -> String {
    let days = (secs / 86_400) as i64;
    let rem = secs % 86_400;
    let (h, mi) = (rem / 3600, (rem % 3600) / 60);
    // Algorithme civil_from_days (Howard Hinnant).
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    format!("{:04}-{:02}-{:02} {:02}:{:02}", y, m, d, h, mi)
}
