//! Moteur de règles « safe to delete ».
//!
//! Chaque nœud ne reçoit pas seulement une couleur mais une **règle nommée** :
//! `&'static Rule` (8 octets par nœud) qui porte un libellé et une explication.
//! L'interface peut donc dire « Cache de navigateur — régénéré au prochain
//! lancement » au lieu d'un vague « fichier temporaire », et l'assistant IA
//! reçoit ce verdict local comme point de départ.
//!
//! La catégorie dépend de deux choses :
//!   1. le **contexte** — la règle héritée du dossier parent,
//!   2. l'**identité** — chemin pour un dossier, nom/extension pour un fichier.
//!
//! > **Règle d'or : ce qui vit dans un dossier jetable est jetable.**
//! > Un `.dll` dans `C:\Windows\Temp` est vert, pas rouge. Sans ça, la carte
//! > devient une mer de faux positifs alarmants et plus personne ne la lit.
//!
//! Ordre d'évaluation (le premier qui matche gagne) :
//!
//! | # | Dossiers                       | Fichiers                        |
//! |---|--------------------------------|---------------------------------|
//! | 1 | parent 🟢 → hérite              | parent 🟢 → hérite               |
//! | 2 | chemin/nom jetable → 🟢         | nom ou extension jetable → 🟢    |
//! | 3 | chemin système critique → 🔴    | parent 🔴 → hérite               |
//! | 4 | parent 🔴 → hérite              | extension système → 🔴           |
//! | 5 | chemin programme → 🟠           | extension exécutable/lourde → 🟠 |
//! | 6 | dossier utilisateur → 🔵 (noté) | parent 🟠 → hérite               |
//! | 7 | parent 🟠 → hérite              | extension connue → 🔵 (noté)     |
//! | 8 | 🔵                             | 🔵                              |

use crate::model::Category;
use Category::{Caution, Danger, Neutral, Safe};

/// Une règle de classement, partagée par référence entre tous les nœuds qu'elle vise.
#[derive(Debug)]
pub struct Rule {
    /// Identifiant stable, envoyé au frontend et à l'IA.
    pub key: &'static str,
    pub label: &'static str,
    pub detail: &'static str,
    pub category: Category,
}

macro_rules! rule {
    ($name:ident, $key:expr, $cat:expr, $label:expr, $detail:expr) => {
        pub static $name: Rule = Rule {
            key: $key,
            label: $label,
            detail: $detail,
            category: $cat,
        };
    };
}

// ─────────────────────────────── 🔴 Système critique ───────────────────────────────

rule!(R_WIN_ROOT, "win_root", Danger, "Dossier Windows",
    "Le cœur du système d'exploitation. Rien ne se supprime ici à la main : passez par le Nettoyage de disque ou l'Assistant Stockage.");
rule!(R_WIN_SYSTEM32, "win_system32", Danger, "System32 / SysWOW64",
    "Bibliothèques et exécutables du système. Supprimer un seul fichier ici peut empêcher Windows de démarrer.");
rule!(R_WIN_SXS, "win_sxs", Danger, "WinSxS — magasin de composants",
    "Contient toutes les versions des composants Windows, y compris celles qui permettent de désinstaller une mise à jour. Sa taille affichée est trompeuse : la plupart des fichiers sont des liens durs déjà comptés ailleurs. Se nettoie uniquement via « DISM /Cleanup-Image /StartComponentCleanup ».");
rule!(
    R_WIN_BOOT,
    "win_boot",
    Danger,
    "Fichiers de démarrage",
    "Chargeur d'amorçage et configuration UEFI/BIOS. Sans eux la machine ne démarre plus du tout."
);
rule!(R_WIN_DRIVERS, "win_drivers", Danger, "Pilotes matériels",
    "Pilotes de périphériques et leur magasin (DriverStore). La désinstallation passe par le Gestionnaire de périphériques, jamais par une suppression de fichier.");
rule!(R_WIN_REGISTRY, "win_registry", Danger, "Ruches du registre",
    "Base de registre de Windows ou du profil utilisateur. Un fichier corrompu ici et la session ne s'ouvre plus.");
rule!(R_WIN_SERVICING, "win_servicing", Danger, "Servicing / GAC",
    "Infrastructure de mise à jour et cache d'assemblys .NET. Géré exclusivement par Windows Update.");
rule!(
    R_WIN_FONTS,
    "win_fonts",
    Danger,
    "Polices système",
    "Polices installées. Retirer les polices système casse l'affichage de l'interface."
);
rule!(R_WIN_INSTALLER, "win_installer", Danger, "Windows\\Installer",
    "Souvent plusieurs gigaoctets, et pourtant intouchable : ces caches MSI sont nécessaires pour réparer, mettre à jour ou désinstaller les logiciels. Les supprimer casse définitivement les désinstalleurs.");
rule!(R_WIN_RECOVERY, "win_recovery", Danger, "Récupération / points de restauration",
    "Environnement de récupération et clichés instantanés. C'est votre filet de sécurité : videz-le depuis Protection du système, pas à la main.");
rule!(
    R_WIN_EFI,
    "win_efi",
    Danger,
    "Partition système EFI",
    "Partition d'amorçage UEFI. Toute modification manuelle rend le système non amorçable."
);
rule!(R_SWAPFILE, "swapfile", Danger, "Mémoire virtuelle / veille prolongée",
    "pagefile.sys, hiberfil.sys, swapfile.sys : gérés par Windows et verrouillés en permanence. Pour récupérer cet espace, réduisez le fichier d'échange ou désactivez la veille prolongée (« powercfg /h off »).");
rule!(
    R_EXT_SYSTEM,
    "ext_system",
    Danger,
    "Composant système",
    "Bibliothèque, pilote ou module exécutable dont dépend un logiciel ou Windows lui-même."
);
rule!(R_SECURITY, "security", Danger, "Sécurité / antivirus",
    "Définitions et moteur de protection. Les supprimer laisse la machine sans défense (et Windows les rétablira aussitôt).");

// Appliquée **après** le walk, aux dossiers dont Windows a refusé la lecture.
// Elle n'est jamais renvoyée par `classify_dir` : c'est `scanner::mark_denied`
// qui la pose, une fois qu'on sait que `read_dir` a échoué.
rule!(R_ACCESS_DENIED, "access_denied", Caution, "Accès refusé",
    "Windows a refusé la lecture de ce dossier : son contenu n'a pas pu être mesuré et la taille affichée (0 octet) est donc fausse. C'est le cas normal de « System Volume Information », « $Recycle.Bin » d'un autre utilisateur ou des profils voisins. Relancez l'analyse en administrateur pour le mesurer, ou ouvrez-le depuis l'explorateur.");

// ─────────────────────────────── 🟠 Programmes & données ───────────────────────────────

rule!(R_PROGRAM_FILES, "program_files", Caution, "Programme installé",
    "Appartient à un logiciel installé. Passez par « Applications et fonctionnalités » : une suppression manuelle laisse le programme à moitié installé et son désinstalleur cassé.");
rule!(R_PROGRAMDATA, "programdata", Caution, "Données de programme",
    "Données partagées entre utilisateurs (licences, bases, configurations). Supprimer peut réinitialiser ou désactiver le logiciel.");
rule!(R_WINDOWSAPPS, "windowsapps", Caution, "Applications du Microsoft Store",
    "Applications du Store, protégées par des permissions strictes. Désinstallez-les depuis Paramètres > Applications.");
rule!(R_APPDATA_ROAMING, "appdata_roaming", Caution, "Profil d'application",
    "Réglages, comptes et données locales de vos applications — pas un cache. Supprimer, c'est perdre la configuration (et parfois les données) du logiciel.");
rule!(R_PACKAGE_CACHE, "package_cache", Caution, "Cache d'installeurs",
    "Copies des installeurs conservées pour la réparation et la mise à jour. Supprimable en dernier recours, mais les réparations demanderont alors le média d'origine.");
rule!(R_GAME_LIBRARY, "game_library", Caution, "Bibliothèque de jeux",
    "Jeux installés — souvent le plus gros poste du disque. Désinstallez depuis le launcher (Steam, Epic…) pour garder les sauvegardes.");
rule!(R_VM_IMAGE, "vm_image", Caution, "Image de machine virtuelle / conteneur",
    "Disque virtuel (VM, WSL, Docker). Énorme et supprimable, mais c'est tout le contenu de la machine virtuelle qui part avec.");
rule!(R_MAIL_STORE, "mail_store", Caution, "Archive de messagerie",
    "Boîte aux lettres locale (Outlook .pst/.ost). Contient vos courriers : à archiver, pas à supprimer.");
rule!(R_EXT_EXECUTABLE, "ext_executable", Caution, "Exécutable ou installeur",
    "Programme ou paquet d'installation. Sans risque système, mais vous perdez le logiciel ou la possibilité de le réinstaller hors ligne.");
rule!(R_SYNC_CLOUD, "sync_cloud", Caution, "Dossier synchronisé",
    "Synchronisé avec un cloud (OneDrive, Dropbox, Google Drive) : une suppression locale se propage à tous vos appareils.");

// ─────────────────────────────── 🟢 Temporaires & caches ───────────────────────────────

rule!(R_TEMP_DIR, "temp_dir", Safe, "Dossier temporaire",
    "Fichiers de travail que les applications oublient de nettoyer. Se vide sans risque, machine au repos.");
rule!(R_BROWSER_CACHE, "browser_cache", Safe, "Cache de navigateur",
    "Pages et images mises en cache. La suppression ne touche ni aux mots de passe ni à l'historique : les sites seront simplement un peu plus lents au premier chargement.");
rule!(R_SHADER_CACHE, "shader_cache", Safe, "Cache de shaders / GPU",
    "Shaders précompilés par le pilote graphique ou le moteur de jeu. Régénérés automatiquement, au prix de quelques saccades la première fois.");
rule!(R_PKG_CACHE, "pkg_cache", Safe, "Cache de gestionnaire de paquets",
    "Archives téléchargées par npm, pip, cargo, NuGet, Gradle… Retéléchargées à la demande. Souvent plusieurs gigaoctets récupérables immédiatement.");
rule!(R_BUILD_OUTPUT, "build_output", Safe, "Artefacts de compilation",
    "Sortie de build régénérable par une simple recompilation (target, build, dist, obj…). Le plus gros gisement d'espace d'une machine de développement.");
rule!(R_NODE_MODULES, "node_modules", Safe, "Dépendances node_modules",
    "Reconstruit intégralement par « npm install ». Des milliers de petits fichiers pour une valeur nulle une fois le projet inactif.");
rule!(R_LOGS, "logs", Safe, "Journaux",
    "Traces d'exécution. Utiles pour diagnostiquer un incident récent, inutiles passé quelques jours.");
rule!(R_CRASH_DUMP, "crash_dump", Safe, "Rapport de plantage",
    "Vidage mémoire produit lors d'un crash — plusieurs centaines de Mo pièce. Ne sert qu'à un diagnostic sur le moment.");
rule!(R_WIN_UPDATE_CACHE, "win_update_cache", Safe, "Cache de Windows Update",
    "Paquets de mise à jour déjà installés, conservés pour la distribution sur le réseau local. Windows les recréera si besoin.");
rule!(R_PREFETCH, "prefetch", Safe, "Prefetch / SuperFetch",
    "Statistiques de démarrage des applications. Se vide sans danger : Windows le reconstruit en quelques lancements.");
rule!(R_RECYCLE_BIN, "recycle_bin", Safe, "Corbeille",
    "Fichiers déjà supprimés qui occupent encore le disque. Videz la corbeille pour récupérer l'espace pour de bon.");
rule!(R_WINDOWS_OLD, "windows_old", Safe, "Ancienne installation de Windows",
    "Copie de l'installation précédente conservée après une mise à niveau. Souvent 15 à 30 Go. À supprimer via le Nettoyage de disque (« Installations précédentes de Windows ») — mais vous perdez le retour arrière.");
rule!(
    R_THUMBNAILS,
    "thumbnails",
    Safe,
    "Miniatures et icônes",
    "Vignettes de l'explorateur. Reconstruites à la volée à la prochaine ouverture des dossiers."
);
rule!(
    R_SETUP_LOGS,
    "setup_logs",
    Safe,
    "Journaux d'installation Windows",
    "Traces des mises à niveau (Panther, inf, DISM). Sans usage une fois l'installation réussie."
);
rule!(
    R_ERROR_REPORT,
    "error_report",
    Safe,
    "Rapports d'erreur Windows",
    "File d'attente WER en attente d'envoi à Microsoft. Sans intérêt local."
);
rule!(
    R_DOWNLOAD_CACHE,
    "download_cache",
    Safe,
    "Téléchargement interrompu",
    "Fichier partiel laissé par un téléchargement abandonné. Inutilisable en l'état."
);
rule!(
    R_TEMP_FILE,
    "temp_file",
    Safe,
    "Fichier temporaire",
    "Fichier de travail (.tmp, .temp) laissé derrière par une application."
);
rule!(R_BACKUP_FILE, "backup_file", Safe, "Copie de sauvegarde automatique",
    "Doublon (.bak, .old) créé avant modification. À conserver seulement si l'original a été perdu.");
rule!(
    R_OFFICE_LOCK,
    "office_lock",
    Safe,
    "Fichier de verrouillage Office",
    "Fichier fantôme (~$…) laissé par un document Office fermé brutalement."
);

// ─────────────────────────────── 🔵 Fichiers standards ───────────────────────────────

rule!(R_USER_DATA, "user_data", Neutral, "Données personnelles",
    "Vos documents. Rien ne les régénérera : vérifiez qu'une sauvegarde existe avant de toucher à quoi que ce soit ici.");
rule!(R_DOWNLOADS, "downloads", Neutral, "Téléchargements",
    "Le fourre-tout classique. Presque toujours récupérable en retéléchargeant, mais jetez-y un œil avant : on y oublie des choses importantes.");
rule!(R_MEDIA, "media", Neutral, "Photo, vidéo ou audio",
    "Fichier multimédia. Poids lourd typique d'un disque personnel — à trier ou à déplacer sur un disque externe.");
rule!(
    R_DOCUMENT,
    "document",
    Neutral,
    "Document",
    "Document bureautique ou PDF."
);
rule!(R_ARCHIVE, "archive", Neutral, "Archive ou image disque",
    "Archive (.zip, .7z) ou image (.iso). Souvent un doublon compressé de données déjà extraites ailleurs.");
rule!(
    R_SOURCE_CODE,
    "source_code",
    Neutral,
    "Code source",
    "Fichier de code. Léger, et normalement versionné dans un dépôt Git."
);
rule!(
    R_DEFAULT_DIR,
    "folder",
    Neutral,
    "Dossier",
    "Dossier sans caractéristique particulière : c'est son contenu qui compte."
);
rule!(
    R_DEFAULT_FILE,
    "file",
    Neutral,
    "Fichier standard",
    "Aucune règle ne s'applique — à vous de juger, ou demandez à l'assistant."
);

// ═══════════════════════════════ Correspondances ═══════════════════════════════

/// Normalise un chemin pour comparaison : minuscules + séparateurs `\`.
pub fn normalize(path: &str) -> String {
    path.to_ascii_lowercase().replace('/', "\\")
}

/// Sévérité utilisée pour arbitrer entre la règle d'un nœud et celle héritée du
/// parent : on ne *dégrade* jamais un contexte critique, mais `Safe` est traité
/// à part car il l'emporte toujours (règle d'or).
fn severity(c: Category) -> u8 {
    match c {
        Neutral | Safe => 0,
        Caution => 1,
        Danger => 2,
    }
}

/// Une règle candidate remplace-t-elle le contexte hérité ?
fn overrides(rule: &Rule, parent: &Rule) -> bool {
    rule.category == Safe || severity(rule.category) >= severity(parent.category)
}

/// Dossiers reconnus à leur seul nom, **quel que soit l'endroit du disque**.
/// Un `match` sur `&str` compile en arbre longueur + memcmp : bien plus rapide
/// qu'un parcours de tableau, et on classe ici ~160 000 dossiers.
fn dir_by_name(name: &str) -> Option<&'static Rule> {
    Some(match name {
        // Temporaires
        "temp" | "tmp" | ".tmp" | "temporary" | "tempfiles" | "temp files" => &R_TEMP_DIR,
        // Caches génériques et navigateurs
        "cache"
        | "caches"
        | "cache2"
        | ".cache"
        | "cachestorage"
        | "cache_data"
        | "code cache"
        | "gpucache"
        | "js code cache"
        | "service worker"
        | "inetcache"
        | "temporary internet files"
        | "webcache"
        | "cachedata" => &R_BROWSER_CACHE,
        // GPU / shaders
        "shadercache" | "dxcache" | "d3dscache" | "glcache" | "dawncache" | "gpucache_2"
        | "shader_cache" | "nv_cache" | "amd_shader_cache" => &R_SHADER_CACHE,
        // Gestionnaires de paquets
        "_cacache" | "npm-cache" | "yarn-cache" | "pip" | "wheels" | "nuget" | "packages_cache"
        | "http-cache" | ".m2" | ".ivy2" => &R_PKG_CACHE,
        // Sorties de build
        "obj"
        | "dist"
        | "out"
        | ".next"
        | ".nuxt"
        | ".turbo"
        | ".parcel-cache"
        | ".svelte-kit"
        | ".angular"
        | "__pycache__"
        | ".pytest_cache"
        | ".mypy_cache"
        | ".ruff_cache"
        | ".tox"
        | "cmake-build-debug"
        | "cmake-build-release"
        | "deriveddatacache"
        | "intermediate" => &R_BUILD_OUTPUT,
        "node_modules" | "bower_components" | ".pnpm-store" => &R_NODE_MODULES,
        // Journaux et incidents
        "logs" | "log" | "logfiles" => &R_LOGS,
        "crashdumps" | "crashpad" | "minidump" | "livekernelreports" | "crashes" | "dumps"
        | "crashreports" => &R_CRASH_DUMP,
        "reportqueue" | "reportarchive" | "wer" | "watsonqueue" => &R_ERROR_REPORT,
        "prefetch" => &R_PREFETCH,
        "$recycle.bin" | "recycler" | "$recycler.bin" => &R_RECYCLE_BIN,
        "windows.old" | "$windows.~bt" | "$windows.~ws" | "$getcurrent" | "esd" => &R_WINDOWS_OLD,
        "downloading" | "incomplete" | "partial" | "temporary downloads" => &R_DOWNLOAD_CACHE,
        "panther" | "setupapi" => &R_SETUP_LOGS,
        // Programmes
        "windowsapps" => &R_WINDOWSAPPS,
        "package cache" => &R_PACKAGE_CACHE,
        "steamapps"
        | "epic games"
        | "gog galaxy"
        | "origin games"
        | "riot games"
        | "battle.net"
        | "ubisoft game launcher" => &R_GAME_LIBRARY,
        // Données personnelles
        "documents" | "mes documents" | "pictures" | "images" | "mes images" | "videos"
        | "mes vidéos" | "music" | "musique" | "ma musique" | "desktop" | "bureau"
        | "favorites" | "favoris" | "saved games" | "contacts" => &R_USER_DATA,
        "downloads" | "téléchargements" | "telechargements" => &R_DOWNLOADS,
        "onedrive"
        | "dropbox"
        | "google drive"
        | "nextcloud"
        | "icloud drive"
        | "onedrive - personnel" => &R_SYNC_CLOUD,
        _ => return None,
    })
}

/// Noms réservés au **contexte système** : `fonts`, `drivers`, `installer` ou
/// `boot` sont des noms de dossiers parfaitement banals dans un projet. Les
/// classer en rouge partout produirait des faux positifs à la pelle, donc ces
/// règles ne s'appliquent que sous `\Windows\` ou dans un contexte déjà critique.
fn dir_by_name_system(name: &str) -> Option<&'static Rule> {
    Some(match name {
        "system32" | "syswow64" | "servicepackfiles" => &R_WIN_SYSTEM32,
        "winsxs" => &R_WIN_SXS,
        "driverstore" | "drivers" | "inf" => &R_WIN_DRIVERS,
        "fonts" => &R_WIN_FONTS,
        "assembly" | "microsoft.net" | "servicing" | "gac_msil" => &R_WIN_SERVICING,
        "boot" | "efi" | "bootmgr" => &R_WIN_BOOT,
        "config" | "catroot" | "catroot2" => &R_WIN_REGISTRY,
        "installer" => &R_WIN_INSTALLER,
        "windows defender" | "defender" => &R_SECURITY,
        _ => return None,
    })
}

/// Chemins **jetables**, évalués avant tout le reste : `C:\Windows\Temp` doit
/// gagner contre « on est sous C:\Windows ».
const DISPOSABLE_PATHS: &[(&str, &Rule)] = &[
    (r"\appdata\local\temp", &R_TEMP_DIR),
    (r"\appdata\locallow\temp", &R_TEMP_DIR),
    (r"\windows\temp", &R_TEMP_DIR),
    (r"\windows\prefetch", &R_PREFETCH),
    (r"\windows\logs", &R_LOGS),
    (r"\windows\panther", &R_SETUP_LOGS),
    (
        r"\windows\softwaredistribution\download",
        &R_WIN_UPDATE_CACHE,
    ),
    (r"\windows\servicing\logfiles", &R_LOGS),
    (r"\windows\minidump", &R_CRASH_DUMP),
    (r"\windows\livekernelreports", &R_CRASH_DUMP),
    (r"\microsoft\windows\wer", &R_ERROR_REPORT),
    (r"\microsoft\windows\explorer", &R_THUMBNAILS),
    (r"\microsoft\windows\inetcache", &R_BROWSER_CACHE),
    (r"\deliveryoptimization", &R_WIN_UPDATE_CACHE),
    (r"\user data\default\cache", &R_BROWSER_CACHE),
    (r"\user data\default\code cache", &R_BROWSER_CACHE),
    (r"\.gradle\caches", &R_PKG_CACHE),
    (r"\.npm\_cacache", &R_PKG_CACHE),
    (r"\.nuget\packages", &R_PKG_CACHE),
    (r"\.cargo\registry", &R_PKG_CACHE),
    (r"\.m2\repository", &R_PKG_CACHE),
    (r"\pip\cache", &R_PKG_CACHE),
    (r"\yarn\cache", &R_PKG_CACHE),
    (r"\composer\cache", &R_PKG_CACHE),
    (r"\go\pkg\mod\cache", &R_PKG_CACHE),
    (r"\target\debug", &R_BUILD_OUTPUT),
    (r"\target\release", &R_BUILD_OUTPUT),
    (r"\steamapps\shadercache", &R_SHADER_CACHE),
    (r"\steamapps\downloading", &R_DOWNLOAD_CACHE),
    (r"\steamapps\workshop", &R_GAME_LIBRARY),
];

/// Chemins système et programmes, évalués **après** les noms de dossiers pour
/// qu'un `logs\` niché dans `AppData\Roaming` reste vert.
const CONTEXT_PATHS: &[(&str, &Rule)] = &[
    // ── système critique ──
    (r"\windows\system32", &R_WIN_SYSTEM32),
    (r"\windows\syswow64", &R_WIN_SYSTEM32),
    (r"\windows\winsxs", &R_WIN_SXS),
    (r"\windows\servicing", &R_WIN_SERVICING),
    (r"\windows\assembly", &R_WIN_SERVICING),
    (r"\windows\microsoft.net", &R_WIN_SERVICING),
    (r"\windows\fonts", &R_WIN_FONTS),
    (r"\windows\boot", &R_WIN_BOOT),
    (r"\windows\installer", &R_WIN_INSTALLER),
    (r"\windows\policydefinitions", &R_WIN_ROOT),
    (r"\windows\inf", &R_WIN_DRIVERS),
    (r"\windows\system32\config", &R_WIN_REGISTRY),
    (r"\windows\defender", &R_SECURITY),
    (r"\microsoft\windows defender", &R_SECURITY),
    (r"\system volume information", &R_WIN_RECOVERY),
    (r":\recovery\", &R_WIN_RECOVERY),
    (r":\boot\", &R_WIN_BOOT),
    (r"\efi\microsoft", &R_WIN_EFI),
    (r":\$winreagent", &R_WIN_RECOVERY),
    // ── programmes ──
    (r"\program files (x86)\", &R_PROGRAM_FILES),
    (r"\program files\", &R_PROGRAM_FILES),
    (r"\programdata\", &R_PROGRAMDATA),
    (r"\appdata\local\programs\", &R_PROGRAM_FILES),
    (r"\appdata\roaming\", &R_APPDATA_ROAMING),
    (r"\windowsapps\", &R_WINDOWSAPPS),
    (r"\packagecache", &R_PACKAGE_CACHE),
    (r"\docker\wsl", &R_VM_IMAGE),
    (r"\canonical", &R_VM_IMAGE),
];

/// Dossiers posés directement à la racine d'un volume (`C:\Windows`, `D:\Recovery`…).
/// Ancrés sur `X:\` pour ne pas confondre avec un dossier homonyme d'un projet.
fn dir_root_rule(norm_path: &str) -> Option<&'static Rule> {
    let p = norm_path.trim_end_matches('\\');
    let (_, tail) = p.split_once(":\\")?;
    if tail.contains('\\') {
        return None; // pas à la racine du volume
    }
    Some(match tail {
        "windows" => &R_WIN_ROOT,
        "program files" | "program files (x86)" => &R_PROGRAM_FILES,
        "programdata" => &R_PROGRAMDATA,
        "recovery" | "system volume information" | "$winreagent" => &R_WIN_RECOVERY,
        "boot" | "efi" => &R_WIN_BOOT,
        "perflogs" => &R_LOGS,
        _ => return None,
    })
}

/// Fichiers critiques reconnus à leur nom complet.
fn file_by_name(name: &str) -> Option<&'static Rule> {
    Some(match name {
        "pagefile.sys" | "hiberfil.sys" | "swapfile.sys" => &R_SWAPFILE,
        "bootmgr" | "ntldr" | "boot.ini" | "bootmgfw.efi" | "bcd" | "winload.exe"
        | "winload.efi" | "ntoskrnl.exe" | "hal.dll" => &R_WIN_BOOT,
        "ntuser.dat" | "usrclass.dat" | "system" | "software" | "sam" | "security" => {
            &R_WIN_REGISTRY
        }
        "memory.dmp" | "minidump.dmp" => &R_CRASH_DUMP,
        "thumbs.db" | "iconcache.db" | "desktop.ini" => &R_THUMBNAILS,
        _ => return None,
    })
}

/// Règle déduite de l'extension.
fn ext_rule(ext: &str) -> Option<&'static Rule> {
    Some(match ext {
        // 🟢 jetables
        "tmp" | "temp" | "_tmp" | "swp" | "swo" | "gid" | "chk" | "err" => &R_TEMP_FILE,
        "log" | "log1" | "log2" | "etl" | "blf" | "evtx" | "trace" => &R_LOGS,
        "bak" | "old" | "backup" | "orig" | "~" | "sav" => &R_BACKUP_FILE,
        "dmp" | "mdmp" | "hdmp" | "core" => &R_CRASH_DUMP,
        "crdownload" | "part" | "partial" | "download" | "!ut" | "opdownload" => &R_DOWNLOAD_CACHE,
        "pf" => &R_PREFETCH,
        // 🔴 système
        "dll" | "sys" | "drv" | "ocx" | "cpl" | "efi" | "mui" | "winmd" | "cat" | "msc" | "acm"
        | "ax" | "tsp" | "so" | "dylib" | "inf" | "sdb" | "hiv" => &R_EXT_SYSTEM,
        // 🟠 exécutables et lourds
        "exe" | "com" | "msi" | "msu" | "msp" | "appx" | "appxbundle" | "msix" | "bat" | "cmd"
        | "ps1" | "vbs" | "scr" | "jar" | "apk" | "dmg" | "pkg" | "deb" | "rpm" | "appimage"
        | "cab" | "esd" | "wim" => &R_EXT_EXECUTABLE,
        "vhd" | "vhdx" | "vdi" | "vmdk" | "qcow2" | "ova" | "ovf" | "hds" => &R_VM_IMAGE,
        "pst" | "ost" | "nst" | "mbox" | "edb" => &R_MAIL_STORE,
        // 🔵 contenu
        "jpg" | "jpeg" | "png" | "gif" | "bmp" | "webp" | "heic" | "heif" | "tif" | "tiff"
        | "raw" | "cr2" | "nef" | "arw" | "dng" | "svg" | "psd" | "ai" | "mp4" | "mkv" | "mov"
        | "avi" | "wmv" | "flv" | "webm" | "m4v" | "mpg" | "mp3" | "flac" | "wav" | "aac"
        | "ogg" | "m4a" | "wma" | "opus" => &R_MEDIA,
        "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "odt" | "ods" | "odp"
        | "txt" | "md" | "rtf" | "epub" | "csv" | "tex" => &R_DOCUMENT,
        "zip" | "rar" | "7z" | "tar" | "gz" | "bz2" | "xz" | "zst" | "iso" | "img" | "bin"
        | "nrg" | "mdf" => &R_ARCHIVE,
        "rs" | "js" | "ts" | "tsx" | "jsx" | "py" | "java" | "kt" | "go" | "rb" | "php" | "c"
        | "h" | "cpp" | "hpp" | "cs" | "swift" | "sql" | "html" | "css" | "scss" | "json"
        | "yaml" | "yml" | "toml" | "xml" | "sh" => &R_SOURCE_CODE,
        _ => return None,
    })
}

fn first_match(table: &[(&str, &'static Rule)], norm_path: &str) -> Option<&'static Rule> {
    table
        .iter()
        .find(|(frag, _)| norm_path.contains(frag))
        .map(|(_, rule)| *rule)
}

fn ext_of(name: &str) -> Option<&str> {
    name.rsplit_once('.')
        .map(|(_, e)| e)
        .filter(|e| !e.is_empty() && e.len() <= 12)
}

/// Classe un **dossier** à partir de son chemin normalisé et de la règle du parent.
pub fn classify_dir(norm_path: &str, name_lower: &str, parent: &'static Rule) -> &'static Rule {
    // 1. Règle d'or : tout ce qui vit dans un dossier jetable est jetable. On
    //    hérite du libellé du parent, ce qui donne « Cache de navigateur »
    //    jusqu'au dernier sous-dossier plutôt qu'un « temporaire » anonyme.
    if parent.category == Safe {
        return parent;
    }

    // 2. Chemins jetables explicites — avant tout le reste, pour que
    //    `C:\Windows\Temp` gagne contre « on est sous C:\Windows ».
    if let Some(rule) = first_match(DISPOSABLE_PATHS, norm_path) {
        return rule;
    }

    // 3. Nom de dossier universel (cache, node_modules, Documents…).
    if let Some(rule) = dir_by_name(name_lower) {
        if overrides(rule, parent) {
            return rule;
        }
    }

    // 4. Noms réservés au contexte système : uniquement sous \Windows\ ou déjà
    //    en zone critique, sinon un `fonts\` de projet web virerait au rouge.
    if norm_path.contains("\\windows\\") || parent.category == Danger {
        if let Some(rule) = dir_by_name_system(name_lower) {
            return rule;
        }
    }

    // 5. Chemins système et programmes.
    if let Some(rule) = first_match(CONTEXT_PATHS, norm_path) {
        if overrides(rule, parent) {
            return rule;
        }
    }
    if let Some(rule) = dir_root_rule(norm_path) {
        return rule;
    }

    // 6. À défaut, on hérite du contexte.
    if parent.category != Neutral {
        return parent;
    }
    &R_DEFAULT_DIR
}

/// Classe un **fichier** à partir de son nom et de la règle du dossier parent.
pub fn classify_file(name_lower: &str, parent: &'static Rule) -> &'static Rule {
    if parent.category == Safe {
        return parent;
    }
    if name_lower.starts_with("~$") || name_lower.starts_with(".~lock") {
        return &R_OFFICE_LOCK;
    }
    if let Some(rule) = file_by_name(name_lower) {
        return rule;
    }

    let ext = ext_of(name_lower).and_then(ext_rule);

    // Une extension jetable l'emporte même en zone système : un .log dans
    // System32 reste un journal, et c'est justement ce qu'on cherche à trouver.
    if let Some(rule) = ext {
        if rule.category == Safe {
            return rule;
        }
    }
    if parent.category == Danger {
        return parent;
    }
    if parent.category == Caution {
        // Dans un dossier de programme, un .png est un asset du logiciel, pas
        // une photo de vacances : on garde le contexte, sauf si l'extension dit
        // quelque chose de plus fort (exécutable, disque virtuel, archive mail).
        return match ext {
            Some(rule) if rule.category != Neutral => rule,
            _ => parent,
        };
    }
    ext.unwrap_or(&R_DEFAULT_FILE)
}

/// Règle appliquée à la racine d'un scan, avant toute hérédité.
pub fn root_rule(norm_path: &str, name_lower: &str) -> &'static Rule {
    classify_dir(norm_path, name_lower, &R_DEFAULT_DIR)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir(path: &str, parent: &'static Rule) -> &'static Rule {
        let norm = normalize(path);
        let name = norm
            .rsplit('\\')
            .find(|s| !s.is_empty())
            .unwrap_or("")
            .to_string();
        classify_dir(&norm, &name, parent)
    }

    #[test]
    fn systeme_critique_en_rouge() {
        assert_eq!(dir(r"C:\Windows", &R_DEFAULT_DIR).key, "win_root");
        assert_eq!(dir(r"C:\Windows\System32", &R_WIN_ROOT).key, "win_system32");
        assert_eq!(dir(r"C:\Windows\WinSxS", &R_WIN_ROOT).key, "win_sxs");
        assert_eq!(
            dir(r"C:\Windows\Installer", &R_WIN_ROOT).key,
            "win_installer"
        );
        assert_eq!(
            classify_file("kernel32.dll", &R_WIN_SYSTEM32).category,
            Danger
        );
        assert_eq!(
            classify_file("pagefile.sys", &R_DEFAULT_DIR).key,
            "swapfile"
        );
    }

    #[test]
    fn temp_bat_le_systeme_et_contamine_ses_enfants() {
        let temp = dir(r"C:\Windows\Temp", &R_WIN_ROOT);
        assert_eq!(temp.key, "temp_dir");
        assert_eq!(temp.category, Safe);
        // Un .dll dans un dossier temporaire reste jetable, et garde le libellé du parent.
        assert_eq!(classify_file("payload.dll", temp).key, "temp_dir");
        // Un sous-dossier aussi.
        assert_eq!(dir(r"C:\Windows\Temp\abc", temp).key, "temp_dir");
    }

    #[test]
    fn un_journal_dans_system32_reste_un_journal() {
        assert_eq!(classify_file("setup.log", &R_WIN_SYSTEM32).key, "logs");
        assert_eq!(classify_file("crash.dmp", &R_WIN_SYSTEM32).category, Safe);
    }

    #[test]
    fn programmes_en_orange() {
        assert_eq!(
            dir(r"C:\Program Files", &R_DEFAULT_DIR).key,
            "program_files"
        );
        assert_eq!(
            dir(r"C:\Program Files\Vendor", &R_DEFAULT_DIR).category,
            Caution
        );
        assert_eq!(
            classify_file("setup.exe", &R_DEFAULT_DIR).key,
            "ext_executable"
        );
        assert_eq!(
            dir(r"C:\ProgramData\Package Cache", &R_DEFAULT_DIR).key,
            "package_cache"
        );
    }

    #[test]
    fn caches_de_dev_en_vert() {
        assert_eq!(
            dir(r"D:\proj\api\node_modules", &R_DEFAULT_DIR).key,
            "node_modules"
        );
        assert_eq!(
            dir(r"D:\proj\app\target\debug", &R_DEFAULT_DIR).key,
            "build_output"
        );
        assert_eq!(
            dir(r"C:\Users\a\.npm\_cacache", &R_DEFAULT_DIR).key,
            "pkg_cache"
        );
        assert_eq!(
            dir(
                r"C:\Users\a\AppData\Local\Google\Chrome\User Data\Default\Cache",
                &R_DEFAULT_DIR
            )
            .category,
            Safe
        );
    }

    #[test]
    fn donnees_personnelles_signalees() {
        assert_eq!(
            dir(r"C:\Users\a\Documents", &R_DEFAULT_DIR).key,
            "user_data"
        );
        assert_eq!(
            dir(r"C:\Users\a\Downloads", &R_DEFAULT_DIR).key,
            "downloads"
        );
        assert_eq!(
            dir(r"C:\Users\a\OneDrive", &R_DEFAULT_DIR).key,
            "sync_cloud"
        );
        assert_eq!(classify_file("photo.jpg", &R_USER_DATA).key, "media");
        assert_eq!(classify_file("rapport.pdf", &R_DEFAULT_DIR).key, "document");
    }

    #[test]
    fn appdata_roaming_nest_pas_un_cache() {
        let roaming = dir(r"C:\Users\a\AppData\Roaming\Vendor", &R_DEFAULT_DIR);
        assert_eq!(roaming.category, Caution);
        // Mais un cache à l'intérieur reste vert.
        assert_eq!(
            dir(r"C:\Users\a\AppData\Roaming\Vendor\Cache", roaming).category,
            Safe
        );
    }

    #[test]
    fn cles_de_regles_uniques() {
        // Garde-fou : deux règles ne doivent pas partager la même clé, sinon
        // l'UI et l'IA ne peuvent plus les distinguer.
        let keys = [
            R_WIN_ROOT.key,
            R_WIN_SYSTEM32.key,
            R_WIN_SXS.key,
            R_WIN_BOOT.key,
            R_WIN_DRIVERS.key,
            R_WIN_REGISTRY.key,
            R_WIN_SERVICING.key,
            R_WIN_FONTS.key,
            R_WIN_INSTALLER.key,
            R_WIN_RECOVERY.key,
            R_WIN_EFI.key,
            R_SWAPFILE.key,
            R_EXT_SYSTEM.key,
            R_SECURITY.key,
            R_PROGRAM_FILES.key,
            R_PROGRAMDATA.key,
            R_WINDOWSAPPS.key,
            R_APPDATA_ROAMING.key,
            R_PACKAGE_CACHE.key,
            R_GAME_LIBRARY.key,
            R_VM_IMAGE.key,
            R_MAIL_STORE.key,
            R_EXT_EXECUTABLE.key,
            R_SYNC_CLOUD.key,
            R_TEMP_DIR.key,
            R_BROWSER_CACHE.key,
            R_SHADER_CACHE.key,
            R_PKG_CACHE.key,
            R_BUILD_OUTPUT.key,
            R_NODE_MODULES.key,
            R_LOGS.key,
            R_CRASH_DUMP.key,
            R_WIN_UPDATE_CACHE.key,
            R_PREFETCH.key,
            R_RECYCLE_BIN.key,
            R_WINDOWS_OLD.key,
            R_THUMBNAILS.key,
            R_SETUP_LOGS.key,
            R_ERROR_REPORT.key,
            R_DOWNLOAD_CACHE.key,
            R_TEMP_FILE.key,
            R_BACKUP_FILE.key,
            R_OFFICE_LOCK.key,
            R_USER_DATA.key,
            R_DOWNLOADS.key,
            R_MEDIA.key,
            R_DOCUMENT.key,
            R_ARCHIVE.key,
            R_SOURCE_CODE.key,
            R_DEFAULT_DIR.key,
            R_DEFAULT_FILE.key,
            R_ACCESS_DENIED.key,
        ];
        let mut sorted = keys.to_vec();
        sorted.sort_unstable();
        sorted.dedup();
        assert_eq!(sorted.len(), keys.len(), "clé de règle dupliquée");
    }
}
