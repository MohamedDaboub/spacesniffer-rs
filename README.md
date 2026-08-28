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
| **Moteur « safe to delete »** | ~60 règles **nommées** : pas seulement une couleur, mais « Cache de navigateur », « WinSxS — magasin de composants », « Dépendances node_modules »… chacune avec son explication. |
| **Assistant IA** | Ollama en local, Claude ou tout serveur compatible OpenAI. Il reçoit la fiche réelle de l'élément (chemin, contenu, verdict du moteur) et répond « puis-je supprimer ça ? ». |
| **Zoom paresseux** | L'arbre complet reste côté Rust ; le frontend ne reçoit qu'une vue élaguée et redemande le détail à chaque zoom. Un `C:\` d'1 M de fichiers reste fluide. |
| **Actions** | Ouvrir, afficher dans l'explorateur, copier le chemin, envoyer à la corbeille (réversible). |
| **Recherche** | Par sous-chaîne sur tout l'arbre scanné, triée par taille. |
| **Mode sombre** | Interface unique, épurée, animations `cubic-in-out` de 560 ms. |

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
│     ├─ icons.js            Jeu d'icônes SVG maison (grille 24, currentColor)
│     ├─ api.js              Pont IPC — bascule sur mock.js hors Tauri
│     ├─ mock.js             Backend de démonstration
│     └─ format.js           Formatage FR (octets, nombres, pourcentages)
└─ src-tauri/
   ├─ src/
   │  ├─ main.rs             Point d'entrée
   │  ├─ lib.rs              Commandes Tauri + état applicatif
   │  ├─ scanner.rs          Scan jwalk parallèle, arena, vues élaguées
   │  ├─ rules.rs            Moteur « safe to delete » (~60 règles nommées)
   │  ├─ ai.rs               Relais vers Ollama / Anthropic / OpenAI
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

Bouton ⚙ dans la barre du haut, ou « réglages » dans le panneau Assistant.

| Fournisseur | Adresse par défaut | Clé |
|---|---|---|
| **Ollama** (local, rien ne sort de la machine) | `http://localhost:11434` | — |
| **Anthropic** | `https://api.anthropic.com` | `sk-ant-…` |
| **OpenAI ou compatible** (LM Studio, vLLM, Groq, OpenRouter…) | `https://api.openai.com` | `sk-…` |

Pour Ollama :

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

## Raccourcis

| Touche | Action |
|---|---|
| `Retour arrière` / `Alt` + `←` | remonter d'un niveau |
| `Origine` | revenir à la racine du scan |
| `F5` | relancer le scan |
| `Échap` | fermer le menu / arrêter le scan |
| Clic droit | menu contextuel sur une cellule |

---

## Notes

- La suppression passe **toujours** par la corbeille (crate `trash`), jamais par un
  effacement définitif, et une confirmation rappelle la catégorie de l'élément.
- Les dossiers inaccessibles (permissions) sont comptés et affichés dans la barre de
  statut plutôt que de faire échouer le scan.
- Les jonctions NTFS sont ignorées : `C:\Documents and Settings` ne fait pas exploser
  le total.
- `src-tauri/app.manifest` doit rester **en ASCII pur**, y compris dans ses commentaires :
  le compilateur de ressources embarque les octets tels quels et le moindre caractère
  accentué fait refuser le manifeste au démarrage (erreur SideBySide 14001). La
  dépendance Common-Controls v6 est également obligatoire, sinon le processus meurt
  avec `STATUS_ENTRYPOINT_NOT_FOUND`.

## Licence

MIT.
