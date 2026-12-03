//! Module d'analyse de sécurité — « antivirus & problèmes ».
//!
//! Trois moteurs complémentaires, parce qu'aucun ne suffit seul :
//!
//! 1. **Windows Defender** (`MpCmdRun.exe` + les cmdlets `Get-Mp*`). Inutile de
//!    réécrire un antivirus : la machine en a déjà un, à jour, signé, avec accès
//!    noyau. On le pilote et on lit son état plutôt que de faire semblant.
//! 2. **Heuristiques de fichiers.** Ce que Defender ne signale pas : un
//!    `facture.pdf.exe`, un nom retourné par un caractère RLO, un PE déguisé en
//!    `.jpg`, un exécutable caché dans un dossier de démarrage. Ce sont des
//!    anomalies de *forme*, pas des signatures — donc complémentaires.
//! 3. **Anomalies de configuration.** Protection temps réel désactivée, pare-feu
//!    éteint, `hosts` détourné, clé `Run` pointant vers `%TEMP%`, dossier du
//!    `PATH` inscriptible par un utilisateur standard (élévation de privilèges),
//!    chemin de service non entre guillemets.
//!
//! **Annulation.** Un `Arc<AtomicBool>` sert de jeton, testé à chaque entrée du
//! walk, entre chaque contrôle, et dans la boucle d'attente des processus fils —
//! `MpCmdRun.exe` est explicitement `kill()` quand le jeton bascule, sinon un
//! « Stop » laisserait un scan antivirus tourner en arrière-plan pendant des
//! minutes. Le module ne modifie **rien** : lectures seules, plus une sonde
//! d'écriture qui crée puis supprime immédiatement son propre fichier témoin.

use std::collections::BTreeSet;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter};

// ═══════════════════════════════════ Types ═══════════════════════════════════

/// Gravité d'un constat. L'ordre de `derive(Ord)` est celui du tri d'affichage.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Severity {
    Info,
    Low,
    Medium,
    High,
    Critical,
}

/// Un constat : ce qui a été vu, où, pourquoi ça compte, et quoi en faire.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Finding {
    pub id: String,
    pub severity: Severity,
    /// Clé stable du contrôle qui a produit le constat.
    pub check: &'static str,
    pub check_label: &'static str,
    pub title: String,
    pub path: String,
    pub detail: String,
    /// Extrait brut (ligne de `hosts`, sortie d'`icacls`, valeur de registre…).
    pub evidence: Option<String>,
    pub advice: &'static str,
    pub sha256: Option<String>,
    /// `true` si le chemin désigne un élément réellement présent sur le disque —
    /// conditionne les actions « Ouvrir l'emplacement » du frontend.
    pub on_disk: bool,
}

/// Progression émise pendant l'analyse (`security://progress`).
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SecProgress {
    pub phase: &'static str,
    pub phase_label: &'static str,
    pub step: u32,
    pub steps: u32,
    pub scanned: u64,
    pub hashed: u64,
    pub findings: usize,
    pub current: String,
}

/// État de Windows Defender, lu via les cmdlets `Get-Mp*`.
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DefenderStatus {
    pub available: bool,
    pub realtime_enabled: Option<bool>,
    pub antivirus_enabled: Option<bool>,
    pub tamper_protection: Option<bool>,
    pub signature_version: Option<String>,
    pub signature_age_days: Option<i64>,
    pub engine_version: Option<String>,
    pub last_quick_scan: Option<String>,
    pub last_full_scan: Option<String>,
    /// Menaces encore listées dans l'historique de Defender.
    pub threats: Vec<String>,
    /// Profils du pare-feu désactivés (`Domain`, `Private`, `Public`).
    pub firewall_off: Vec<String>,
    pub error: Option<String>,
}

/// Rapport final (`security://done`).
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SecReport {
    pub mode: String,
    pub targets: Vec<String>,
    pub duration_ms: u64,
    pub scanned_files: u64,
    pub hashed_files: u64,
    pub findings: Vec<Finding>,
    pub cancelled: bool,
    pub elevated: bool,
    pub defender: DefenderStatus,
    /// Limites atteintes, contrôles sautés : ce que le rapport **ne** dit pas.
    pub notes: Vec<String>,
    pub counts: Counts,
}

#[derive(Clone, Copy, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Counts {
    pub critical: usize,
    pub high: usize,
    pub medium: usize,
    pub low: usize,
    pub info: usize,
}

/// Requête envoyée par le frontend.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SecRequest {
    /// `full` (tout le PC) ou `path` (un dossier précis).
    pub mode: String,
    #[serde(default)]
    pub path: String,
    /// Piloter le moteur natif `MpCmdRun.exe` en plus des heuristiques.
    #[serde(default)]
    pub use_defender: bool,
    /// En mode `full` : analyse Defender complète (heures) au lieu de rapide.
    #[serde(default)]
    pub deep_defender: bool,
    /// Inclure les contrôles système (registre, pare-feu, `hosts`, `PATH`).
    #[serde(default = "yes")]
    pub system_checks: bool,
}

fn yes() -> bool {
    true
}

// ══════════════════════════════ Tables de contrôle ═══════════════════════════

/// Extensions directement exécutables ou interprétées par Windows.
const EXEC_EXT: &[&str] = &[
    "exe",
    "com",
    "scr",
    "pif",
    "bat",
    "cmd",
    "msi",
    "msp",
    "cpl",
    "jar",
    "js",
    "jse",
    "vbs",
    "vbe",
    "wsf",
    "wsh",
    "hta",
    "ps1",
    "psm1",
    "lnk",
    "reg",
    "dll",
    "sys",
    "gadget",
    "msc",
    "application",
    "appref-ms",
];

/// Extensions qui, dans un nom à double extension, servent d'appât.
const LURE_EXT: &[&str] = &[
    "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "rtf", "jpg", "jpeg", "png", "gif",
    "mp3", "mp4", "avi", "zip", "rar", "csv", "htm", "html", "json", "xml",
];

/// Extensions annonçant une donnée inerte : y trouver un en-tête `MZ` (un
/// exécutable Windows) est une anomalie franche.
const INERT_EXT: &[&str] = &[
    "txt", "log", "jpg", "jpeg", "png", "gif", "bmp", "pdf", "doc", "csv", "ini", "dat", "json",
    "xml", "htm", "html", "md",
];

/// Empreintes SHA-256 connues. EICAR est le fichier de test standard de
/// l'industrie (68 octets inoffensifs) : sa présence prouve que la chaîne
/// hachage → comparaison → remontée fonctionne, sur une machine saine.
const KNOWN_HASHES: &[(&str, &str)] = &[(
    "275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f",
    "EICAR — fichier de test antivirus standard",
)];

/// Marqueurs Unicode de réécriture bidirectionnelle : `photo\u{202E}gpj.exe`
/// s'affiche « photoexe.jpg » dans l'explorateur.
const BIDI_TRICKS: &[char] = &[
    '\u{202A}', '\u{202B}', '\u{202D}', '\u{202E}', '\u{200F}', '\u{2066}', '\u{2067}', '\u{2068}',
];

/// Interpréteurs souvent utilisés pour lancer une charge sans écrire d'exécutable.
const LOLBINS: &[&str] = &[
    "powershell",
    "pwsh",
    "mshta",
    "rundll32",
    "regsvr32",
    "wscript",
    "cscript",
    "certutil",
    "bitsadmin",
    "msiexec",
    "installutil",
    "curl.exe",
    "conhost",
];

/// Domaines dont le détournement dans `hosts` neutralise la sécurité.
const SECURITY_DOMAINS: &[&str] = &[
    "windowsupdate",
    "microsoft.com",
    "msftncsi",
    "defender",
    "avast",
    "avg.com",
    "kaspersky",
    "bitdefender",
    "malwarebytes",
    "eset",
    "norton",
    "mcafee",
    "sophos",
    "trendmicro",
    "virustotal",
    "sourceforge",
];

/// Dossiers ignorés du walk : gros, entièrement gérés par Windows, et déjà
/// couverts par Defender lui-même.
const SKIP_DIRS: &[&str] = &[
    "winsxs",
    "driverstore",
    "system volume information",
    "$windows.~ws",
];

// ══════════════════════════════ Outils processus ══════════════════════════════

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Lance un exécutable et récupère sa sortie, **sans fenêtre de console** et
/// **interruptible**. Les tubes sont drainés par deux fils : sans ça, un
/// `MpCmdRun` bavard remplit le tampon du tube et se bloque avant de rendre la
/// main, et le « Stop » n'aurait plus rien à tuer.
fn run_capture(
    program: &str,
    args: &[String],
    cancel: &AtomicBool,
    timeout: Duration,
) -> Result<(i32, String), String> {
    use std::process::{Command, Stdio};

    let mut cmd = Command::new(program);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("« {program} » n'a pas pu être lancé : {e}"))?;

    let mut out = child.stdout.take().map(|mut s| {
        std::thread::spawn(move || {
            let mut buf = Vec::new();
            let _ = s.read_to_end(&mut buf);
            buf
        })
    });
    let mut err = child.stderr.take().map(|mut s| {
        std::thread::spawn(move || {
            let mut buf = Vec::new();
            let _ = s.read_to_end(&mut buf);
            buf
        })
    });

    let started = Instant::now();
    let code = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status.code().unwrap_or(-1),
            Ok(None) => {}
            Err(e) => return Err(format!("Attente de « {program} » impossible : {e}")),
        }
        if cancel.load(Ordering::Relaxed) {
            let _ = child.kill();
            let _ = child.wait();
            return Err("cancelled".into());
        }
        if started.elapsed() > timeout {
            let _ = child.kill();
            let _ = child.wait();
            return Err(format!(
                "« {program} » n'a pas répondu en {} s — contrôle abandonné.",
                timeout.as_secs()
            ));
        }
        std::thread::sleep(Duration::from_millis(80));
    };

    let mut text = out
        .take()
        .and_then(|h| h.join().ok())
        .map(|b| String::from_utf8_lossy(&b).into_owned())
        .unwrap_or_default();
    if let Some(e) = err.take().and_then(|h| h.join().ok()) {
        let e = String::from_utf8_lossy(&e);
        if !e.trim().is_empty() {
            text.push('\n');
            text.push_str(&e);
        }
    }
    Ok((code, text))
}

/// Encodage base64 (table standard). Sert à passer un script à PowerShell via
/// `-EncodedCommand` : c'est le seul moyen fiable d'échapper aux règles de
/// découpage de la ligne de commande Windows quand le script contient des
/// guillemets, des `$` ou des accolades.
fn b64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for c in data.chunks(3) {
        let b = [c[0], *c.get(1).unwrap_or(&0), *c.get(2).unwrap_or(&0)];
        let n = ((b[0] as u32) << 16) | ((b[1] as u32) << 8) | b[2] as u32;
        out.push(T[(n >> 18 & 63) as usize] as char);
        out.push(T[(n >> 12 & 63) as usize] as char);
        out.push(if c.len() > 1 {
            T[(n >> 6 & 63) as usize] as char
        } else {
            '='
        });
        out.push(if c.len() > 2 {
            T[(n & 63) as usize] as char
        } else {
            '='
        });
    }
    out
}

/// Exécute un script PowerShell et renvoie sa sortie standard.
fn powershell(script: &str, cancel: &AtomicBool, timeout: Duration) -> Result<String, String> {
    let utf16: Vec<u8> = script.encode_utf16().flat_map(u16::to_le_bytes).collect();
    let args = vec![
        "-NoProfile".to_string(),
        "-NonInteractive".to_string(),
        "-ExecutionPolicy".to_string(),
        "Bypass".to_string(),
        "-OutputFormat".to_string(),
        "Text".to_string(),
        "-EncodedCommand".to_string(),
        b64(&utf16),
    ];
    run_capture("powershell.exe", &args, cancel, timeout).map(|(_, out)| out)
}

// ═══════════════════════════════ Détection d'élévation ════════════════════════

/// Le processus a-t-il les droits administrateur ?
///
/// Heuristique volontairement sans dépendance : `C:\Windows\System32\config`
/// (les ruches du registre) est lisible par le groupe Administrateurs et par lui
/// seul. Un `read_dir` qui passe vaut donc jeton élevé. C'est aussi exactement la
/// question qui nous intéresse — « peut-on lire les dossiers protégés ? » — et
/// pas une abstraction sur les jetons Windows.
pub fn is_elevated() -> bool {
    let probe = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into());
    std::fs::read_dir(Path::new(&probe).join("System32").join("config")).is_ok()
}

// ══════════════════════════════════ Le scan ═══════════════════════════════════

const MAX_HASH_BYTES: u64 = 96 * 1024 * 1024;
const MAX_HASHED_FILES: u64 = 4_000;
const MAX_FINDINGS: usize = 600;

struct Scan {
    app: AppHandle,
    cancel: Arc<AtomicBool>,
    findings: Vec<Finding>,
    scanned: u64,
    hashed: u64,
    notes: Vec<String>,
    step: u32,
    steps: u32,
    phase: &'static str,
    phase_label: &'static str,
    last_tick: Instant,
    seq: usize,
}

impl Scan {
    fn cancelled(&self) -> bool {
        self.cancel.load(Ordering::Relaxed)
    }

    fn phase(&mut self, phase: &'static str, label: &'static str) {
        self.step += 1;
        self.phase = phase;
        self.phase_label = label;
        self.tick(label, true);
    }

    /// Émet la progression, au plus une fois toutes les 120 ms.
    fn tick(&mut self, current: &str, force: bool) {
        if !force && self.last_tick.elapsed().as_millis() < 120 {
            return;
        }
        self.last_tick = Instant::now();
        let _ = self.app.emit(
            "security://progress",
            SecProgress {
                phase: self.phase,
                phase_label: self.phase_label,
                step: self.step,
                steps: self.steps,
                scanned: self.scanned,
                hashed: self.hashed,
                findings: self.findings.len(),
                current: current.to_string(),
            },
        );
    }

    #[allow(clippy::too_many_arguments)]
    fn add(
        &mut self,
        severity: Severity,
        check: &'static str,
        check_label: &'static str,
        title: impl Into<String>,
        path: impl Into<String>,
        detail: impl Into<String>,
        evidence: Option<String>,
        advice: &'static str,
        sha256: Option<String>,
    ) {
        if self.findings.len() >= MAX_FINDINGS {
            return;
        }
        self.seq += 1;
        let path = path.into();
        let on_disk = !path.is_empty() && Path::new(&path).exists();
        let f = Finding {
            id: format!("f{}", self.seq),
            severity,
            check,
            check_label,
            title: title.into(),
            path,
            detail: detail.into(),
            // Un extrait de 400 caractères suffit à comprendre ; au-delà on
            // noierait le panneau sous la sortie brute d'`icacls`.
            evidence: evidence.map(|e| e.chars().take(400).collect()),
            advice,
            sha256,
            on_disk,
        };
        let _ = self.app.emit("security://finding", &f);
        self.findings.push(f);
        if self.findings.len() == MAX_FINDINGS {
            self.notes.push(format!(
                "Plafond de {MAX_FINDINGS} constats atteint : l'analyse continue mais n'en remonte plus."
            ));
        }
    }
}

/// Point d'entrée du module. Bloquant : à appeler depuis `spawn_blocking`.
pub fn run(app: AppHandle, cancel: Arc<AtomicBool>, req: SecRequest) -> SecReport {
    let started = Instant::now();
    let full = req.mode != "path";
    let steps = 2 + u32::from(req.system_checks) * 2 + u32::from(req.use_defender);

    let mut s = Scan {
        app,
        cancel,
        findings: Vec::new(),
        scanned: 0,
        hashed: 0,
        notes: Vec::new(),
        step: 0,
        steps,
        phase: "init",
        phase_label: "Préparation",
        last_tick: Instant::now(),
        seq: 0,
    };

    let targets: Vec<PathBuf> = if full {
        risk_zones()
    } else {
        let p = PathBuf::from(req.path.trim());
        if !p.is_dir() {
            s.notes
                .push(format!("« {} » n'est pas un dossier lisible.", p.display()));
            Vec::new()
        } else {
            vec![p]
        }
    };

    // ── 1. État de la protection ──────────────────────────────────────────────
    s.phase("defender", "Lecture de l'état de Windows Defender");
    let defender = defender_status(&s.cancel);
    audit_defender(&mut s, &defender);

    // ── 2. Contrôles système ─────────────────────────────────────────────────
    if req.system_checks && !s.cancelled() {
        s.phase("system", "Contrôle de la configuration système");
        check_hosts(&mut s);
        check_persistence(&mut s);
        check_startup_folders(&mut s);

        if !s.cancelled() {
            s.phase("acl", "Recherche d'anomalies de permissions");
            check_path_acl(&mut s);
            check_service_paths(&mut s);
        }
    }

    // ── 3. Heuristiques de fichiers ──────────────────────────────────────────
    if !s.cancelled() {
        s.phase("files", "Analyse heuristique des fichiers");
        for root in &targets {
            if s.cancelled() {
                break;
            }
            walk_target(&mut s, root, full);
        }
    }

    // ── 4. Moteur natif ──────────────────────────────────────────────────────
    if req.use_defender && !s.cancelled() {
        s.phase("mpcmdrun", "Analyse par le moteur Windows Defender");
        run_defender_scan(&mut s, full, req.deep_defender, targets.first());
    }

    // ── Rapport ──────────────────────────────────────────────────────────────
    let cancelled = s.cancelled();
    s.findings.sort_by(|a, b| {
        b.severity
            .cmp(&a.severity)
            .then_with(|| a.check.cmp(b.check))
            .then_with(|| a.path.cmp(&b.path))
    });

    let mut counts = Counts::default();
    for f in &s.findings {
        match f.severity {
            Severity::Critical => counts.critical += 1,
            Severity::High => counts.high += 1,
            Severity::Medium => counts.medium += 1,
            Severity::Low => counts.low += 1,
            Severity::Info => counts.info += 1,
        }
    }

    let elevated = is_elevated();
    if !elevated {
        s.notes.push(
            "Analyse menée sans droits administrateur : les clés `HKLM`, certains services et les profils des autres utilisateurs n'ont pas pu être lus intégralement."
                .into(),
        );
    }

    let report = SecReport {
        mode: if full { "full".into() } else { "path".into() },
        targets: targets
            .iter()
            .map(|p| p.to_string_lossy().into_owned())
            .collect(),
        duration_ms: started.elapsed().as_millis() as u64,
        scanned_files: s.scanned,
        hashed_files: s.hashed,
        findings: s.findings,
        cancelled,
        elevated,
        defender,
        notes: s.notes,
        counts,
    };
    let _ = s.app.emit("security://done", &report);
    report
}

// ─────────────────────────────── Zones à risque ───────────────────────────────

fn env_path(key: &str) -> Option<PathBuf> {
    std::env::var(key)
        .ok()
        .map(PathBuf::from)
        .filter(|p| p.is_dir())
}

/// En mode « tout le PC », on n'ouvre pas chaque octet du disque : on cible les
/// emplacements par lesquels un code hostile arrive et se maintient. Le reste du
/// volume est du ressort du moteur Defender, qui le fait mieux et plus vite.
fn risk_zones() -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = Vec::new();
    let mut push = |p: Option<PathBuf>| {
        if let Some(p) = p {
            if !out.iter().any(|q| q == &p) {
                out.push(p);
            }
        }
    };
    push(env_path("TEMP"));
    push(env_path("TMP"));
    push(env_path("PUBLIC"));
    push(env_path("ProgramData"));
    if let Some(home) = env_path("USERPROFILE") {
        for sub in [
            "Downloads",
            "Desktop",
            "Documents",
            "AppData\\Local",
            "AppData\\Roaming",
        ] {
            let p = home.join(sub);
            if p.is_dir() {
                push(Some(p));
            }
        }
        push(Some(home));
    }
    if let Some(win) = env_path("SystemRoot") {
        for sub in ["Temp", "Tasks", "System32\\Tasks"] {
            let p = win.join(sub);
            if p.is_dir() {
                push(Some(p));
            }
        }
    }
    out
}

/// Étiquette de zone, utilisée pour graduer la gravité : un `.exe` dans
/// `Downloads` est banal, le même dans `%TEMP%` ou un dossier de démarrage
/// beaucoup moins.
fn zone_of(norm: &str) -> Option<(&'static str, Severity)> {
    const ZONES: &[(&str, &str, Severity)] = &[
        ("\\startup", "dossier de démarrage", Severity::High),
        ("\\démarrage", "dossier de démarrage", Severity::High),
        (
            "\\appdata\\local\\temp",
            "dossier temporaire",
            Severity::Medium,
        ),
        (
            "\\windows\\temp",
            "dossier temporaire système",
            Severity::Medium,
        ),
        ("\\$recycle.bin", "corbeille", Severity::Medium),
        ("\\appdata\\roaming", "profil d'application", Severity::Low),
        ("\\appdata\\local", "profil local", Severity::Low),
        ("\\users\\public", "dossier public", Severity::Medium),
        ("\\downloads", "téléchargements", Severity::Low),
        ("\\téléchargements", "téléchargements", Severity::Low),
        ("\\desktop", "bureau", Severity::Low),
        ("\\programdata", "données de programme", Severity::Low),
    ];
    ZONES
        .iter()
        .find(|(frag, _, _)| norm.contains(frag))
        .map(|(_, label, sev)| (*label, *sev))
}

// ───────────────────────────── Heuristiques fichiers ──────────────────────────

fn lower_ext(name: &str) -> Option<String> {
    name.rsplit_once('.')
        .map(|(_, e)| e.to_ascii_lowercase())
        .filter(|e| !e.is_empty() && e.len() <= 12)
}

/// Deuxième extension d'un nom : `facture.pdf.exe` → `pdf`.
fn lure_ext(name_lower: &str) -> Option<&str> {
    let stem = name_lower.rsplit_once('.')?.0;
    let second = stem.rsplit_once('.')?.1;
    LURE_EXT.contains(&second).then_some(second)
}

fn sha256_of(path: &Path, limit: u64) -> Option<String> {
    let mut file = std::fs::File::open(path).ok()?;
    if file.metadata().ok()?.len() > limit {
        return None;
    }
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 128 * 1024];
    loop {
        match file.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => hasher.update(&buf[..n]),
            Err(_) => return None,
        }
    }
    Some(format!("{:x}", hasher.finalize()))
}

/// Attributs Windows du fichier s'il est marqué caché ou système, sinon `None`.
#[cfg(windows)]
fn hidden_attributes(path: &Path) -> Option<u32> {
    use std::os::windows::fs::MetadataExt;
    const HIDDEN: u32 = 0x2;
    const SYSTEM: u32 = 0x4;
    let attrs = path.metadata().ok()?.file_attributes();
    (attrs & (HIDDEN | SYSTEM) != 0).then_some(attrs)
}

#[cfg(not(windows))]
fn hidden_attributes(_path: &Path) -> Option<u32> {
    None
}

/// Le fichier commence-t-il par la signature `MZ` d'un exécutable Windows ?
fn looks_like_pe(path: &Path) -> bool {
    let mut head = [0u8; 2];
    std::fs::File::open(path)
        .and_then(|mut f| f.read_exact(&mut head))
        .is_ok()
        && &head == b"MZ"
}

fn walk_target(s: &mut Scan, root: &Path, full: bool) {
    use jwalk::WalkDir;

    let cancel = s.cancel.clone();
    let walker = WalkDir::new(root)
        .skip_hidden(false)
        .follow_links(false)
        .process_read_dir(move |_d, _p, _st, children| {
            if cancel.load(Ordering::Relaxed) {
                children.clear();
                return;
            }
            children.retain(|c| match c {
                Ok(e) => {
                    if e.file_type().is_symlink() {
                        return false;
                    }
                    if !e.file_type().is_dir() {
                        return true;
                    }
                    let name = e.file_name().to_string_lossy().to_ascii_lowercase();
                    !SKIP_DIRS.contains(&name.as_str())
                }
                Err(_) => false,
            });
        });

    for entry in walker {
        if s.cancelled() {
            return;
        }
        let Ok(entry) = entry else { continue };
        if entry.file_type().is_dir() {
            continue;
        }
        s.scanned += 1;
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        let name_lower = name.to_ascii_lowercase();

        if s.scanned % 400 == 0 {
            let shown = path.to_string_lossy().into_owned();
            s.tick(&shown, false);
        }

        inspect_file(s, &path, &name, &name_lower, full);
    }
}

fn inspect_file(s: &mut Scan, path: &Path, name: &str, name_lower: &str, full: bool) {
    let norm = crate::rules::normalize(&path.to_string_lossy());
    let ext = lower_ext(name_lower);
    let is_exec = ext
        .as_deref()
        .map(|e| EXEC_EXT.contains(&e))
        .unwrap_or(false);
    let zone = zone_of(&norm);
    let mut suspicious = false;

    // ── Nom retourné par un caractère bidirectionnel ─────────────────────────
    if let Some(c) = name.chars().find(|c| BIDI_TRICKS.contains(c)) {
        suspicious = true;
        s.add(
            Severity::Critical,
            "bidi_trick",
            "Nom de fichier truqué",
            format!("Nom masqué par un caractère de réécriture (U+{:04X})", c as u32),
            path.to_string_lossy(),
            "Le nom contient un caractère Unicode qui inverse le sens de lecture. L'explorateur affiche donc une extension inoffensive alors que le fichier est exécutable. Cette technique n'a aucun usage légitime.",
            Some(name.to_string()),
            "Ne l'ouvrez pas. Mettez-le en quarantaine via Sécurité Windows, puis recherchez son origine (pièce jointe, téléchargement).",
            None,
        );
    }

    // ── Double extension ─────────────────────────────────────────────────────
    if is_exec {
        if let Some(lure) = lure_ext(name_lower) {
            suspicious = true;
            s.add(
                Severity::High,
                "double_ext",
                "Double extension",
                format!("« {name} » se présente comme un .{lure} mais est exécutable"),
                path.to_string_lossy(),
                "Une double extension sert presque toujours à faire passer un exécutable pour un document. Windows masque l'extension finale par défaut, donc l'utilisateur ne voit que la première.",
                None,
                "Vérifiez l'origine du fichier avant tout. Activez « Extensions de noms de fichiers » dans l'explorateur pour ne plus être trompé.",
                None,
            );
        }
    }

    // ── Exécutable déguisé en donnée ─────────────────────────────────────────
    if let Some(e) = ext.as_deref() {
        if INERT_EXT.contains(&e) && looks_like_pe(path) {
            suspicious = true;
            s.add(
                Severity::High,
                "masquerade_pe",
                "Exécutable déguisé",
                format!("« {name} » est un exécutable Windows déguisé en .{e}"),
                path.to_string_lossy(),
                "Le contenu commence par la signature « MZ » d'un binaire Windows alors que l'extension annonce une donnée inerte. C'est un déguisement, ou une charge en attente d'être renommée.",
                Some("En-tête du fichier : 4D 5A (« MZ »)".into()),
                "Ne le renommez pas en .exe. Faites-le analyser (clic droit > Analyser avec Microsoft Defender) et supprimez-le s'il n'a pas d'origine connue.",
                None,
            );
        }
    }

    // ── Exécutable dans une zone volatile ────────────────────────────────────
    if is_exec {
        if let Some((label, sev)) = zone {
            let critical_zone = label.starts_with("dossier de démarrage");
            if critical_zone {
                suspicious = true;
            }
            // En mode « dossier ciblé » on remonte tout ; en mode complet on
            // laisse tomber le bruit de fond des téléchargements et du bureau.
            if critical_zone || sev >= Severity::Medium || !full {
                s.add(
                    sev,
                    "exec_in_zone",
                    "Exécutable en zone sensible",
                    format!("Exécutable dans un {label}"),
                    path.to_string_lossy(),
                    format!(
                        "« {name} » est directement exécutable et se trouve dans un {label}. Ces emplacements sont inscriptibles sans privilège : c'est là qu'un code hostile s'installe en premier.{}",
                        if critical_zone {
                            " Un fichier placé ici démarre à chaque ouverture de session."
                        } else {
                            ""
                        }
                    ),
                    None,
                    "Si vous ne reconnaissez pas ce programme, ne l'exécutez pas et faites-le analyser. Les dossiers temporaires peuvent être vidés sans risque.",
                    None,
                );
            }
        }
    }

    // ── Fichier caché et exécutable dans un dossier utilisateur ──────────────
    if is_exec && zone.is_some() {
        if let Some(attrs) = hidden_attributes(path) {
            suspicious = true;
            s.add(
                Severity::High,
                "hidden_exec",
                "Exécutable dissimulé",
                format!("« {name} » est exécutable et marqué caché/système"),
                path.to_string_lossy(),
                "Un programme légitime installé dans un dossier utilisateur n'a aucune raison de se marquer « caché » ou « système ». C'est un comportement de dissimulation.",
                Some(format!("Attributs Windows : 0x{attrs:X}")),
                "Faites analyser le fichier avant toute chose ; ne le lancez pas pour « voir ce que c'est ».",
                None,
            );
        }
    }

    // ── Empreinte ────────────────────────────────────────────────────────────
    // On ne hache pas tout le disque : seulement ce qui a déjà éveillé un doute,
    // ou tout exécutable quand l'utilisateur a explicitement visé un dossier.
    let should_hash = s.hashed < MAX_HASHED_FILES && (suspicious || (!full && is_exec));
    if should_hash {
        if let Some(hash) = sha256_of(path, MAX_HASH_BYTES) {
            s.hashed += 1;
            if let Some((_, label)) = KNOWN_HASHES.iter().find(|(h, _)| *h == hash) {
                s.add(
                    Severity::Critical,
                    "known_hash",
                    "Signature connue",
                    format!("Empreinte reconnue : {label}"),
                    path.to_string_lossy(),
                    "L'empreinte SHA-256 de ce fichier figure dans la base de signatures embarquée.",
                    Some(hash.clone()),
                    "Traitez-le comme une détection avérée : quarantaine via Sécurité Windows, puis analyse complète de la machine.",
                    Some(hash),
                );
            }
        }
        if s.hashed == MAX_HASHED_FILES {
            s.notes.push(format!(
                "Plafond de {MAX_HASHED_FILES} empreintes SHA-256 atteint : les fichiers suivants n'ont pas été hachés."
            ));
        }
    }
}

// ─────────────────────────────── Contrôles système ────────────────────────────

fn check_hosts(s: &mut Scan) {
    let win = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into());
    let hosts = Path::new(&win).join("System32\\drivers\\etc\\hosts");
    let Ok(text) = std::fs::read_to_string(&hosts) else {
        return;
    };
    let mut redirects = 0usize;
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        redirects += 1;
        let low = line.to_ascii_lowercase();
        if let Some(domain) = SECURITY_DOMAINS.iter().find(|d| low.contains(**d)) {
            s.add(
                Severity::Critical,
                "hosts_hijack",
                "Fichier hosts détourné",
                format!("Le domaine « {domain} » est redirigé localement"),
                hosts.to_string_lossy(),
                "Une entrée du fichier hosts détourne un domaine de sécurité ou de mise à jour. C'est la méthode classique pour couper une machine de son antivirus et de Windows Update.",
                Some(line.to_string()),
                "Ouvrez le fichier en administrateur et supprimez la ligne, puis vérifiez que Windows Update et Defender se mettent de nouveau à jour.",
                None,
            );
        }
    }
    if redirects > 0 {
        s.add(
            Severity::Info,
            "hosts_entries",
            "Fichier hosts",
            format!("{redirects} redirection(s) active(s) dans le fichier hosts"),
            hosts.to_string_lossy(),
            "Le fichier hosts contient des entrées actives. C'est souvent volontaire (bloqueur de publicité, développement local), mais cela mérite un coup d'œil.",
            None,
            "Relisez le fichier : chaque ligne doit correspondre à quelque chose que vous avez mis là.",
            None,
        );
    }
}

/// Clés de démarrage automatique du registre.
#[cfg(windows)]
fn check_persistence(s: &mut Scan) {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    use winreg::RegKey;

    const KEYS: &[(&str, &str)] = &[
        ("HKCU", r"Software\Microsoft\Windows\CurrentVersion\Run"),
        ("HKCU", r"Software\Microsoft\Windows\CurrentVersion\RunOnce"),
        ("HKLM", r"Software\Microsoft\Windows\CurrentVersion\Run"),
        ("HKLM", r"Software\Microsoft\Windows\CurrentVersion\RunOnce"),
        (
            "HKLM",
            r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run",
        ),
    ];

    for (hive_name, sub) in KEYS {
        if s.cancelled() {
            return;
        }
        let hive = RegKey::predef(if *hive_name == "HKCU" {
            HKEY_CURRENT_USER
        } else {
            HKEY_LOCAL_MACHINE
        });
        let Ok(key) = hive.open_subkey(sub) else {
            continue;
        };
        for (name, value) in key.enum_values().flatten() {
            let cmd = value.to_string();
            let low = cmd.to_ascii_lowercase();
            let full_key = format!("{hive_name}\\{sub}");

            let volatile = zone_of(&crate::rules::normalize(&low))
                .map(|(_, sev)| sev >= Severity::Medium)
                .unwrap_or(false)
                || low.contains("\\temp\\")
                || low.contains("\\downloads\\");
            let lolbin = LOLBINS.iter().find(|b| low.contains(**b));

            let (sev, title) = match (volatile, lolbin) {
                (true, _) => (
                    Severity::High,
                    format!("« {name} » démarre depuis un dossier temporaire"),
                ),
                (_, Some(bin)) => (Severity::Medium, format!("« {name} » démarre via {bin}")),
                _ => (Severity::Info, format!("« {name} » démarre avec Windows")),
            };

            s.add(
                sev,
                "persistence_run",
                "Démarrage automatique",
                title,
                extract_target(&cmd),
                match (volatile, lolbin.is_some()) {
                    (true, _) => "Un programme légitime ne s'installe pas dans un dossier temporaire : ces dossiers sont vidés, et n'importe quel processus peut y écrire. C'est un emplacement de persistance typique.",
                    (_, true) => "L'entrée passe par un interpréteur système (PowerShell, mshta, rundll32…) plutôt que de lancer un exécutable. C'est une technique courante pour exécuter du code sans déposer de binaire.",
                    _ => "Entrée de démarrage automatique. Rien d'anormal en soi — c'est la liste qu'il faut connaître.",
                },
                Some(format!("{full_key}\\{name} = {cmd}")),
                "Vérifiez l'éditeur du programme. Le Gestionnaire des tâches (onglet « Démarrage ») permet de désactiver une entrée sans toucher au registre.",
                None,
            );
        }
    }
}

#[cfg(not(windows))]
fn check_persistence(_s: &mut Scan) {}

/// Isole le chemin de l'exécutable d'une ligne de commande de registre.
fn extract_target(cmd: &str) -> String {
    let cmd = cmd.trim();
    if let Some(rest) = cmd.strip_prefix('"') {
        return rest.split('"').next().unwrap_or(cmd).to_string();
    }
    // Sans guillemets, on coupe à l'extension exécutable la plus à gauche.
    let low = cmd.to_ascii_lowercase();
    for marker in [".exe", ".dll", ".bat", ".cmd", ".ps1", ".vbs"] {
        if let Some(i) = low.find(marker) {
            return cmd[..i + marker.len()].to_string();
        }
    }
    cmd.split_whitespace().next().unwrap_or(cmd).to_string()
}

fn check_startup_folders(s: &mut Scan) {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Some(appdata) = env_path("APPDATA") {
        dirs.push(appdata.join(r"Microsoft\Windows\Start Menu\Programs\Startup"));
    }
    if let Some(pd) = env_path("ProgramData") {
        dirs.push(pd.join(r"Microsoft\Windows\Start Menu\Programs\Startup"));
    }

    for dir in dirs {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.eq_ignore_ascii_case("desktop.ini") {
                continue;
            }
            s.add(
                Severity::Medium,
                "startup_folder",
                "Dossier de démarrage",
                format!("« {name} » se lance à l'ouverture de session"),
                entry.path().to_string_lossy(),
                "Tout ce qui est déposé dans un dossier de démarrage s'exécute à chaque ouverture de session, sans demander de privilège. C'est le moyen de persistance le plus simple qui soit.",
                Some(dir.to_string_lossy().into_owned()),
                "Supprimez le raccourci si vous ne l'avez pas placé là. Le dossier lui-même doit rester.",
                None,
            );
        }
    }
}

/// Dossiers du `PATH` inscriptibles par un utilisateur standard.
///
/// C'est le vecteur d'élévation de privilèges le plus classique de Windows : si
/// `C:\Outils` est dans le `PATH` **système** et que tout le monde peut y écrire,
/// n'importe quel utilisateur y dépose un faux `cmd.exe` qui s'exécutera avec les
/// droits du prochain administrateur qui tapera la commande.
///
/// La détection est faite par **sonde d'écriture** plutôt qu'en lisant les ACL :
/// les noms de groupes d'`icacls` sont traduits (« Utilisateurs », « Tout le
/// monde »…) et une comparaison de chaînes serait fausse dès qu'on change de
/// langue. La sonde crée un fichier au nom unique et le supprime aussitôt.
fn check_path_acl(s: &mut Scan) {
    let Ok(path_var) = std::env::var("PATH") else {
        return;
    };
    let system_roots = [
        crate::rules::normalize(
            &std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into()),
        ),
        "c:\\program files".to_string(),
        "c:\\program files (x86)".to_string(),
    ];

    let mut seen: BTreeSet<String> = BTreeSet::new();
    for dir in path_var.split(';') {
        if s.cancelled() {
            return;
        }
        let dir = dir.trim().trim_matches('"');
        if dir.is_empty() {
            continue;
        }
        let norm = crate::rules::normalize(dir);
        if !seen.insert(norm.clone()) {
            continue;
        }
        let p = Path::new(dir);
        if !p.is_dir() {
            continue;
        }
        // Seuls les dossiers *hors* profil utilisateur sont un problème : un
        // dossier du PATH dans `C:\Users\moi` est inscriptible par construction.
        let protected = system_roots.iter().any(|r| norm.starts_with(r.as_str()));
        let in_profile = norm.contains("\\users\\") || norm.contains("\\appdata\\");
        if in_profile {
            continue;
        }

        let probe = p.join(format!(".sspf-probe-{}.tmp", std::process::id()));
        let writable = std::fs::write(&probe, b"").is_ok();
        if writable {
            let _ = std::fs::remove_file(&probe);
        }
        if !writable {
            continue;
        }

        let evidence = run_capture(
            "icacls.exe",
            &[dir.to_string()],
            &s.cancel,
            Duration::from_secs(15),
        )
        .ok()
        .map(|(_, out)| out.trim().to_string());

        s.add(
            if protected { Severity::High } else { Severity::Medium },
            "path_writable",
            "Permissions du PATH",
            format!("« {dir} » est dans le PATH et inscriptible sans privilège"),
            dir,
            "Un dossier du PATH où un utilisateur standard peut écrire permet de déposer un faux `cmd.exe`, `python.exe` ou une DLL qui sera chargée à la place de la vraie — avec les droits de qui lance la commande. C'est un vecteur d'élévation de privilèges reconnu.",
            evidence,
            "Retirez le droit d'écriture au groupe Utilisateurs : `icacls \"<dossier>\" /remove:g \"*S-1-5-32-545\"`, ou déplacez le dossier hors du PATH système.",
            None,
        );
    }
}

/// Services dont l'`ImagePath` n'est pas entre guillemets et contient un espace.
#[cfg(windows)]
fn check_service_paths(s: &mut Scan) {
    use winreg::enums::HKEY_LOCAL_MACHINE;
    use winreg::RegKey;

    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let Ok(services) = hklm.open_subkey(r"SYSTEM\CurrentControlSet\Services") else {
        return;
    };

    for name in services.enum_keys().flatten() {
        if s.cancelled() {
            return;
        }
        let Ok(svc) = services.open_subkey(&name) else {
            continue;
        };
        let Ok(image) = svc.get_value::<String, _>("ImagePath") else {
            continue;
        };
        let image = image.trim();
        if image.starts_with('"') || image.starts_with("\\??\\") || !image.contains(' ') {
            continue;
        }
        let low = crate::rules::normalize(image);
        // Les pilotes du noyau (\SystemRoot\System32\drivers\…) ne sont pas
        // concernés, et Windows n'utilise pas le PATH pour eux.
        if !low.contains(".exe") || low.starts_with("\\systemroot") || low.starts_with("system32\\")
        {
            continue;
        }
        let exe_end = low.find(".exe").map(|i| i + 4).unwrap_or(low.len());
        if !low[..exe_end].contains(' ') {
            continue;
        }

        s.add(
            Severity::High,
            "unquoted_service",
            "Chemin de service non protégé",
            format!("Le service « {name} » a un chemin non entre guillemets"),
            image[..exe_end.min(image.len())].to_string(),
            "Windows découpe un chemin non protégé aux espaces et tente chaque morceau : pour `C:\\Program Files\\Mon App\\app.exe`, il essaie d'abord `C:\\Program.exe`. Un fichier déposé à cet endroit s'exécuterait avec les privilèges du service.",
            Some(format!("ImagePath = {image}")),
            "Corrigez la valeur en encadrant le chemin de guillemets (éditeur du registre, en administrateur), ou signalez-le à l'éditeur du logiciel.",
            None,
        );
    }
}

#[cfg(not(windows))]
fn check_service_paths(_s: &mut Scan) {}

// ────────────────────────────── Windows Defender ──────────────────────────────

const DEFENDER_SCRIPT: &str = r#"
$ErrorActionPreference = 'SilentlyContinue'
$s = Get-MpComputerStatus
if ($null -ne $s) {
  "RT=$($s.RealTimeProtectionEnabled)"
  "AV=$($s.AntivirusEnabled)"
  "TP=$($s.IsTamperProtected)"
  "SIG=$($s.AntivirusSignatureVersion)"
  "AGE=$($s.AntivirusSignatureAge)"
  "ENG=$($s.AMEngineVersion)"
  "QUICK=$($s.QuickScanEndTime)"
  "FULL=$($s.FullScanEndTime)"
}
Get-MpThreat | Select-Object -First 20 | ForEach-Object { "THREAT=$($_.ThreatName) [$($_.Resources -join ', ')]" }
Get-NetFirewallProfile | Where-Object { -not $_.Enabled } | ForEach-Object { "FWOFF=$($_.Name)" }
"#;

pub fn defender_status(cancel: &AtomicBool) -> DefenderStatus {
    let mut st = DefenderStatus::default();
    let out = match powershell(DEFENDER_SCRIPT, cancel, Duration::from_secs(60)) {
        Ok(o) => o,
        Err(e) => {
            st.error = Some(e);
            return st;
        }
    };

    let flag = |v: &str| match v.trim() {
        "True" => Some(true),
        "False" => Some(false),
        _ => None,
    };
    let text = |v: &str| {
        let v = v.trim();
        (!v.is_empty()).then(|| v.to_string())
    };

    for line in out.lines() {
        let Some((k, v)) = line.split_once('=') else {
            continue;
        };
        match k.trim() {
            "RT" => {
                st.available = true;
                st.realtime_enabled = flag(v);
            }
            "AV" => st.antivirus_enabled = flag(v),
            "TP" => st.tamper_protection = flag(v),
            "SIG" => st.signature_version = text(v),
            "AGE" => st.signature_age_days = v.trim().parse().ok(),
            "ENG" => st.engine_version = text(v),
            "QUICK" => st.last_quick_scan = text(v),
            "FULL" => st.last_full_scan = text(v),
            "THREAT" => st.threats.push(v.trim().to_string()),
            "FWOFF" => st.firewall_off.push(v.trim().to_string()),
            _ => {}
        }
    }
    if !st.available && st.error.is_none() {
        st.error = Some(
            "Les cmdlets Get-MpComputerStatus n'ont rien renvoyé — Defender est peut-être remplacé par un autre antivirus, ou le service est arrêté.".into(),
        );
    }
    st
}

fn audit_defender(s: &mut Scan, d: &DefenderStatus) {
    if let Some(err) = &d.error {
        s.add(
            Severity::Low,
            "defender_unreadable",
            "État de la protection",
            "État de Windows Defender illisible",
            "",
            err.clone(),
            None,
            "Ouvrez Sécurité Windows et vérifiez manuellement l'état de la protection contre les virus.",
            None,
        );
    }
    if d.realtime_enabled == Some(false) {
        s.add(
            Severity::Critical,
            "defender_rt_off",
            "Protection temps réel",
            "La protection en temps réel est désactivée",
            "",
            "Sans protection temps réel, rien n'inspecte les fichiers au moment où ils sont écrits ou exécutés. Une analyse à la demande ne rattrape pas ce trou : le code s'est déjà exécuté.",
            None,
            "Réactivez-la dans Sécurité Windows > Protection contre les virus et menaces. Si le réglage est grisé ou revient tout seul, c'est en soi un signe de compromission.",
            None,
        );
    }
    if d.tamper_protection == Some(false) {
        s.add(
            Severity::Medium,
            "defender_tamper_off",
            "Protection contre les falsifications",
            "La protection contre les falsifications est désactivée",
            "",
            "Sans elle, n'importe quel programme administrateur peut éteindre Defender par une clé de registre, sans que vous en soyez averti.",
            None,
            "Activez « Protection contre les falsifications » dans Sécurité Windows.",
            None,
        );
    }
    if let Some(age) = d.signature_age_days {
        if age > 7 {
            s.add(
                Severity::Medium,
                "defender_sig_old",
                "Signatures",
                format!("Signatures antivirus vieilles de {age} jours"),
                "",
                "Des définitions périmées ne reconnaissent pas les menaces récentes. Au-delà d'une semaine, un blocage de la mise à jour est probable.",
                d.signature_version.clone(),
                "Lancez la mise à jour depuis Sécurité Windows, ou en ligne de commande : `MpCmdRun.exe -SignatureUpdate`.",
                None,
            );
        }
    }
    for threat in &d.threats {
        s.add(
            Severity::High,
            "defender_threat",
            "Historique Defender",
            format!("Menace détectée par Defender : {threat}"),
            "",
            "Windows Defender a détecté cet élément. L'historique ne dit pas s'il a été neutralisé — vérifiez son état dans l'interface.",
            Some(threat.clone()),
            "Ouvrez Sécurité Windows > Protection contre les virus > Historique de protection et confirmez que l'action a bien été appliquée.",
            None,
        );
    }
    for profile in &d.firewall_off {
        s.add(
            Severity::High,
            "firewall_off",
            "Pare-feu",
            format!("Le profil de pare-feu « {profile} » est désactivé"),
            "",
            "Un profil de pare-feu éteint expose tous les services en écoute de la machine au réseau correspondant.",
            None,
            "Réactivez-le : Paramètres > Confidentialité et sécurité > Sécurité Windows > Pare-feu et protection du réseau.",
            None,
        );
    }
}

/// Localise `MpCmdRun.exe`. La version « Platform » est mise à jour bien plus
/// souvent que celle de `Program Files` : on prend le dossier le plus récent.
fn find_mpcmdrun() -> Option<PathBuf> {
    if let Some(pd) = env_path("ProgramData") {
        let platform = pd.join(r"Microsoft\Windows Defender\Platform");
        if let Ok(entries) = std::fs::read_dir(&platform) {
            let mut versions: Vec<PathBuf> = entries
                .flatten()
                .map(|e| e.path())
                .filter(|p| p.join("MpCmdRun.exe").is_file())
                .collect();
            versions.sort();
            if let Some(newest) = versions.pop() {
                return Some(newest.join("MpCmdRun.exe"));
            }
        }
    }
    for key in ["ProgramFiles", "ProgramW6432"] {
        if let Some(pf) = env_path(key) {
            let p = pf.join(r"Windows Defender\MpCmdRun.exe");
            if p.is_file() {
                return Some(p);
            }
        }
    }
    None
}

fn run_defender_scan(s: &mut Scan, full: bool, deep: bool, target: Option<&PathBuf>) {
    let Some(exe) = find_mpcmdrun() else {
        s.notes
            .push("MpCmdRun.exe est introuvable : le moteur natif n'a pas été sollicité.".into());
        return;
    };

    // ScanType 1 = rapide, 2 = complet, 3 = personnalisé sur un chemin.
    let (args, label, timeout): (Vec<String>, &str, Duration) = if full {
        if deep {
            (
                vec!["-Scan".into(), "-ScanType".into(), "2".into()],
                "analyse complète",
                Duration::from_secs(4 * 3600),
            )
        } else {
            (
                vec!["-Scan".into(), "-ScanType".into(), "1".into()],
                "analyse rapide",
                Duration::from_secs(30 * 60),
            )
        }
    } else {
        let Some(path) = target else { return };
        (
            vec![
                "-Scan".into(),
                "-ScanType".into(),
                "3".into(),
                "-File".into(),
                path.to_string_lossy().into_owned(),
            ],
            "analyse du dossier",
            Duration::from_secs(60 * 60),
        )
    };

    s.tick(&format!("Moteur Defender — {label}…"), true);
    match run_capture(&exe.to_string_lossy(), &args, &s.cancel, timeout) {
        Err(e) if e == "cancelled" => {
            s.notes
                .push("Analyse Defender interrompue à la demande de l'utilisateur.".into());
        }
        Err(e) => s.notes.push(e),
        // MpCmdRun : 0 = rien trouvé, 2 = menace(s) trouvée(s).
        Ok((code, out)) => {
            let found = code == 2 || out.to_lowercase().contains("threat");
            if found {
                s.add(
                    Severity::Critical,
                    "defender_scan_hit",
                    "Moteur Defender",
                    format!("Le moteur Windows Defender a signalé une menace ({label})"),
                    target.map(|p| p.to_string_lossy().into_owned()).unwrap_or_default(),
                    "L'analyse par le moteur natif s'est terminée avec un signalement. Le détail complet se trouve dans l'historique de Sécurité Windows.",
                    Some(out.lines().rev().take(12).collect::<Vec<_>>().join("\n")),
                    "Ouvrez Sécurité Windows > Historique de protection pour voir l'élément et appliquer la mise en quarantaine.",
                    None,
                );
            } else {
                s.notes.push(format!(
                    "Moteur Windows Defender ({label}) : aucune menace signalée (code {code})."
                ));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_conforme() {
        assert_eq!(b64(b""), "");
        assert_eq!(b64(b"f"), "Zg==");
        assert_eq!(b64(b"fo"), "Zm8=");
        assert_eq!(b64(b"foo"), "Zm9v");
        assert_eq!(b64(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn double_extension_reconnue() {
        assert_eq!(lure_ext("facture.pdf.exe"), Some("pdf"));
        assert_eq!(lure_ext("photo.jpg.scr"), Some("jpg"));
        // Un nom de version n'est pas un appât.
        assert_eq!(lure_ext("app.1.2.exe"), None);
        assert_eq!(lure_ext("setup.exe"), None);
    }

    #[test]
    fn cible_de_commande_isolee() {
        assert_eq!(
            extract_target(r#""C:\Program Files\App\app.exe" --start"#),
            r"C:\Program Files\App\app.exe"
        );
        assert_eq!(extract_target(r"C:\tmp\x.exe /silent"), r"C:\tmp\x.exe");
        assert_eq!(extract_target("notepad"), "notepad");
    }

    #[test]
    fn zones_graduees() {
        let (_, sev) = zone_of(r"c:\users\a\appdata\local\temp\x.exe").unwrap();
        assert_eq!(sev, Severity::Medium);
        let (label, sev) = zone_of(r"c:\users\a\...\programs\startup\x.exe").unwrap();
        assert_eq!(label, "dossier de démarrage");
        assert_eq!(sev, Severity::High);
        assert!(zone_of(r"d:\projets\api\build\x.exe").is_none());
    }

    #[test]
    fn gravites_ordonnees() {
        assert!(Severity::Critical > Severity::High);
        assert!(Severity::High > Severity::Medium);
        assert!(Severity::Low > Severity::Info);
    }
}
