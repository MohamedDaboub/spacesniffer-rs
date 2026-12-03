# Fiche de commandes — SpaceSniffer RS

Toutes les commandes se lancent **à la racine du projet**
(`C:\Users\33665\Desktop\projet\16_spacesniffer`) sauf mention contraire.

> **Si `cargo` n'est pas reconnu** dans votre terminal, c'est que le PATH n'a pas
> été rechargé depuis l'installation de Rust. Ajoutez-le pour la session :
>
> ```powershell
> $env:Path = "$env:USERPROFILE\.cargo\bin;$env:Path"
> ```
>
> Les scripts `npm run …` du tableau ci-dessous ne sont pas concernés tant que
> `cargo` est dans le PATH **système** — c'est le cas après un redémarrage.

---

## 1. Installation

| Commande | Effet |
|---|---|
| `npm install` | Installe les dépendances et déclenche `postinstall`. |
| `npm run vendor` | Recopie `d3.min.js` dans `src/vendor/` (aucun CDN : la CSP est stricte). |
| `npm run icons` | Régénère les icônes de l'application depuis `scripts/make-icons.ps1`. |

```bash
npm install
```

**Prérequis** — Node ≥ 18, Rust ≥ 1.77, Visual Studio Build Tools (charge
« Développement Desktop en C++ »), WebView2 (déjà présent sur Windows 11).

```powershell
winget install Rustlang.Rustup
```

```powershell
winget install Microsoft.VisualStudio.2022.BuildTools
```

---

## 2. Développement

| Commande | Effet |
|---|---|
| `npm run dev` | Lance l'application Tauri en mode développement (rechargement du frontend à chaud). |
| `npm run preview` | Sert `src/` sur <http://localhost:5173> avec le **backend simulé** `mock.js`. Aucune compilation Rust. |

```bash
npm run dev
```

```bash
npm run preview
```

**Quand utiliser lequel.** `preview` sert à travailler l'interface : la treemap,
le panneau de sécurité et les réglages IA fonctionnent avec des données fictives,
et le rechargement est instantané. `dev` est nécessaire dès qu'on touche au Rust,
à un vrai scan disque, à l'assistant IA ou à l'analyse de sécurité.

La première compilation prend quelques minutes (≈ 400 crates) ; les suivantes
sont incrémentales.

---

## 3. Compilation

| Commande | Effet |
|---|---|
| `npm run build` | Build `--release` complet + installeurs MSI et NSIS. |
| `npm run build:debug` | Exécutable non optimisé, avec symboles et console de débogage. |
| `npm run tauri -- build --no-bundle` | Compile l'exécutable **sans** produire d'installeur (bien plus rapide). |

```bash
npm run build
```

Résultats :

| Fichier | Emplacement |
|---|---|
| Exécutable | `src-tauri/target/release/spacesniffer-rs.exe` |
| Installeur MSI | `src-tauri/target/release/bundle/msi/` |
| Installeur NSIS | `src-tauri/target/release/bundle/nsis/` |
| Build de debug | `src-tauri/target/debug/` (absent tant qu'on n'a pas lancé `npm run dev`) |

Pour ne produire qu'un seul format :

```bash
npm run tauri -- build --bundles nsis
```

### Récupérer de la place

`target/debug` atteint facilement **9 Go** après quelques `npm run dev` : c'est du
cache de compilation, entièrement régénérable. Il se supprime sans rien casser —
le prochain `npm run dev` le reconstruira (quelques minutes).

```powershell
Remove-Item src-tauri\target\debug -Recurse -Force
```

`npm run clean` (`cargo clean`) vide `target` en entier, release comprise.

---

## 4. Tests et qualité du code

| Commande | Effet |
|---|---|
| `npm test` | Suite de tests Rust (19 tests : règles, scanner, élagage, sécurité). |
| `npm run check` | Vérification de types, tests compris, sans produire de binaire. |
| `npm run lint` | Clippy, avertissements traités comme des erreurs. |
| `npm run fmt` | Reformate le code Rust. |

```bash
npm test
```

Équivalents directs depuis `src-tauri/` :

```bash
cargo test
```

```bash
cargo test securite -- --nocapture
```

```bash
cargo clippy --all-targets -- -D warnings
```

Ce que couvrent les tests :

| Test | Ce qu'il protège |
|---|---|
| `cles_de_regles_uniques` | Deux règles ne peuvent pas partager une clé. |
| `la_vue_reste_sous_le_plafond_sur_un_arbre_dense` | 262 000 nœuds → la vue envoyée reste sous 12 000. |
| `le_regroupement_sait_quel_dossier_rouvrir` | Le carré « … N éléments plus petits » reste cliquable. |
| `scan_annulable` | Le jeton d'annulation interrompt bien le walk. |
| `base64_conforme`, `double_extension_reconnue`, `zones_graduees` | Heuristiques du module de sécurité. |

---

## 5. Nettoyage

| Commande | Effet |
|---|---|
| `npm run clean` | Supprime `src-tauri/target/` (plusieurs Go). |
| `npm run tauri -- info` | Diagnostic complet de l'environnement Tauri. |

```bash
npm run clean
```

```bash
npm run tauri -- info
```

---

## 5 bis. Langue et mode d'affichage

Bouton **engrenage** de la barre du haut, onglet **Affichage**. Les deux réglages
s'appliquent immédiatement et sont conservés dans `localStorage`, clé
`spacesniffer.prefs` (le mode) et `spacesniffer.lang` (la langue).

| Réglage | Valeurs | Effet |
|---|---|---|
| Langue | français, anglais, espagnol, allemand, italien | Interface, moteur de règles, unités et séparateurs décimaux. Le changement est instantané, sans redémarrage. |
| Affichage pendant l'analyse | **Progressif** (défaut) / **Différé** | Progressif : la carte se dessine pendant l'exploration, un instantané toutes les 700 ms, la treemap est inerte jusqu'à la fin. Différé : écran de progression, puis la carte complète d'un coup — scan légèrement plus rapide. |

Au premier lancement la langue est déduite de `navigator.languages`, donc de
Windows ; à défaut, français.

**Ajouter une langue** : copier `src/js/i18n/fr.js` en `src/js/i18n/<code>.js`,
traduire, puis ajouter `{ code, label }` à `LANGS` dans `src/js/i18n.js`. Toute
clé oubliée retombe sur le français plutôt que d'afficher un identifiant brut.
Les constats du module de sécurité restent en français : ils sont rédigés à
l'exécution par `security.rs`.

---

## 6. Assistant IA

Le moteur se choisit dans **Réglages ▸ Assistant IA** (bouton engrenage de la
barre du haut, ou le lien « réglages » du panneau Assistant) : **Google Gemini**,
**DeepSeek**, **Ollama**, **Open WebUI**, plus Anthropic et OpenAI dans le
dernier groupe. Les réglages vivent dans `localStorage`, clé
`spacesniffer.assistant`.

### Ollama (local — rien ne sort de la machine)

L'application **n'installe pas** Ollama et ne le démarre pas : elle se contente
de s'y connecter. À vous de lancer :

```powershell
ollama serve
```

```powershell
ollama pull llama3.2
```

```powershell
ollama list
```

Puis, dans les réglages : adresse `http://localhost:11434`, bouton **Détecter**
pour lister les modèles installés, **Tester la connexion** pour valider. Le champ
**Clé API** reste vide en local.

### Ollama hébergé sur un serveur

Un Ollama local n'authentifie rien, un Ollama hébergé si. Deux cas :

| Situation | Fournisseur à choisir | Adresse | Clé |
|---|---|---|---|
| API Ollama exposée directement, derrière un proxy qui exige un jeton | **Ollama** | `https://ollama.mon-serveur.tld` | le jeton `Bearer` du proxy |
| Ollama exposé par **Open WebUI** | **Open WebUI** | `http://mon-serveur:3000` | clé personnelle Open WebUI |

La clé Open WebUI se crée dans son interface : *Paramètres ▸ Compte ▸ Clés API*.
L'application vise alors ses points d'entrée compatibles OpenAI
(`/api/chat/completions` pour la question, `/api/models` pour « Détecter »), et
la liste renvoyée couvre **tous** les modèles servis par l'instance — y compris
ceux relayés vers d'autres fournisseurs.

Vérifier le serveur depuis la machine cliente avant de configurer l'application :

```powershell
curl.exe -H "Authorization: Bearer VOTRE_CLE" http://mon-serveur:3000/api/models
```

### Gemini et DeepSeek

| Fournisseur | Adresse | Clé |
|---|---|---|
| Gemini | `https://generativelanguage.googleapis.com` | <https://aistudio.google.com/apikey> |
| DeepSeek | `https://api.deepseek.com` | <https://platform.deepseek.com> |

La clé Gemini part dans l'en-tête `x-goog-api-key`, jamais dans l'URL — une clé
en paramètre de requête finit dans les journaux de tous les intermédiaires.

---

## 7. Module Cybersécurité

Bouton **bouclier** de la barre du haut. Deux modes : **Analyser tout le PC**
(zones à risque du système) et **Analyser ce dossier** (chemin saisi). Le bouton
**Stop** interrompt à tout moment, y compris le processus `MpCmdRun.exe` en
cours, et une nouvelle analyse peut être relancée aussitôt.

L'application ne fait que **lire** : rien n'est supprimé, mis en quarantaine ni
modifié. Voici les commandes qu'elle exécute, si vous voulez les reproduire à la
main dans un terminal **administrateur**.

### État de la protection

```powershell
Get-MpComputerStatus | Select-Object RealTimeProtectionEnabled, AntivirusEnabled, IsTamperProtected, AntivirusSignatureVersion, AntivirusSignatureAge
```

```powershell
Get-MpThreat | Select-Object ThreatName, SeverityID, Resources
```

```powershell
Get-NetFirewallProfile | Select-Object Name, Enabled
```

### Moteur natif Windows Defender

`MpCmdRun.exe` se trouve dans le dossier `Platform` le plus récent :

```powershell
Get-ChildItem "$env:ProgramData\Microsoft\Windows Defender\Platform" | Sort-Object Name -Descending | Select-Object -First 1
```

| Analyse | Commande |
|---|---|
| Rapide | `MpCmdRun.exe -Scan -ScanType 1` |
| Complète (heures) | `MpCmdRun.exe -Scan -ScanType 2` |
| Un dossier précis | `MpCmdRun.exe -Scan -ScanType 3 -File "C:\chemin"` |
| Mise à jour des signatures | `MpCmdRun.exe -SignatureUpdate` |

Codes de retour : `0` = rien trouvé, `2` = menace signalée.

### Contrôles de configuration

```powershell
Get-Content "$env:SystemRoot\System32\drivers\etc\hosts" | Where-Object { $_ -notmatch '^\s*#' -and $_.Trim() }
```

```powershell
Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run", "HKLM:\Software\Microsoft\Windows\CurrentVersion\Run"
```

```powershell
icacls "C:\chemin\du\dossier"
```

Retirer le droit d'écriture au groupe Utilisateurs sur un dossier du `PATH`
(le SID `S-1-5-32-545` évite les problèmes de traduction du nom de groupe) :

```powershell
icacls "C:\Outils" /remove:g "*S-1-5-32-545"
```

Chercher les chemins de services non protégés par des guillemets :

```powershell
Get-CimInstance Win32_Service | Where-Object { $_.PathName -notmatch '^"' -and $_.PathName -match ' .*\.exe' } | Select-Object Name, PathName
```

### Vérifier que la détection fonctionne

Le fichier de test **EICAR** (68 octets, totalement inoffensif, standard de
l'industrie) est reconnu par le module. Defender le supprimera probablement
avant même que vous puissiez l'analyser — c'est justement la preuve que la
protection temps réel marche.

---

## 8. Dossiers inaccessibles et élévation

Un dossier que Windows refuse de lire est marqué **« Accès refusé »**, listé dans
le panneau *Dossiers inaccessibles* de la barre latérale, et compté dans la barre
de statut. Le bouton **Relancer en administrateur** redémarre l'application via
une invite UAC.

Équivalent manuel :

```powershell
Start-Process ".\src-tauri\target\release\spacesniffer-rs.exe" -Verb RunAs
```

Vérifier si une session est élevée :

```powershell
([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
```

---

## 9. Dépannage

| Symptôme | Cause | Remède |
|---|---|---|
| `cargo n'est pas reconnu` | PATH non rechargé. | Voir l'encadré en tête de fiche, ou redémarrer le terminal. |
| `link.exe not found` | Build Tools C++ absents. | `winget install Microsoft.VisualStudio.2022.BuildTools` puis cocher « Développement Desktop en C++ ». |
| Erreur SideBySide 14001 au lancement | Un caractère accentué a été introduit dans `src-tauri/app.manifest`. | Le fichier doit rester en **ASCII pur**, commentaires compris. |
| `STATUS_ENTRYPOINT_NOT_FOUND` (0xc0000139) | Dépendance Common-Controls v6 retirée du manifeste. | La rétablir dans `app.manifest`. |
| L'assistant répond « Failed to fetch » | Réglages incomplets. | Bouton **Tester la connexion** dans les réglages : il traduit l'échec réseau en message actionnable. |
| Ollama injoignable | Le service n'est pas lancé. | `ollama serve` dans un terminal séparé. |
| L'analyse de sécurité ne voit pas `HKLM` | Session non élevée. | Relancer en administrateur. |
| Le build échoue après un changement de dépendance | Cache incohérent. | `npm run clean` puis `npm run build`. |

Journaux du serveur de prévisualisation :

```bash
npm run preview
```

Reconstruire complètement après un doute :

```bash
npm run clean
```

```bash
npm install
```

```bash
npm run build
```

---

## 10. Git

```bash
git status
```

```bash
git add -A
```

```bash
git commit -m "Ajout du module de cybersecurite et du selecteur de moteur IA"
```

`src-tauri/target/`, `node_modules/` et `src/vendor/` sont ignorés
(voir `.gitignore`).

---

## 11. Raccourcis clavier de l'application

| Touche | Action |
|---|---|
| `Retour arrière` / `Alt` + `←` | Remonter d'un niveau |
| `Origine` | Revenir à la racine du scan |
| `F5` | Relancer le scan |
| `Échap` | Fermer la modale ouverte, ou arrêter le scan disque |
| Clic droit | Menu contextuel sur une cellule |
| Clic sur un carré gris | Déplie les éléments regroupés du dossier |
