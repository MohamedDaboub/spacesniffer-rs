//! Scan parallèle du disque (jwalk + rayon) et construction de l'arbre.
//!
//! Le walk est fait en parallèle ; la consommation des entrées est séquentielle
//! mais triviale (un `push` dans une arena). jwalk garantit un ordre DFS où le
//! parent apparaît toujours avant ses enfants, ce qui permet :
//!   - de résoudre l'index du parent en O(1) via une `HashMap`,
//!   - de cumuler les tailles en une seule passe inversée sur l'arena.

use std::collections::{HashMap, VecDeque};
use std::hash::{BuildHasherDefault, Hasher};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Instant, UNIX_EPOCH};

use jwalk::{Parallelism, WalkDirGeneric};

/// Hasher rapide (style FxHash) pour éviter le coût SipHash sur des millions de `PathBuf`.
#[derive(Default)]
struct FxHasher(u64);

impl Hasher for FxHasher {
    #[inline]
    fn finish(&self) -> u64 {
        self.0
    }
    #[inline]
    fn write(&mut self, bytes: &[u8]) {
        const K: u64 = 0x517c_c1b7_2722_0a95;
        let mut h = self.0;
        let mut chunks = bytes.chunks_exact(8);
        for c in &mut chunks {
            let v = u64::from_ne_bytes(c.try_into().unwrap());
            h = (h.rotate_left(5) ^ v).wrapping_mul(K);
        }
        for &b in chunks.remainder() {
            h = (h.rotate_left(5) ^ b as u64).wrapping_mul(K);
        }
        self.0 = h;
    }
}

type FastMap<K, V> = HashMap<K, V, BuildHasherDefault<FxHasher>>;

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
    /// Le regroupement produit par cette vue peut-il encore être détaillé ?
    /// Faux pour une vue déjà « tout montrer » : le reliquat y est irréductible,
    /// et l'annoncer cliquable enverrait l'utilisateur sur un clic sans effet.
    pub expandable: bool,
}

impl Default for ViewOpts {
    fn default() -> Self {
        Self {
            max_depth: 5,
            max_children: 80,
            min_children: 12,
            min_ratio: 0.0008,
            max_nodes: 12_000,
            expandable: true,
        }
    }
}

impl ViewOpts {
    /// Vue « tout montrer » d'un dossier, demandée quand l'utilisateur clique
    /// sur le regroupement « … N éléments plus petits ». On ne descend qu'un
    /// niveau : le budget sert alors la largeur, pas la profondeur.
    pub fn expanded() -> Self {
        Self {
            max_depth: 1,
            max_children: 4_000,
            min_children: 4_000,
            min_ratio: 0.0,
            max_nodes: 6_000,
            expandable: false,
        }
    }
}

/// Réglages du scan choisis par l'utilisateur dans les préférences.
#[derive(Clone, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ScanOpts {
    /// Dessiner la carte **pendant** l'exploration, comme le SpaceSniffer
    /// d'origine, au lieu de n'afficher le résultat qu'à la fin.
    pub live: bool,
    /// Intervalle minimum entre deux instantanés envoyés au frontend.
    pub snapshot_ms: u64,
    /// Nombre de threads Rayon (0 = automatique selon le CPU).
    pub threads: usize,
    /// Ignorer les fichiers/dossiers cachés.
    pub skip_hidden: bool,
    /// Ignorer la passe finale de détection des dossiers bloqués (plus rapide).
    pub skip_denied_probe: bool,
    /// Noms de dossiers/fichiers à exclure du scan (comparaison insensible à la casse).
    pub excludes: Vec<String>,
}

impl Default for ScanOpts {
    fn default() -> Self {
        Self {
            live: false,
            snapshot_ms: 700,
            threads: 0,
            skip_hidden: false,
            skip_denied_probe: false,
            excludes: Vec::new(),
        }
    }
}

/// Vue envoyée pendant un scan progressif.
///
/// Volontairement plus légère que la vue finale : elle est reconstruite une fois
/// par seconde environ, et la webview doit la redessiner entre deux instantanés.
pub fn live_opts() -> ViewOpts {
    ViewOpts {
        max_depth: 4,
        max_children: 60,
        min_children: 10,
        min_ratio: 0.0015,
        max_nodes: 3_500,
        expandable: false,
    }
}

/// Lance le scan.
///
/// `on_progress` est appelé périodiquement (jamais à chaque fichier).
/// `on_snapshot` ne l'est qu'en mode progressif : il reçoit l'arbre **en cours de
/// construction**, dont les tailles sont déjà cumulées (voir plus bas).
pub fn scan<F, S>(
    root: &Path,
    cancel: Arc<AtomicBool>,
    opts: ScanOpts,
    mut on_progress: F,
    mut on_snapshot: S,
) -> Result<Tree, String>
where
    F: FnMut(u64, u64, u64, &Path),
    S: FnMut(&Tree),
{
    let meta = std::fs::metadata(root)
        .map_err(|e| format!("Impossible d'ouvrir « {} » : {}", root.display(), e))?;
    if !meta.is_dir() {
        return Err(format!("« {} » n'est pas un dossier.", root.display()));
    }

    let started = Instant::now();
    let cancel_walk = cancel.clone();
    let excludes: Arc<Vec<String>> = Arc::new(
        opts.excludes
            .iter()
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty())
            .collect(),
    );
    let excludes_walk = excludes.clone();

    let walker = Walk::new(root)
        .skip_hidden(opts.skip_hidden)
        .follow_links(false)
        .parallelism(Parallelism::RayonNewPool(opts.threads))
        .process_read_dir(move |_depth, _dir, _state, children| {
            if cancel_walk.load(Ordering::Relaxed) {
                children.clear();
                return;
            }
            // Les points de reparse (jonctions, liens symboliques) sont ignorés :
            // ils feraient compter deux fois les mêmes octets, voire boucler.
            children.retain(|c| match c {
                Ok(e) => {
                    if e.file_type().is_symlink() {
                        return false;
                    }
                    if !excludes_walk.is_empty() {
                        let name = e.file_name().to_string_lossy().to_ascii_lowercase();
                        if excludes_walk.iter().any(|ex| ex == &name) {
                            return false;
                        }
                    }
                    true
                }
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

    // L'arbre est construit *dans* sa structure finale plutôt que dans un `Vec`
    // séparé : le mode progressif a besoin de pouvoir en tirer une vue à
    // n'importe quel instant, ce que `build_view` ne sait faire que sur un `Tree`.
    let mut tree = Tree {
        nodes: Vec::with_capacity(64 * 1024),
        root_path: root.to_path_buf(),
        scanned_files: 0,
        scanned_dirs: 0,
        errors: 0,
        denied_dirs: 0,
        duration_ms: 0,
    };
    let mut dir_index: FastMap<PathBuf, u32> =
        FastMap::with_capacity_and_hasher(16 * 1024, Default::default());
    let mut scanned_files = 0u64;
    let mut scanned_dirs = 0u64;
    let mut errors = 0u64;
    let mut raw_bytes = 0u64;
    let mut last_tick = Instant::now();
    let mut last_snap = Instant::now();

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
            tree.nodes.push(Node {
                name,
                parent: None,
                children: Vec::new(),
                size: 0,
                files: 0,
                is_dir: true,
                rule,
                modified: None,
                denied: false,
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
        let parent_rule = tree.nodes[parent_id as usize].rule;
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

        let id = tree.nodes.len() as u32;
        tree.nodes.push(Node {
            name,
            parent: Some(parent_id),
            children: Vec::new(),
            size: if is_dir { 0 } else { size },
            files: 0,
            is_dir,
            rule,
            modified: if mtime > 0 { Some(mtime) } else { None },
            denied: false,
        });
        tree.nodes[parent_id as usize].children.push(id);

        if is_dir {
            dir_index.insert(entry.path(), id);
            scanned_dirs += 1;
        } else {
            scanned_files += 1;
            raw_bytes += size;
            // Mode progressif : les tailles doivent être justes **maintenant**,
            // pas à la fin. On remonte donc la chaîne des parents à chaque
            // fichier (une dizaine d'incréments) au lieu de faire la passe
            // inversée finale, qui elle est plus rapide mais arrive trop tard.
            if opts.live {
                let mut cur = Some(parent_id);
                while let Some(p) = cur {
                    let n = &mut tree.nodes[p as usize];
                    n.size += size;
                    n.files += 1;
                    cur = n.parent;
                }
            }
        }

        if opts.snapshot_ms == 0 || (scanned_files + scanned_dirs) & 1023 == 0 {
            if last_tick.elapsed().as_millis() >= 120 {
                last_tick = Instant::now();
                on_progress(scanned_files, scanned_dirs, raw_bytes, &entry.path());
            }
            if opts.live && last_snap.elapsed().as_millis() >= opts.snapshot_ms as u128 {
                last_snap = Instant::now();
                tree.scanned_files = scanned_files;
                tree.scanned_dirs = scanned_dirs;
                on_snapshot(&tree);
            }
        }
    }

    // Le walk peut s'arrêter sans rien produire : annulation avant la première
    // entrée, ou racine illisible. Sans ce garde-fou on renverrait un arbre vide
    // dont `root()` paniquerait au premier accès.
    if cancel.load(Ordering::Relaxed) {
        return Err("cancelled".into());
    }
    if tree.nodes.is_empty() {
        return Err(format!("Rien de lisible dans « {} ».", root.display()));
    }

    // Cumul des tailles : un enfant a toujours un index supérieur à son parent.
    // En mode progressif il a déjà été fait au fil de l'eau — le refaire ici
    // doublerait toutes les tailles.
    if !opts.live {
        for i in (1..tree.nodes.len()).rev() {
            let (size, files, parent) = {
                let n = &tree.nodes[i];
                (n.size, if n.is_dir { n.files } else { 1 }, n.parent)
            };
            if let Some(p) = parent {
                let pn = &mut tree.nodes[p as usize];
                pn.size += size;
                pn.files += files;
            }
        }
    }

    tree.scanned_files = scanned_files;
    tree.scanned_dirs = scanned_dirs;
    tree.errors = errors;
    tree.denied_dirs = if opts.skip_denied_probe {
        0
    } else {
        mark_denied(&mut tree, &cancel)
    };
    tree.duration_ms = started.elapsed().as_millis() as u64;
    Ok(tree)
}

/// Nombre maximum de sondes `read_dir` de la passe de vérification. Sur un `C:\`
/// on trouve quelques dizaines de milliers de dossiers vides ; au-delà on
/// s'arrête, la liste est de toute façon déjà parlante.
const MAX_PROBES: usize = 60_000;

/// Distingue les dossiers **réellement vides** de ceux que Windows a refusé de
/// lire, et pose `R_ACCESS_DENIED` sur les seconds.
///
/// jwalk avale silencieusement les `PermissionDenied` : le dossier apparaît dans
/// l'arbre, mais sans enfant et avec une taille nulle. Il finissait donc dans le
/// pseudo-nœud « … éléments plus petits », c'est-à-dire dans un carré gris ni
/// cliquable ni explicable. On ne peut pas trancher pendant le walk (on ne sait
/// pas encore si le dossier aura des enfants), d'où cette passe finale : une
/// seule `read_dir` par dossier vide, ce qui est négligeable devant le scan.
fn mark_denied(tree: &mut Tree, cancel: &AtomicBool) -> u64 {
    let candidates: Vec<(u32, PathBuf)> = tree
        .nodes
        .iter()
        .enumerate()
        .filter(|(_, n)| n.is_dir && n.children.is_empty())
        .take(MAX_PROBES)
        .map(|(i, _)| (i as u32, tree.path_of(i as u32)))
        .collect();

    if candidates.is_empty() {
        return 0;
    }

    let workers = std::thread::available_parallelism()
        .map(|n| n.get().clamp(2, 16))
        .unwrap_or(4);
    let chunk_size = candidates.len().div_ceil(workers);
    let denied_ids: Vec<u32> = std::thread::scope(|scope| {
        let mut handles = Vec::with_capacity(workers);
        for chunk in candidates.chunks(chunk_size) {
            handles.push(scope.spawn(move || {
                let mut local = Vec::new();
                for (id, path) in chunk {
                    if cancel.load(Ordering::Relaxed) {
                        break;
                    }
                    let refused = matches!(
                        std::fs::read_dir(path),
                        Err(ref e) if e.kind() == std::io::ErrorKind::PermissionDenied
                    );
                    if refused {
                        local.push(*id);
                    }
                }
                local
            }));
        }
        handles
            .into_iter()
            .flat_map(|h| h.join().unwrap_or_default())
            .collect()
    });

    for &id in &denied_ids {
        let n = &mut tree.nodes[id as usize];
        n.denied = true;
        n.rule = &crate::rules::R_ACCESS_DENIED;
    }
    denied_ids.len() as u64
}

/// Construit la vue JSON élaguée d'un sous-arbre.
///
/// Le budget de nœuds est réparti **par niveaux** (parcours en largeur). En
/// profondeur d'abord, le premier gros dossier consommait la totalité du budget
/// dans ses propres sous-dossiers : sur un scan de `C:\`, `Windows` était détaillé
/// jusqu'au dernier fichier pendant que ses 36 frères — 80 Go — retombaient dans
/// un unique carré gris. En largeur, chaque niveau est servi avant le suivant :
/// ce qui manque en premier est le détail fin, jamais un voisin de premier plan.
pub fn build_view(tree: &Tree, id: u32, opts: ViewOpts) -> NodeView {
    // Les vues sont construites à plat dans une arène puis rassemblées : on ne
    // peut pas tenir un `&mut` sur un nœud en cours de construction pendant
    // qu'on empile ses frères. `parent_of` porte la hiérarchie en attendant.
    let mut views: Vec<NodeView> = vec![node_view(tree, id)];
    let mut parent_of: Vec<usize> = vec![usize::MAX]; // la racine n'en a pas
    let mut queue: VecDeque<(u32, usize, u32)> = VecDeque::new();
    let mut budget = opts.max_nodes;
    queue.push_back((id, 0, opts.max_depth));

    while let Some((cur, slot, depth_left)) = queue.pop_front() {
        let node = &tree.nodes[cur as usize];
        if node.children.is_empty() {
            continue;
        }
        // Plus de profondeur ou plus de budget : le dossier reste **plein** et
        // zoomable (`has_more`) plutôt qu'amputé. Sa surface reste donc exacte,
        // au lieu de rétrécir en faussant les proportions de ses voisins.
        if depth_left == 0 || budget == 0 {
            views[slot].has_more = true;
            continue;
        }

        let mut kids = node.children.clone();
        kids.sort_unstable_by(|a, b| {
            tree.nodes[*b as usize]
                .size
                .cmp(&tree.nodes[*a as usize].size)
        });

        let depth = opts.max_depth - depth_left;
        let max_children = opts.max_children;
        let threshold = (node.size as f64 * opts.min_ratio) as u64;
        // Le plancher fond avec la profondeur : garder 12 enfants à tous les
        // niveaux revient à en promettre 12⁵, soit un quart de million de nœuds.
        let floor = (opts.min_children >> depth.min(5)).max(2);

        let mut rest_size = 0u64;
        let mut rest_files = 0u64;
        let mut rest_count = 0u64;

        for (i, &kid) in kids.iter().enumerate() {
            let k = &tree.nodes[kid as usize];
            // Un dossier illisible pèse 0 octet : il serait donc toujours regroupé,
            // alors que c'est précisément l'information à montrer. On le garde.
            let too_small = i >= floor && !k.denied && (i >= max_children || k.size < threshold);
            // `budget <= 1` et non `== 0` : une place est toujours réservée au
            // regroupement, sinon la somme des enfants ne couvrirait plus la
            // surface du dossier.
            if too_small || budget <= 1 {
                rest_size += k.size;
                rest_files += if k.is_dir { k.files } else { 1 };
                rest_count += 1;
            } else {
                budget -= 1;
                let child = views.len();
                views.push(node_view(tree, kid));
                parent_of.push(slot);
                queue.push_back((kid, child, depth_left - 1));
            }
        }

        if rest_count > 0 {
            views[slot].has_more = true;
            if rest_size > 0 {
                budget -= 1; // garanti disponible par la réserve ci-dessus
                views.push(NodeView {
                    id: -1,
                    name: format!("… {} éléments plus petits", rest_count),
                    path: views[slot].path.clone(),
                    size: rest_size,
                    is_dir: false,
                    files: rest_files,
                    category: "neutral",
                    rule: "aggregate",
                    rule_label: "Regroupement",
                    aggregated: true,
                    has_more: false,
                    denied: false,
                    // Ce que le regroupement n'avait pas jusqu'ici : de quoi être
                    // ouvert. Le frontend rappelle `expand_node(parentId)`.
                    parent_id: opts.expandable.then_some(cur as i64),
                    hidden_count: Some(rest_count),
                    children: Vec::new(),
                });
                parent_of.push(slot);
            }
        }
    }

    // Rassemblage sans récursion : un enfant a toujours un indice supérieur à
    // son parent, donc en dépilant l'arène par la fin chaque nœud est complet
    // avant d'être rattaché. Le dépilage inverse l'ordre des enfants, d'où le
    // `reverse()` qui restitue le tri par taille décroissante.
    while views.len() > 1 {
        let mut child = views.pop().expect("l'arène contient au moins 2 nœuds");
        child.children.reverse();
        let slot = views.len();
        views[parent_of[slot]].children.push(child);
    }
    let mut root = views.pop().expect("l'arène contient toujours la racine");
    root.children.reverse();
    root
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
        denied: n.denied,
        parent_id: None,
        hidden_count: None,
        children: Vec::new(),
    }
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
        denied: n.denied,
    }
}

/// Dossiers refusés par Windows dans le sous-arbre `id`, les plus proches de la
/// racine d'abord — c'est la liste que le panneau « Inaccessibles » affiche pour
/// que ces dossiers redeviennent atteignables au clic.
pub fn locked_items(tree: &Tree, id: u32, limit: usize) -> Vec<ItemHit> {
    let mut out = Vec::new();
    let mut queue = std::collections::VecDeque::from([id]);
    while let Some(cur) = queue.pop_front() {
        let n = &tree.nodes[cur as usize];
        if n.denied && cur != id {
            out.push(hit(tree, cur));
            if out.len() >= limit {
                break;
            }
        }
        queue.extend(n.children.iter().copied());
    }
    out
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
    found.sort_unstable_by_key(|&(size, _)| std::cmp::Reverse(size));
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
    found.sort_unstable_by_key(|&(size, _)| std::cmp::Reverse(size));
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

#[cfg(test)]
mod tests {
    use super::*;

    /// Scan de test, en mode classique.
    fn scan_simple(root: &Path) -> Result<Tree, String> {
        scan(
            root,
            Arc::new(AtomicBool::new(false)),
            ScanOpts::default(),
            |_, _, _, _| {},
            |_| {},
        )
    }

    /// Scan réel du crate lui-même : vérifie le walk, l'arena et le cumul des tailles.
    #[test]
    fn scan_du_crate() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        let tree = scan_simple(&root).expect("le scan doit réussir");

        assert!(tree.scanned_files >= 5, "attendu ≥ 5 fichiers Rust");
        assert!(tree.root().size > 0);
        assert!(tree.root().is_dir);

        // La taille de la racine doit être exactement la somme des feuilles.
        let leaves: u64 = tree
            .nodes
            .iter()
            .filter(|n| !n.is_dir)
            .map(|n| n.size)
            .sum();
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
        let tree = scan_simple(&root).unwrap();
        let view = build_view(&tree, 0, ViewOpts::default());
        assert_eq!(view.size, tree.root().size);
        let sum: u64 = view.children.iter().map(|c| c.size).sum();
        assert_eq!(
            sum, view.size,
            "les enfants (agrégat compris) couvrent le parent"
        );
    }

    #[test]
    fn scan_annulable() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).to_path_buf();
        let cancel = Arc::new(AtomicBool::new(true));
        assert!(scan(&root, cancel, ScanOpts::default(), |_, _, _, _| {}, |_| {}).is_err());
    }

    /// Le mode progressif remplace la passe de cumul finale par une remontée au
    /// fil de l'eau. Les deux doivent donner exactement le même arbre : sans ce
    /// garde-fou, une double comptabilisation passerait inaperçue (les tailles
    /// seraient simplement « trop grandes », ce que rien à l'écran ne trahit).
    #[test]
    fn le_mode_progressif_totalise_comme_le_mode_classique() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        let classique = scan_simple(&root).unwrap();

        let mut instantanes = 0usize;
        let live = scan(
            &root,
            Arc::new(AtomicBool::new(false)),
            ScanOpts {
                live: true,
                snapshot_ms: 0, // un instantané à chaque entrée
                ..ScanOpts::default()
            },
            |_, _, _, _| {},
            |t| {
                instantanes += 1;
                // Un instantané doit toujours être exploitable tel quel.
                let _ = build_view(t, 0, live_opts());
            },
        )
        .unwrap();

        assert!(
            instantanes > 0,
            "le mode progressif doit émettre des instantanés"
        );
        assert_eq!(live.root().size, classique.root().size);
        assert_eq!(live.root().files, classique.root().files);
        assert_eq!(live.nodes.len(), classique.nodes.len());

        // Le walk est parallèle : l'ordre des frères n'est pas reproductible
        // d'un scan à l'autre, on compare donc des relevés triés.
        let releve = |t: &Tree| {
            let mut v: Vec<(String, u64, u64)> = t
                .nodes
                .iter()
                .map(|n| (n.name.clone(), n.size, n.files))
                .collect();
            v.sort();
            v
        };
        assert_eq!(releve(&live), releve(&classique));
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
            denied: false,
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
                        size: if leaf {
                            1_000_000 - (i as u64) * 1000
                        } else {
                            0
                        },
                        files: 0,
                        is_dir: !leaf,
                        rule: &crate::rules::R_DEFAULT_DIR,
                        modified: None,
                        denied: false,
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
            denied_dirs: 0,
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
    }

    /// Anti-régression du « carré gris inaccessible » : tout regroupement doit
    /// porter le dossier à rouvrir, sinon le frontend n'a rien à cliquer.
    /// Anti-régression du « carré gris inaccessible » : tout regroupement doit
    /// porter le dossier à rouvrir, sinon le frontend n'a rien à cliquer.
    #[test]
    fn le_regroupement_sait_quel_dossier_rouvrir() {
        // 200 enfants > `max_children` (80) : le regroupement vient de la largeur,
        // pas d'une pénurie de budget.
        let tree = arbre_dense(2, 200);
        let view = build_view(&tree, 0, ViewOpts::default());
        let agg = view
            .children
            .iter()
            .find(|c| c.aggregated)
            .expect("un arbre à 200 branches doit produire un regroupement");
        assert_eq!(
            agg.parent_id,
            Some(0),
            "le regroupement doit viser son parent"
        );
        assert!(agg.hidden_count.unwrap_or(0) > 0);

        // Et « tout montrer » doit effectivement rendre les enfants masqués.
        let full = build_view(&tree, 0, ViewOpts::expanded());
        assert_eq!(full.children.len(), 200);
        assert!(full.children.iter().all(|c| !c.aggregated));
    }

    /// Le bug visible à l'écran : sur un scan de `C:\`, le budget partait en
    /// entier dans `Windows` (parcours en profondeur) et les 36 autres dossiers
    /// de la racine — 80 Go — se retrouvaient écrasés dans un seul carré gris.
    #[test]
    fn un_sous_arbre_gourmand_ne_mange_pas_le_budget_de_ses_freres() {
        // 8 branches, assez profondes pour épuiser largement le budget.
        let tree = arbre_dense(6, 8);
        let view = build_view(&tree, 0, ViewOpts::default());

        assert_eq!(
            view.children.len(),
            8,
            "les 8 dossiers de premier niveau doivent tous être dessinés"
        );
        assert!(
            view.children.iter().all(|c| !c.aggregated),
            "aucun voisin de premier niveau ne doit finir dans un regroupement"
        );
        // Les surfaces restent exactes : un dossier privé de budget est rendu
        // plein (`hasMore`), pas rétréci.
        let somme: u64 = view.children.iter().map(|c| c.size).sum();
        assert_eq!(somme, view.size);
    }

    /// Une vue « tout montrer » ne doit pas annoncer un reliquat cliquable :
    /// le clic renverrait exactement la même vue, et l'utilisateur tournerait
    /// en rond sur un carré gris.
    #[test]
    fn le_reliquat_d_une_vue_deployee_n_est_pas_cliquable() {
        let tree = arbre_dense(2, 200);
        // Plafonds rabaissés pour provoquer un reliquat sans construire un arbre
        // de plusieurs millions de nœuds ; seul `expandable` est testé ici.
        let opts = ViewOpts {
            max_children: 10,
            min_children: 4,
            ..ViewOpts::expanded()
        };
        let full = build_view(&tree, 0, opts);
        let agg = full
            .children
            .iter()
            .find(|c| c.aggregated)
            .expect("200 enfants pour un plafond de 10 doivent laisser un reliquat");
        assert_eq!(agg.parent_id, None);
    }
}
