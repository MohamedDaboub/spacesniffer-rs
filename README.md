# SpaceSniffer RS

Clone moderne de **SpaceSniffer** : un analyseur d'espace disque de bureau, natif et léger.
Scan parallèle en **Rust**, visualisation en **treemap squarifiée D3.js**, coloration
automatique selon le risque qu'il y a à supprimer chaque fichier.

![Rust](https://img.shields.io/badge/backend-Rust%20%2B%20jwalk-orange) ![Tauri](https://img.shields.io/badge/shell-Tauri%202-24C8DB) ![D3](https://img.shields.io/badge/frontend-D3.js%20v7-F9A03C)

---

## Ce que ça fait

| | |
|---|---|
| **Treemap interactive** | Chaque fichier / dossier est un rectangle proportionnel à sa taille. Clic = zoom animé, survol = infobulle (nom, taille, chemin, part de la vue). |
| **Deux modes d'affichage** | **Progressif** — la carte se dessine pendant l'exploration, comme le SpaceSniffer d'origine — ou **différé**, tout apparaît d'un coup à la fin. Réglages ▸ Affichage. |
| **Six langues** | Français, anglais, espagnol, allemand, italien et arabe (RTL). Interface *et* moteur de règles, changement instantané sans redémarrage. |
| **Moteur « safe to delete »** | ~60 règles **nommées** : pas seulement une couleur, mais « Cache de navigateur », « WinSxS — magasin de composants », « Dépendances node_modules »… chacune avec son explication. |
| **Assistant IA** | Sélecteur de moteur : **Gemini**, **DeepSeek**, **Ollama** (local ou serveur distant), **Open WebUI**, plus Anthropic et OpenAI. Il reçoit la fiche réelle de l'élément (chemin, contenu, verdict du moteur) et répond « puis-je supprimer ça ? » dans la langue de l'interface. |
| **Module Cybersécurité** | Analyse complète du PC ou d'un dossier, interruptible : état et moteur natif de Windows Defender, heuristiques de fichiers (double extension, exécutable déguisé, nom retourné), audit de configuration (pare-feu, `hosts`, démarrage automatique, permissions du `PATH`, chemins de services). |
| **Zoom paresseux** | L'arbre complet reste côté Rust ; le frontend ne reçoit qu'une vue élaguée et redemande le détail à chaque zoom. Un `C:\` d'1 M de fichiers reste fluide. |
| **Actions** | Ouvrir, afficher dans l'explorateur, copier le chemin, envoyer à la corbeille (réversible). |
| **Recherche** | Par sous-chaîne sur tout l'arbre scanné, triée par taille. |
| **Mode sombre** | Interface unique, épurée, animations `cubic-in-out` de 560 ms. |

---

> **Toutes les commandes du projet** — build, tests, lint, Ollama, `MpCmdRun.exe`,
> dépannage — sont rassemblées dans [`COMMANDES.md`](COMMANDES.md).

---

## Démarrage rapide

### 1. Prérequis

| Outil | Pourquoi | Installation |
|---|---|---|
| **Node.js ≥ 18** | vendoring de D3, CLI Tauri | déjà installé |
| **Rust ≥ 1.77** | backend | `winget install Rustlang.Rustup` |
| **Visual Studio Build Tools** (charge de travail *Développement Desktop en C++*) | éditeur de liens MSVC | `winget install Microsoft.VisualStudio.2022.BuildTools` |
| **WebView2** | moteur de rendu | déjà présent sur Windows 11 |

### 2. Installation

```bash
npm install
```

(`postinstall` copie automatiquement `d3.min.js` dans `src/vendor/`.)

### 3. Lancer

```bash
npm run dev
```

Première compilation : quelques minutes (≈ 400 crates). Ensuite c'est instantané.

### 4. Construire l'exécutable

```bash
npm run build
```

Le `.exe` et l'installeur MSI/NSIS atterrissent dans `src-tauri/target/release/`.

### Aperçu de l'UI sans Rust

```bash
npm run preview
```

Sert `src/` sur <http://localhost:5173> avec un **backend simulé** (`src/js/mock.js`) :
arborescence Windows crédible de ~53 000 fichiers, mêmes règles de couleurs, mêmes
formats de données. Pratique pour itérer sur le design sans recompiler.

---

## Architecture

```
16_spacesniffer/
├─ src/                      Frontend — aucun bundler, servi tel quel par Tauri
│  ├─ index.html
│  ├─ styles.css             Thème sombre, variables CSS
│  ├─ vendor/d3.min.js       Copié depuis node_modules (aucun CDN : CSP stricte)
│  └─ js/
│     ├─ app.js              Orchestration : scan, navigation, panneaux, actions
│     ├─ treemap.js          Composant D3 : layout squarifié + zoom animé
│     ├─ assistant.js        Réglages IA, invite, contrat JSON, stockage local
│     ├─ security.js         Panneau d'analyse de sécurité (flux temps réel)
│     ├─ icons.js            Jeu d'icônes SVG maison (grille 24, currentColor)
│     ├─ api.js              Pont IPC — bascule sur mock.js hors Tauri
│     ├─ mock.js             Backend de démonstration
│     ├─ i18n.js             Traduction : chargement, `t()`, application au DOM
│     ├─ i18n/               Un fichier par langue (fr, en, es, de, it)
│     └─ format.js           Formatage localisé (octets, nombres, pourcentages)
└─ src-tauri/
   ├─ src/
   │  ├─ main.rs             Point d'entrée
   │  ├─ lib.rs              Commandes Tauri + état applicatif
   │  ├─ scanner.rs          Scan jwalk parallèle, arena, vues élaguées
   │  ├─ rules.rs            Moteur « safe to delete » (~60 règles nommées)
   │  ├─ ai.rs               Relais vers Gemini / DeepSeek / Ollama / Anthropic / OpenAI
   │  ├─ security.rs         Analyse de sécurité : Defender, heuristiques, configuration
   │  └─ model.rs            Types partagés et sérialisation
   ├─ app.manifest          Manifeste Windows : PerMonitorV2 + chemins longs
   ├─ build.rs
   ├─ tauri.conf.json
   └─ capabilities/default.json
```

### Mesures réelles

Builds **debug**, SSD NVMe :

| Cible | Fichiers / dossiers | Volume | Durée |
|---|---|---|---|
| `Desktop\projet` | 944 359 / 162 589 | 59,1 Go | 26,4 s (≈ 36 000 fichiers/s) |
| `AppData\Local` | 642 550 / 117 680 | 107 Go | 51,1 s |

Mémoire du processus Rust : **264 Mo** pour 1,1 M de nœuds, soit ≈ 240 octets par
nœud (nom, index du parent, liste d'enfants, taille, date, règle).

Le build `--release` est nettement plus rapide : le profil `dev` ne compile les
dépendances qu'en `opt-level = 2` et le crate lui-même sans optimisation.

### Le scan

`jwalk` parcourt l'arborescence sur un pool **rayon** ; le `process_read_dir` sert à
deux choses : filtrer les points de reparse (jonctions, liens symboliques — sinon on
compterait deux fois les mêmes octets, voire on boucherait) et lire les métadonnées
**en parallèle** plutôt qu'une par une dans le consommateur.

Les entrées arrivent en ordre DFS, parent avant enfants. On les empile dans une *arena*
`Vec<Node>` avec une `HashMap<PathBuf, u32>` pour retrouver l'index du parent en O(1).
Comme un enfant a forcément un index supérieur à son parent, le cumul des tailles se
fait en **une seule passe inversée** :

```rust
for i in (1..nodes.len()).rev() {
    nodes[parent].size += nodes[i].size;
}
```

Aucun chemin complet n'est stocké : ils sont reconstruits à la demande en remontant les
parents, ce qui divise la mémoire par ~5 sur un disque système.

### Le mode progressif

En mode **différé**, cette passe inversée finale suffit. En mode **progressif**,
elle arrive trop tard : la carte doit être juste *pendant* le scan. Les tailles
sont donc remontées au fil de l'eau, une dizaine d'incréments par fichier au lieu
d'une passe unique à la fin — et la passe inversée est alors sautée, sinon tout
serait compté deux fois. Le test `le_mode_progressif_totalise_comme_le_mode_classique`
compare les deux arbres nœud par nœud : sans lui, une double comptabilisation ne
se verrait pas à l'écran, les tailles seraient simplement « trop grandes ».

Toutes les 700 ms, `scan` construit une vue allégée de l'arbre partiel (4 niveaux,
3 500 nœuds) et l'émet en `scan://snapshot`. Le frontend la redessine sans fondu —
un fondu de 280 ms enchaîné trois fois par seconde ferait clignoter la carte en
permanence. Pendant ce temps la treemap est **inerte** : les identifiants de nœuds
ne deviennent interrogeables qu'une fois l'arbre déposé côté Rust, à la fin du scan.

### L'élagage

Envoyer un million de nœuds en JSON tue la webview — littéralement, la fenêtre
disparaît. `build_view` ne descend donc que de 5 niveaux et, pour chaque dossier,
ne détaille que les 80 plus gros enfants, en regroupant le reste dans un
pseudo-nœud « … N éléments plus petits ». Les rectangles ainsi masqués font de
toute façon moins d'un pixel. Au zoom, le frontend rappelle `get_node(id)`.

Deux garde-fous, appris à la dure sur un `AppData\Local` de 640 000 fichiers :

- Le plancher « on garde toujours N enfants même minuscules » **fond de moitié à
  chaque niveau**. Constant, il se multiplie : 12⁵ ≈ 250 000 nœuds promis, chacun
  avec son chemin complet, soit des dizaines de Mo de JSON.
- Un **budget global** de 12 000 nœuds plafonne la vue quoi qu'il arrive. La
  treemap n'en dessine jamais plus de 4 000.

Le test `la_vue_reste_sous_le_plafond_sur_un_arbre_dense` construit un arbre de
262 000 nœuds tous non vides et vérifie les deux — c'est le genre de bug qui ne
se voit pas sur un petit dossier de test.

**Le regroupement est cliquable.** Un pseudo-nœud « … N éléments plus petits »
porte l'identifiant du dossier dont il masque le contenu (`parentId`). Le clic
appelle `expand_node`, qui renvoie la vue **complète** de ce dossier — un seul
niveau, mais tous les enfants, sans seuil de taille. Sans ce chaînon le carré
gris était dessiné, absorbait le clic et ne faisait rien : un cul-de-sac visuel
au milieu de la carte.

### Les dossiers refusés par Windows

`jwalk` avale silencieusement les `PermissionDenied` : le dossier apparaît dans
l'arbre, mais sans enfant et avec une taille nulle. Il finissait donc dans le
regroupement, c'est-à-dire nulle part.

On ne peut pas trancher pendant le walk — à ce moment-là on ignore encore si le
dossier aura des enfants. `scanner::mark_denied` fait donc une passe finale : une
seule `read_dir` par dossier vide (plafonnée à 60 000, négligeable devant le
scan), qui distingue un dossier réellement vide d'un dossier interdit. Les
seconds reçoivent la règle `access_denied`, remontent dans le panneau **Dossiers
inaccessibles**, sont comptés dans la barre de statut, et déclenchent la
proposition de relance en administrateur — seule façon de les mesurer vraiment.

### Le zoom animé

Impossible d'interpoler rectangle par rectangle : la hiérarchie change complètement
entre deux vues. On superpose donc deux calques `<g>` avec des transformations
exactement inverses — l'ancien se dilate jusqu'à ce que la cellule cliquée remplisse
l'écran, le nouveau part de cette même cellule et revient à l'identité. L'œil suit une
continuité parfaite pour ~15 lignes de code.

---

## Le moteur de règles

Chaque nœud ne reçoit pas une couleur mais une **règle nommée** — un
`&'static Rule` de 8 octets partagé par tous les nœuds qu'elle vise, portant une
clé stable, un libellé et une explication. L'interface peut donc afficher
« Cache de navigateur — ni mots de passe ni historique, juste des pages en
cache » plutôt qu'un vague « fichier temporaire », et l'assistant reçoit ce
verdict local comme point de départ.

La règle dépend du **contexte** (celle héritée du parent) *et* de l'**identité**
(chemin pour un dossier, nom/extension pour un fichier).

> **Règle d'or : ce qui vit dans un dossier jetable est jetable.**
> Un `.dll` dans `C:\Windows\Temp` est vert, pas rouge — et il hérite du libellé
> du parent. Sans ça, la carte devient une mer de faux positifs alarmants et
> plus personne ne la lit.

Ordre d'évaluation — le premier qui matche gagne :

| # | Dossiers | Fichiers |
|---|---|---|
| 1 | parent 🟢 → hérite | parent 🟢 → hérite |
| 2 | chemin jetable explicite (`\Windows\Temp`…) → 🟢 | nom/extension jetable → 🟢 |
| 3 | nom universel (`cache`, `node_modules`, `Documents`…) | parent 🔴 → hérite |
| 4 | nom réservé au système (`system32`, `fonts`, `drivers`) | extension système → 🔴 |
| 5 | chemin système puis chemin programme | extension exécutable / VM / mail → 🟠 |
| 6 | racine de volume (`C:\Windows`, `D:\Recovery`) | parent 🟠 → hérite |
| 7 | parent ≠ 🔵 → hérite | extension connue → 🔵 (média, document, code…) |
| 8 | 🔵 | 🔵 |

Deux garde-fous méritent d'être signalés :

- Une règle ne **dégrade** jamais un contexte plus critique (`overrides()`), sauf
  si elle est verte : `C:\Windows\Temp` bat `C:\Windows`, mais un dossier
  quelconque sous `System32` reste rouge.
- Les noms comme `fonts`, `drivers`, `boot` ou `installer` sont parfaitement
  banals dans un projet. Ils ne déclenchent la règle système que **sous
  `\Windows\`** ou dans un contexte déjà critique — sinon le dossier `fonts/`
  d'un site web virerait au rouge.

Quelques cas que le moteur traite explicitement, et qui piègent la plupart des
nettoyeurs :

| Emplacement | Verdict | Pourquoi |
|---|---|---|
| `C:\Windows\WinSxS` | 🔴 | Taille trompeuse (liens durs déjà comptés ailleurs), se nettoie via `DISM` uniquement. |
| `C:\Windows\Installer` | 🔴 | Plusieurs Go, mais le supprimer casse définitivement les désinstalleurs. |
| `pagefile.sys` / `hiberfil.sys` | 🔴 | Verrouillés ; s'ajustent via `powercfg /h off` ou les paramètres de mémoire virtuelle. |
| `ProgramData\Package Cache` | 🟠 | Supprimable, mais les réparations réclameront le média d'origine. |
| `AppData\Roaming` | 🟠 | Ce n'est **pas** un cache : réglages et comptes des applications. |
| `Windows.old`, `$Windows.~BT` | 🟢 | 15 à 30 Go, mais on perd le retour arrière. |
| `node_modules`, `target\debug` | 🟢 | Le plus gros gisement d'une machine de dev, régénérable. |

Les tables sont en tête de [`rules.rs`](src-tauri/src/rules.rs) — les modifier ne
demande aucun autre changement. Tests : `cd src-tauri && cargo test`.

---

## L'assistant IA

Bouton 🧠 dans la barre du haut, ou « réglages » dans le panneau Assistant. Le
moteur se choisit dans un menu déroulant :

| Fournisseur | Adresse par défaut | Modèle par défaut | Clé |
|---|---|---|---|
| **Google Gemini** | `https://generativelanguage.googleapis.com` | `gemini-2.5-flash` | requise — [AI Studio](https://aistudio.google.com/apikey) |
| **DeepSeek** | `https://api.deepseek.com` | `deepseek-chat` | requise — `sk-…` |
| **Ollama** (local ou serveur distant) | `http://localhost:11434` | `llama3.2` | **facultative** |
| **Open WebUI** (Ollama derrière un serveur) | `http://localhost:3000` | `llama3.2:latest` | requise |
| **Anthropic Claude** | `https://api.anthropic.com` | `claude-sonnet-5` | requise — `sk-ant-…` |
| **OpenAI / compatible** (LM Studio, vLLM, Groq, OpenRouter…) | `https://api.openai.com` | `gpt-4o-mini` | **facultative** |

La clé Gemini part dans l'en-tête `x-goog-api-key` et **non** dans le paramètre
`?key=` : une clé placée dans une URL finit dans les journaux de tous les
intermédiaires. DeepSeek partage le chemin `/v1/chat/completions` d'OpenAI.

### Ollama sur un serveur

Un Ollama local n'authentifie rien. Dès qu'il est **hébergé** — derrière Nginx,
Caddy, Cloudflare Access, ou exposé par Open WebUI — il attend un jeton `Bearer`.
D'où deux entrées et une clé *facultative* plutôt qu'absente :

- **Ollama** avec une adresse distante et une clé : l'application parle
  directement à l'API Ollama (`/api/chat`, `/api/tags`) et ajoute
  `Authorization: Bearer …` seulement si le champ est rempli. C'est le cas d'un
  Ollama derrière un proxy qui exige un jeton.
- **Open WebUI** : beaucoup d'installations n'exposent pas Ollama du tout, mais
  l'interface web posée devant. L'application vise alors ses points d'entrée
  compatibles OpenAI (`/api/chat/completions`, `/api/models`) avec la clé
  personnelle de l'utilisateur — *Paramètres ▸ Compte ▸ Clés API* dans Open WebUI.
  « Détecter » y liste tous les modèles servis par l'instance, y compris ceux
  relayés vers d'autres fournisseurs.

**Ollama n'est pas installé par l'application** : elle se contente de s'y
connecter. À vous de le démarrer :

```bash
ollama serve
```

```bash
ollama pull llama3.2
```

Puis « Détecter » liste les modèles installés et « Tester la connexion » valide
le tout.

**Ce que l'assistant reçoit.** Pas seulement un nom de fichier : la commande
`ai_context` construit côté Rust une fiche que le frontend seul ne pourrait pas
produire — chemin complet, taille, date, verdict et justification du moteur de
règles, les 15 plus gros éléments du dossier, et la répartition par extension du
sous-arbre (plafonnée à 40 000 nœuds pour ne pas parcourir un `node_modules`
entier juste pour écrire une invite).

**Le contrat de réponse.** Le modèle doit répondre en JSON strict
(`verdict`, `confidence`, `title`, `summary`, `reasons`, `recommendation`,
`alternative`). S'il part en prose malgré tout, la réponse est affichée telle
quelle plutôt que de casser l'interface. L'invite lui interdit explicitement de
conseiller la suppression manuelle d'un composant système et lui demande de
privilégier la méthode officielle quand elle existe.

**Où vivent la clé et les réglages.** Dans le frontend, en `localStorage`
(`spacesniffer.assistant`), saisis dans le panneau Réglages. Seul l'appel HTTP
est relayé par Rust, pour trois raisons concrètes :

- Ollama ne renvoie aucun en-tête CORS pour l'origine de la webview : un `fetch`
  direct échoue tant qu'on n'a pas bricolé la variable `OLLAMA_ORIGINS` de
  l'utilisateur. Depuis Rust, ça marche du premier coup.
- La CSP de l'application reste stricte au lieu d'autoriser `https:` en grand.
- Les échecs réseau deviennent des messages actionnables plutôt que des
  « Failed to fetch » opaques.

---

## Le module Cybersécurité

Bouton **bouclier** dans la barre du haut. Deux entrées — **Analyser tout le PC**
et **Analyser ce dossier** — et un bouton **Stop** actif du début à la fin.

**Aucun de ces trois moteurs ne suffit seul**, c'est pourquoi ils sont tous là :

| Moteur | Ce qu'il apporte | Ce qui lui échappe |
|---|---|---|
| **Windows Defender** (`MpCmdRun.exe`, `Get-Mp*`) | Signatures à jour, accès noyau, moteur signé. Inutile de réécrire un antivirus quand la machine en a déjà un. | Une anomalie de *forme* qui n'a pas encore de signature. |
| **Heuristiques de fichiers** | `facture.pdf.exe`, nom retourné par un caractère RLO (U+202E), PE déguisé en `.jpg`, exécutable caché dans un dossier de démarrage, empreinte SHA-256 connue. | Le code déjà connu et déjà bloqué. |
| **Audit de configuration** | Protection temps réel ou pare-feu désactivés, `hosts` détourné, clé `Run` pointant vers `%TEMP%`, dossier du `PATH` inscriptible, chemin de service sans guillemets. | Les fichiers eux-mêmes. |

**Ce que « tout le PC » veut dire.** Les heuristiques ne hachent pas chaque octet
du disque — ce serait des heures pour un résultat que Defender produit mieux.
Elles ciblent les emplacements par lesquels un code hostile arrive et se
maintient : `%TEMP%`, `%APPDATA%`, `Downloads`, `Desktop`, `Public`,
`ProgramData`, `Windows\Temp`, `Windows\Tasks`. Le reste du volume est couvert
par le moteur Defender, lancé en parallèle si la case est cochée. Le rapport
affiche systématiquement son périmètre et ses limites dans la section *Portée de
l'analyse* : un rapport qui ne dit pas ce qu'il n'a pas regardé est un rapport
qui ment.

**L'annulation.** Un `Arc<AtomicBool>` sert de jeton, relu à chaque entrée du
walk, entre chaque contrôle, et dans la boucle d'attente des processus fils. Un
`MpCmdRun.exe` en cours est explicitement `kill()` — sinon « Stop » laisserait
une analyse antivirus tourner en arrière-plan pendant des minutes. Les tubes de
sortie sont drainés par deux fils dédiés : sans ça, un processus bavard remplit
le tampon du tube et se bloque avant qu'on puisse le tuer.

**Le module ne modifie rien.** Lectures seules, à une exception documentée : la
détection des dossiers du `PATH` inscriptibles se fait par **sonde d'écriture**
(un fichier au nom unique, créé puis supprimé immédiatement) plutôt qu'en lisant
les ACL. Les noms de groupes affichés par `icacls` sont traduits — « Utilisateurs »,
« Tout le monde » — et une comparaison de chaînes serait fausse dès qu'on change
la langue du système. La sonde, elle, répond exactement à la question posée.

Chaque constat porte une gravité, le contrôle qui l'a produit, la preuve brute
(ligne de `hosts`, valeur de registre, sortie d'`icacls`) et **quoi faire** —
avec la méthode officielle quand elle existe.

---

## Raccourcis

| Touche | Action |
|---|---|
| `Retour arrière` / `Alt` + `←` | remonter d'un niveau |
| `Origine` | revenir à la racine du scan |
| `F5` | relancer le scan |
| `Échap` | fermer le menu / arrêter le scan |
| Clic droit | menu contextuel sur une cellule |

---

---

## Les langues

Cinq dictionnaires dans `src/js/i18n/`, un par langue, **importés statiquement** :
un `import()` dynamique ferait dépendre le démarrage d'une requête dans la
webview, ce qui ne vaut pas le risque pour quelques dizaines de Ko. Le français
est la référence — toute clé absente d'une traduction y retombe plutôt que
d'afficher un identifiant brut.

Le HTML porte des **clés** (`data-i18n`, `data-i18n-title`,
`data-i18n-placeholder`, `data-i18n-aria`, `data-i18n-html`) et non du texte : un
changement de langue repasse simplement sur le DOM. Le texte des boutons vit dans
un `<span>` dédié, parce que `icons.hydrate()` injecte l'icône SVG en tête du
bouton et qu'écraser son `textContent` la ferait disparaître.

Les ~60 règles du moteur Rust sont traduites **par leur clé stable**
(`browser_cache`, `win_sxs`…), avec le texte français du backend en filet : une
règle ajoutée côté Rust reste lisible sans toucher aux cinq dictionnaires. Les
unités suivent la langue (`Ko`/`Mo` en français, `KB`/`MB` ailleurs), ainsi que le
séparateur décimal et le groupement des milliers. L'assistant IA reçoit la
consigne de répondre dans la langue de l'interface.

Ajouter une langue = déposer un fichier dans `src/js/i18n/` et ajouter une ligne
à `LANGS` dans `i18n.js`.

**Ce qui reste en français** : les constats du module de sécurité, rédigés à
l'exécution par `security.rs` avec leurs détails dynamiques. Le panneau l'annonce
explicitement au lieu de laisser croire à un bug d'affichage.

---

## Notes

- La suppression passe **toujours** par la corbeille (crate `trash`), jamais par un
  effacement définitif, et une confirmation rappelle la catégorie de l'élément.
- Les dossiers inaccessibles (permissions) sont identifiés nommément, listés dans le
  panneau latéral et comptés dans la barre de statut, plutôt que de faire échouer le
  scan ou de disparaître dans un regroupement.
- La relance en administrateur passe par `Start-Process -Verb RunAs` : c'est Windows
  qui affiche l'invite UAC, et l'utilisateur garde le dernier mot.
- Les jonctions NTFS sont ignorées : `C:\Documents and Settings` ne fait pas exploser
  le total.
- `src-tauri/app.manifest` doit rester **en ASCII pur**, y compris dans ses commentaires :
  le compilateur de ressources embarque les octets tels quels et le moindre caractère
  accentué fait refuser le manifeste au démarrage (erreur SideBySide 14001). La
  dépendance Common-Controls v6 est également obligatoire, sinon le processus meurt
  avec `STATUS_ENTRYPOINT_NOT_FOUND`.

## Licence

[MIT](LICENSE).
