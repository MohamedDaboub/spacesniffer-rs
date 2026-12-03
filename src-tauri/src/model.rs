//! Structures de données partagées entre le scanner, le moteur de règles et l'IPC.

use crate::rules::Rule;
use serde::Serialize;
use std::path::{Path, PathBuf};

/// Catégorie « safe to delete » calculée par le moteur de règles (`rules.rs`).
/// Le frontend mappe directement ces valeurs sur les couleurs de la treemap.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Category {
    /// 🔵 Fichier standard, aucune information particulière.
    Neutral,
    /// 🟢 Temporaire / cache : suppression sans risque.
    Safe,
    /// 🟠 Programme installé : suppression via le désinstalleur.
    Caution,
    /// 🔴 Système critique : ne pas toucher.
    Danger,
}

impl Category {
    pub fn as_str(self) -> &'static str {
        match self {
            Category::Neutral => "neutral",
            Category::Safe => "safe",
            Category::Caution => "caution",
            Category::Danger => "danger",
        }
    }
}

/// Nœud de l'arbre stocké côté Rust (arena : les enfants sont des index dans `Tree::nodes`).
/// On ne stocke jamais le chemin complet — il est reconstruit à la demande en
/// remontant les parents, ce qui divise par ~5 la mémoire sur un scan de C:\.
#[derive(Debug)]
pub struct Node {
    pub name: String,
    pub parent: Option<u32>,
    pub children: Vec<u32>,
    /// Taille cumulée du sous-arbre en octets.
    pub size: u64,
    /// Nombre de fichiers dans le sous-arbre (0 pour un fichier lui-même).
    pub files: u64,
    pub is_dir: bool,
    /// Règle de classement. Une référence statique (8 octets) plutôt qu'une
    /// copie : les ~60 règles sont partagées par tous les nœuds qu'elles visent,
    /// et chaque nœud porte donc son explication sans coût mémoire.
    pub rule: &'static Rule,
    pub modified: Option<i64>,
    /// `true` si `read_dir` a été refusé sur ce dossier : sa taille vaut 0 mais
    /// ne veut rien dire. Sans ce drapeau ces dossiers se noyaient dans le
    /// pseudo-nœud d'agrégation — d'où les « carrés gris » impossibles à ouvrir.
    pub denied: bool,
}

impl Node {
    pub fn category(&self) -> Category {
        self.rule.category
    }
}

/// Arbre complet d'un scan. Conservé en mémoire pour permettre le zoom paresseux :
/// le frontend ne reçoit qu'une vue élaguée, et redemande un sous-arbre au clic.
#[derive(Debug)]
pub struct Tree {
    pub nodes: Vec<Node>,
    pub root_path: PathBuf,
    pub scanned_files: u64,
    pub scanned_dirs: u64,
    pub errors: u64,
    pub duration_ms: u64,
    /// Dossiers marqués `denied` par `scanner::mark_denied`.
    pub denied_dirs: u64,
}

impl Tree {
    pub fn root(&self) -> &Node {
        &self.nodes[0]
    }

    /// Reconstruit le chemin absolu d'un nœud en remontant jusqu'à la racine.
    pub fn path_of(&self, id: u32) -> PathBuf {
        let mut parts: Vec<&str> = Vec::new();
        let mut cur = Some(id);
        while let Some(i) = cur {
            let node = &self.nodes[i as usize];
            if node.parent.is_none() {
                break;
            }
            parts.push(&node.name);
            cur = node.parent;
        }
        let mut path = self.root_path.clone();
        for part in parts.iter().rev() {
            path.push(part);
        }
        path
    }

    /// Retire un nœud de l'arbre et décrémente la taille de tous ses ancêtres.
    /// Utilisé après une mise à la corbeille ou une suppression externe détectée.
    pub fn detach(&mut self, id: u32) -> u64 {
        if id == 0 || id as usize >= self.nodes.len() {
            return 0;
        }
        let freed = self.nodes[id as usize].size;
        let files = if self.nodes[id as usize].is_dir {
            self.nodes[id as usize].files
        } else {
            1
        };
        let parent = self.nodes[id as usize].parent;
        if let Some(p) = parent {
            self.nodes[p as usize].children.retain(|&c| c != id);
        }
        let mut cur = parent;
        while let Some(i) = cur {
            let n = &mut self.nodes[i as usize];
            n.size = n.size.saturating_sub(freed);
            n.files = n.files.saturating_sub(files);
            cur = n.parent;
        }
        self.scanned_files = self.scanned_files.saturating_sub(files);
        self.nodes[id as usize].size = 0;
        self.nodes[id as usize].files = 0;
        freed
    }

    /// Met à jour la taille d'un fichier modifié sur disque et propage l'écart.
    pub fn resize_file(&mut self, id: u32, new_size: u64) -> bool {
        if id == 0 || id as usize >= self.nodes.len() || self.nodes[id as usize].is_dir {
            return false;
        }
        let old_size = self.nodes[id as usize].size;
        if old_size == new_size {
            return false;
        }
        self.nodes[id as usize].size = new_size;
        let mut cur = self.nodes[id as usize].parent;
        while let Some(i) = cur {
            let n = &mut self.nodes[i as usize];
            if new_size > old_size {
                n.size = n.size.saturating_add(new_size - old_size);
            } else {
                n.size = n.size.saturating_sub(old_size - new_size);
            }
            cur = n.parent;
        }
        true
    }
}

/// Nœud tel qu'envoyé au frontend (JSON). Élagué en profondeur et en largeur.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeView {
    pub id: i64,
    pub name: String,
    pub path: String,
    pub size: u64,
    pub is_dir: bool,
    pub files: u64,
    pub category: &'static str,
    /// Clé stable de la règle appliquée (`browser_cache`, `win_system32`…).
    pub rule: &'static str,
    /// Libellé lisible de cette règle, affiché dans l'infobulle.
    pub rule_label: &'static str,
    /// `true` pour le pseudo-nœud qui regroupe les éléments trop petits pour être dessinés.
    #[serde(skip_serializing_if = "is_false")]
    pub aggregated: bool,
    /// `true` si le nœud a des enfants qui n'ont pas été envoyés (à charger au zoom).
    #[serde(skip_serializing_if = "is_false")]
    pub has_more: bool,
    /// Dossier illisible (permissions). Le frontend le hachure et propose la
    /// relance en administrateur au lieu d'afficher un rectangle mort.
    #[serde(skip_serializing_if = "is_false")]
    pub denied: bool,
    /// Sur un pseudo-nœud d'agrégation : identifiant du dossier dont les enfants
    /// ont été regroupés. C'est lui qui rend le regroupement **cliquable** —
    /// le frontend rappelle `expand_node(parentId)` pour obtenir le détail.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<i64>,
    /// Nombre d'éléments réellement masqués derrière le regroupement.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hidden_count: Option<u64>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub children: Vec<NodeView>,
}

fn is_false(b: &bool) -> bool {
    !*b
}

/// Un maillon du fil d'Ariane.
#[derive(Clone, Debug, Serialize)]
pub struct Crumb {
    pub id: i64,
    pub name: String,
}

/// Réponse d'un `get_node` : le sous-arbre + le chemin de navigation.
#[derive(Clone, Debug, Serialize)]
pub struct NodeResponse {
    pub node: NodeView,
    pub trail: Vec<Crumb>,
}

/// Résultat d'une synchronisation légère (`sync_view`) avec le disque.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncResponse {
    pub changed: bool,
    pub removed: u64,
    pub freed: u64,
    pub view: NodeResponse,
    pub total_bytes: u64,
    pub scanned_files: u64,
    pub disk_total: Option<u64>,
    pub disk_free: Option<u64>,
}

/// Résumé renvoyé à la fin d'un scan.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanSummary {
    pub root: NodeResponse,
    pub scanned_files: u64,
    pub scanned_dirs: u64,
    pub errors: u64,
    pub duration_ms: u64,
    pub total_bytes: u64,
    pub disk_total: Option<u64>,
    pub disk_free: Option<u64>,
    /// Dossiers dont le contenu n'a pas pu être lu (permissions Windows).
    pub denied_dirs: u64,
    /// Le processus tourne-t-il avec les droits administrateur ? Détermine si
    /// proposer la relance élevée a un sens.
    pub elevated: bool,
}

/// Progression émise pendant le scan (événement `scan://progress`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanProgress {
    pub files: u64,
    pub dirs: u64,
    pub bytes: u64,
    pub current: String,
}

/// Volume détecté sur la machine.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveInfo {
    pub path: String,
    pub label: String,
    pub total: u64,
    pub free: u64,
    pub removable: bool,
}

/// Élément renvoyé par la recherche et par « plus gros fichiers ».
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemHit {
    pub id: i64,
    pub name: String,
    pub path: String,
    pub size: u64,
    pub is_dir: bool,
    pub category: &'static str,
    pub rule: &'static str,
    pub rule_label: &'static str,
    #[serde(skip_serializing_if = "is_false")]
    pub denied: bool,
}

pub fn display_name(path: &Path) -> String {
    path.file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string_lossy().into_owned())
}
