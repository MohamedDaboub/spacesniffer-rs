/** Français — dictionnaire de référence : toute clé manquante ailleurs retombe ici. */

export default {
  units: ["o", "Ko", "Mo", "Go", "To", "Po"],
  decimal: ",",

  /* ── Barre d'outils ── */
  "ui.pathPlaceholder": "C:\\ — chemin du dossier à analyser",
  "ui.pathAria": "Chemin à analyser",
  "ui.scan": "Analyser",
  "ui.stop": "Arrêter",
  "ui.searchPlaceholder": "Rechercher un fichier…",
  "ui.searchAria": "Rechercher",
  "ui.securityBtn": "Analyse de sécurité (antivirus & problèmes)",
  "ui.settingsBtn": "Réglages — langue, affichage, assistant IA",

  /* ── Fil d'Ariane ── */
  "ui.up": "Remonter d'un niveau (Retour arrière)",
  "ui.home": "Revenir à la racine du scan",
  "ui.dirsOnly": "Dossiers seuls",
  "ui.dirsOnlyTitle": "Masquer les fichiers, ne montrer que les dossiers",
  "ui.levels": "Niveaux",
  "ui.levelsTitle": "Profondeur d'imbrication affichée",
  "ui.rescan": "Relancer l'analyse (F5)",
  "ui.searchClear": "Effacer la recherche",
  "ui.inspector": "Inspecteur",
  "ui.sidebarToggle": "Afficher / masquer le panneau droit",
  "ui.sidebarMore": "Agrandir le panneau (plus d'informations)",
  "ui.sidebarLess": "Réduire le panneau (vue compacte)",
  "ui.sidebarHide": "Fermer le panneau",
  "ui.sidebarResize": "Glisser pour redimensionner le panneau",
  "details.exactBytes": "Octets exacts",
  "details.ruleId": "Identifiant de règle",
  "details.copy": "Copier le chemin",
  "legend.filterHint": "Cliquer pour filtrer",
  "legend.filterClear": "Tout afficher",

  /* ── Accueil ── */
  "welcome.title": "Où est passé votre espace disque ?",
  "welcome.lead":
    "Choisissez un volume : chaque fichier devient un rectangle proportionnel à sa taille, coloré selon le risque qu'il y a à le supprimer.",
  "welcome.noDrives": "Aucun volume détecté — saisissez un chemin dans la barre du haut.",
  "welcome.free": "{free} libres sur {total}",

  /* ── Scan ── */
  "scan.title": "Analyse en cours…",
  "scan.titleLive": "Analyse en cours — la carte se remplit",
  "scan.files": "fichiers",
  "scan.dirs": "dossiers",
  "scan.bytes": "cumulés",
  "scan.stop": "Arrêter l'analyse",
  "scan.liveHint": "La carte s'affine à chaque instantané. Elle sera navigable dès la fin.",
  "error.title": "Analyse impossible",
  "error.back": "Retour",

  /* ── Détails ── */
  "details.title": "Détails",
  "details.empty": "Survolez ou cliquez un rectangle pour voir les informations du fichier.",
  "details.open": "Ouvrir",
  "details.reveal": "Explorateur",
  "details.trash": "Corbeille",
  "details.size": "Taille",
  "details.type": "Type",
  "details.dir": "Dossier",
  "details.file": "Fichier",
  "details.content": "Contenu",
  "details.fileCount": "{n} fichiers",
  "details.shareParent": "Part du parent",
  "details.shareScan": "Part du scan",
  "details.modified": "Modifié",

  /* ── Assistant ── */
  "ai.title": "Assistant",
  "ai.settingsLink": "réglages",
  "ai.empty": "Sélectionnez un élément, puis demandez si vous pouvez le supprimer.",
  "ai.placeholder": "Poser une autre question…",
  "ai.aria": "Question à l'assistant",
  "ai.send": "Envoyer",
  "ai.loading": "Analyse en cours…",
  "ai.notConfigured":
    "Aucun modèle configuré. Ouvrez les réglages pour brancher Ollama (local), Open WebUI ou une clé API.",
  "ai.notReady": "Assistant non configuré — ouvrez les réglages pour choisir un modèle.",
  "ai.prompt1": "Puis-je supprimer ceci ?",
  "ai.prompt2": "À quoi ça sert ?",
  "ai.prompt3": "Comment libérer cet espace ?",
  "ai.todo": "À faire",
  "ai.safer": "Méthode plus sûre",
  "ai.freeform": "Réponse libre du modèle",
  "ai.meta":
    "{question} — réponse de {model} ({provider}). Un modèle peut se tromper : le verdict du moteur de règles reste la référence.",
  // Consigne ajoutée à l'invite système : le modèle doit répondre dans la langue
  // de l'interface, pas dans celle du prompt.
  "ai.answerLang": "Écris en français, sans jargon inutile.",
  "verdict.safe": "Suppression sans risque",
  "verdict.caution": "Supprimable, avec une contrepartie",
  "verdict.danger": "À ne pas supprimer",
  "verdict.unknown": "Impossible de trancher",

  /* ── Dossiers inaccessibles ── */
  "locked.title": "Dossiers inaccessibles",
  "locked.leadSome":
    "Windows a refusé la lecture de {n} dossier(s) ici. Leur contenu n'est pas mesuré : ils comptent pour 0 octet dans la carte.",
  "locked.leadNone": "Aucun dossier bloqué dans cette vue — {n} sur l'ensemble du scan.",
  "locked.blocked": "bloqué",
  "locked.elevate": "Relancer en administrateur",
  "locked.confirm":
    "Redémarrer SpaceSniffer RS avec les droits administrateur ?\n\nWindows affichera sa demande d'autorisation (UAC). Le scan en cours sera perdu et devra être relancé, mais les dossiers protégés seront alors mesurables.",

  /* ── Légende ── */
  "legend.title": "Code couleur",
  "legend.danger": "Système critique",
  "legend.dangerDesc": "Windows, System32, WinSxS, pilotes, .dll, .sys — ne pas toucher",
  "legend.caution": "Programmes & données",
  "legend.cautionDesc":
    "Program Files, AppData\\Roaming, jeux, .exe — désinstaller proprement",
  "legend.safe": "Temporaires & caches",
  "legend.safeDesc": "Temp, caches navigateur, node_modules, logs — suppression sans risque",
  "legend.neutral": "Fichiers standards",
  "legend.neutralDesc": "Documents, médias, code source — à votre appréciation",

  /* ── Liste latérale ── */
  "list.largest": "Plus gros fichiers",
  "list.results": "Résultats — {n}",
  "list.emptyZone": "Aucun fichier dans cette zone.",
  "list.noMatch": "Aucune correspondance.",

  /* ── Barre de statut ── */
  "status.noScan": "Aucun scan",
  "status.analyzed": "{size} analysés",
  "status.counts": "{files} fichiers · {dirs} dossiers · {time}",
  "status.errors": "{n} erreurs de lecture",
  "status.denied": "{n} dossiers bloqués",
  "status.disk": "{free} libres / {total}",

  /* ── Carte & infobulle ── */
  "map.aria": "Carte proportionnelle de l'espace disque",
  "map.aggregate": "… {n} éléments plus petits",
  "map.lumped": "({n} fichiers)",
  "map.lumpedLabel": "Fichiers masqués par « Dossiers seuls »",
  "tip.grouped": "Éléments regroupés",
  "tip.weight": "Poids cumulé",
  "tip.share": "Part de la vue",
  "tip.files": "Fichiers",
  "tip.rule": "Règle",
  "tip.hintFilter": "Masqués par « Dossiers seuls »",
  "tip.hintOpen": "Cliquez pour afficher le détail",
  "tip.hintTooSmall": "Trop petits pour être dessinés un par un",

  /* ── Menu contextuel ── */
  "ctx.ask": "Demander à l'assistant",
  "ctx.zoom": "Zoomer dans ce dossier",
  "ctx.open": "Ouvrir",
  "ctx.reveal": "Afficher dans l'explorateur",
  "ctx.copy": "Copier le chemin",
  "ctx.trash": "Mettre à la corbeille…",

  /* ── Messages ── */
  "toast.pickFolder": "Indiquez un dossier à analyser.",
  "toast.demo": "Mode démo : arborescence simulée (le backend Rust n'est pas chargé).",
  "toast.copied": "Chemin copié.",
  "toast.copyFailed": "Copie impossible.",
  "toast.uncheckDirsOnly": "Décochez « Dossiers seuls » pour revoir ces fichiers.",
  "toast.tooSmall":
    "{n} éléments trop petits pour être dessinés — voyez « Plus gros fichiers » ou zoomez dans le dossier.",
  "toast.expanded":
    "Vue détaillée : {n} élément(s) auparavant regroupé(s) sont maintenant affichés.",
  "toast.trashed": "{size} déplacés vers la corbeille.",
  "toast.synced": "Carte mise à jour : {n} élément(s) supprimé(s) ({size} libérés).",
  "trash.confirm": "Envoyer à la corbeille :\n{path}\n({size}){warn}",
  "trash.warnDanger":
    "\n\n⚠ Cet élément est classé « système critique ». Le supprimer peut rendre Windows instable.",
  "trash.warnCaution":
    "\n\n⚠ Cet élément appartient à un programme installé. Préférez une désinstallation propre.",

  /* ── Réglages ── */
  "set.title": "Réglages",
  "set.close": "Fermer",
  "set.save": "Enregistrer",
  "set.tabDisplay": "Affichage",
  "set.tabScan": "Analyse",
  "set.depthLabel": "Profondeur par défaut",
  "set.depthNote": "Nombre de niveaux d'imbrication affichés à l'ouverture d'un scan.",
  "set.dirsOnlyDefault": "Afficher uniquement les dossiers par défaut",
  "set.animations": "Animations de zoom fluides",
  "set.threadsLabel": "Parallélisme du disque",
  "set.threadsAuto": "Automatique (recommandé)",
  "set.threadsEco": "Économe (4 threads)",
  "set.threadsFast": "Rapide (8 threads)",
  "set.threadsTurbo": "Turbo (16 threads — SSD NVMe)",
  "set.threadsNote": "Plus de threads accélèrent les SSD NVMe ; « Économe » soulage les disques durs mécaniques.",
  "set.fastScan": "Mode rapide (ignorer la sonde des dossiers bloqués)",
  "set.fastScanNote": "Évite une seconde passe sur les dossiers vides : nettement plus rapide sur C:\\.",
  "set.skipHidden": "Ignorer les fichiers et dossiers cachés",
  "set.excludesLabel": "Dossiers exclus du scan",
  "set.excludesNote": "Noms séparés par des virgules (ex. node_modules, .git). Les dossiers exclus ne sont pas parcourus.",
  "set.savedScan": "Paramètres d'analyse enregistrés.",
  "set.tabAssistant": "Assistant IA",
  "set.langLabel": "Langue de l'interface",
  "set.langNote":
    "Appliquée immédiatement, sans redémarrage. Les libellés du moteur de règles suivent également.",
  "set.modeLabel": "Affichage pendant l'analyse",
  "set.modeNote":
    "Sur un disque entier, l'exploration dure plusieurs minutes : ce réglage décide si vous la regardez se faire ou si vous attendez le résultat.",
  "set.modeLive": "Progressif — la carte se dessine pendant l'analyse",
  "set.modeLiveDesc":
    "Comme le SpaceSniffer d'origine : les rectangles apparaissent et grandissent au fil de l'exploration. Un peu plus de travail pour la machine, et les tailles affichées restent provisoires jusqu'à la fin.",
  "set.modeFinal": "Différé — tout s'affiche d'un coup à la fin",
  "set.modeFinalDesc":
    "L'analyse tourne derrière un écran de progression, puis la carte complète apparaît en une fois. Le scan est légèrement plus rapide et rien ne bouge sous vos yeux.",
  "set.aiLead":
    "L'assistant reçoit la fiche technique de l'élément sélectionné — chemin, taille, contenu réel, verdict du moteur de règles — et répond dans la langue de l'interface.",
  "set.provider": "Moteur d'intelligence artificielle",
  "set.url": "Adresse du service",
  "set.model": "Modèle",
  "set.detect": "Détecter",
  "set.key": "Clé API",
  "set.keyPlaceholder": "sk-…",
  "set.keyNote":
    "Conservée en local, dans le stockage de l'application. Jamais envoyée ailleurs qu'au service choisi.",
  "set.keyOptionalNote":
    "Facultative en local. Indispensable si votre serveur est derrière une authentification (proxy, Open WebUI, Cloudflare Access).",
  "set.test": "Tester la connexion",
  "set.modelHintKey": "Saisissez un identifiant de modèle, ou cliquez sur Détecter.",
  "set.modelHintLocal": "« Détecter » liste les modèles disponibles sur ce service.",
  "set.statusQuery": "Interrogation du service…",
  "set.statusNoModel": "Le service répond mais ne déclare aucun modèle.",
  "set.statusDetected": "{n} modèle(s) détecté(s).",
  "set.statusIncomplete":
    "Renseignez au minimum une adresse, un modèle et — si nécessaire — une clé.",
  "set.statusTesting": "Envoi d'une requête de test…",
  "set.statusOk": "Connexion établie. Réponse : « {reply} »",
  "set.savedDisplay": "Réglages d'affichage enregistrés.",
  "set.savedReady": "Assistant prêt : {model} ({provider}).",
  "set.savedPartial": "Réglages enregistrés, mais la configuration de l'assistant est incomplète.",

  /* ── Fournisseurs IA ── */
  "prov.gemini.note":
    "Rapide et généreux en quota gratuit. La clé se crée en une minute sur Google AI Studio.",
  "prov.gemini.docs":
    "Clé depuis aistudio.google.com/apikey. « Détecter » liste les modèles autorisés par votre clé.",
  "prov.deepseek.note":
    "API compatible OpenAI, tarif très bas. « deepseek-chat » suffit largement ici.",
  "prov.deepseek.docs": "Clé au format sk-… depuis platform.deepseek.com.",
  "prov.ollama.note":
    "Rien ne sort de la machine. À vous de lancer « ollama serve » puis « ollama pull llama3.2 » : l'application ne l'installe pas.",
  "prov.ollama.docs":
    "Modèles conseillés : llama3.2, qwen2.5:7b, mistral-nemo. Si votre Ollama est sur un serveur distant protégé, indiquez son adresse et sa clé.",
  "prov.openwebui.note":
    "Pour un Ollama installé sur un serveur et exposé par Open WebUI : l'application parle à l'interface, qui relaie vers le modèle.",
  "prov.openwebui.docs":
    "Adresse de l'instance (port 3000 par défaut). Clé personnelle depuis Paramètres > Compte > Clés API dans Open WebUI.",
  "prov.anthropic.note":
    "La clé est stockée en clair dans le profil local de l'application, comme n'importe quel réglage.",
  "prov.anthropic.docs": "Clé au format sk-ant-…",
  "prov.openai.note":
    "Compatible avec tout serveur exposant /v1/chat/completions (LM Studio, vLLM, Groq, OpenRouter…).",
  "prov.openai.docs": "Pour LM Studio : http://localhost:1234 — la clé y est facultative.",
  "prov.group.engines": "Moteurs",
  "prov.group.self": "Serveur auto-hébergé",
  "prov.group.other": "Autres services compatibles",

  /* ── Analyse de sécurité ── */
  "sec.title": "Analyse de sécurité",
  "sec.lead":
    "Trois moteurs complémentaires : l'état et le moteur natif de <b>Windows Defender</b>, des <b>heuristiques</b> qui repèrent ce qu'une signature ne voit pas (double extension, exécutable déguisé, nom retourné), et un audit de <b>configuration</b> — protection temps réel, pare-feu, fichier <code>hosts</code>, démarrage automatique, permissions. Lectures seules : rien n'est supprimé ni modifié.",
  "sec.full": "Analyser tout le PC",
  "sec.pathPlaceholder": "Chemin du dossier à analyser",
  "sec.pathAria": "Dossier à analyser",
  "sec.pathBtn": "Analyser ce dossier",
  "sec.stop": "Stop",
  "sec.optDefender": "Moteur Windows Defender",
  "sec.optDefenderTitle": "Pilote MpCmdRun.exe, le moteur d'analyse de Windows Defender",
  "sec.optDeep": "Approfondie (très longue)",
  "sec.optDeepTitle": "Analyse complète au lieu d'une analyse rapide — plusieurs heures",
  "sec.optSystem": "Contrôles système",
  "sec.optSystemTitle": "Registre, pare-feu, hosts, permissions du PATH, chemins de services",
  "sec.prep": "Préparation…",
  "sec.loadingState": "Lecture de l'état de la protection…",
  "sec.stateUnavailable": "État de Windows Defender indisponible.",
  "sec.realtime": "Protection temps réel",
  "sec.tamper": "Protection anti-falsification",
  "sec.signatures": "Signatures",
  "sec.signaturesUnknown": "inconnues",
  "sec.lastQuick": "Dernière analyse rapide",
  "sec.firewallOff": "Pare-feu désactivé",
  "sec.on": "activée",
  "sec.off": "désactivée",
  "sec.offLoud": "DÉSACTIVÉE",
  "sec.unknown": "inconnu",
  "sec.days": "{n} j",
  "sec.pillActive": "protection active",
  "sec.pillInactive": "protection inactive",
  "sec.pillPartial": "état partiel",
  "sec.riskZones": "Zones à risque du système",
  "sec.stopping": "Arrêt en cours…",
  "sec.running": "Analyse…",
  "sec.step": "étape {step}/{steps} · {n} fichiers",
  "sec.pickFolder": "Indiquez le dossier à analyser.",
  "sec.busyClose": "Analyse en cours — utilisez « Stop » pour l'interrompre.",
  "sec.critical": "Critique",
  "sec.high": "Élevé",
  "sec.medium": "Moyen",
  "sec.low": "Faible",
  "sec.info": "Info",
  "sec.all": "Tout",
  "sec.emptyCat": "Aucun constat dans cette catégorie.",
  "sec.whatToDo": "Que faire",
  "sec.control": "Contrôle : {label} ({key})",
  "sec.reveal": "Explorateur",
  "sec.copyPath": "Copier le chemin",
  "sec.cancelledTitle": "Analyse interrompue",
  "sec.cancelledDesc": "Les résultats ci-dessous sont partiels.",
  "sec.cleanTitle": "Rien à signaler",
  "sec.cleanDesc": "Aucune anomalie détectée sur le périmètre analysé.",
  "sec.foundTitle": "{n} constat(s)",
  "sec.badDesc": "Au moins un point demande une action immédiate.",
  "sec.warnDesc": "Rien de critique, mais des points à durcir.",
  "sec.meta": "{files} fichiers parcourus · {hashes} empreintes calculées · {time}",
  "sec.admin": "droits administrateur",
  "sec.userRights": "droits utilisateur",
  "sec.scope": "Périmètre : {targets}",
  "sec.notesTitle": "Portée de l'analyse",
  "sec.langNote":
    "Les constats ci-dessous sont rédigés en français : ils proviennent du moteur d'analyse et ne sont pas encore traduits.",

  /* ── Catégories ── */
  "cat.danger": "Système critique",
  "cat.caution": "Programme",
  "cat.safe": "Temporaire / cache",
  "cat.neutral": "Fichier standard",

  /**
   * Règles du moteur Rust, indexées par leur clé stable : [libellé, explication].
   * Les textes français sont ceux de `src-tauri/src/rules.rs` — ils sont repris
   * ici pour que les cinq langues aient exactement la même source.
   */
  rules: {
    win_root: [
      "Dossier Windows",
      "Le cœur du système d'exploitation. Rien ne se supprime ici à la main : passez par le Nettoyage de disque ou l'Assistant Stockage.",
    ],
    win_system32: [
      "System32 / SysWOW64",
      "Bibliothèques et exécutables du système. Supprimer un seul fichier ici peut empêcher Windows de démarrer.",
    ],
    win_sxs: [
      "WinSxS — magasin de composants",
      "Contient toutes les versions des composants Windows, y compris celles qui permettent de désinstaller une mise à jour. Sa taille affichée est trompeuse : la plupart des fichiers sont des liens durs déjà comptés ailleurs. Se nettoie uniquement via « DISM /Cleanup-Image /StartComponentCleanup ».",
    ],
    win_boot: [
      "Fichiers de démarrage",
      "Chargeur d'amorçage et configuration UEFI/BIOS. Sans eux la machine ne démarre plus du tout.",
    ],
    win_drivers: [
      "Pilotes matériels",
      "Pilotes de périphériques et leur magasin (DriverStore). La désinstallation passe par le Gestionnaire de périphériques, jamais par une suppression de fichier.",
    ],
    win_registry: [
      "Ruches du registre",
      "Base de registre de Windows ou du profil utilisateur. Un fichier corrompu ici et la session ne s'ouvre plus.",
    ],
    win_servicing: [
      "Servicing / GAC",
      "Infrastructure de mise à jour et cache d'assemblys .NET. Géré exclusivement par Windows Update.",
    ],
    win_fonts: [
      "Polices système",
      "Polices installées. Retirer les polices système casse l'affichage de l'interface.",
    ],
    win_installer: [
      "Windows\\Installer",
      "Souvent plusieurs gigaoctets, et pourtant intouchable : ces caches MSI sont nécessaires pour réparer, mettre à jour ou désinstaller les logiciels. Les supprimer casse définitivement les désinstalleurs.",
    ],
    win_recovery: [
      "Récupération / points de restauration",
      "Environnement de récupération et clichés instantanés. C'est votre filet de sécurité : videz-le depuis Protection du système, pas à la main.",
    ],
    win_efi: [
      "Partition système EFI",
      "Partition d'amorçage UEFI. Toute modification manuelle rend le système non amorçable.",
    ],
    swapfile: [
      "Mémoire virtuelle / veille prolongée",
      "pagefile.sys, hiberfil.sys, swapfile.sys : gérés par Windows et verrouillés en permanence. Pour récupérer cet espace, réduisez le fichier d'échange ou désactivez la veille prolongée (« powercfg /h off »).",
    ],
    ext_system: [
      "Composant système",
      "Bibliothèque, pilote ou module exécutable dont dépend un logiciel ou Windows lui-même.",
    ],
    security: [
      "Sécurité / antivirus",
      "Définitions et moteur de protection. Les supprimer laisse la machine sans défense (et Windows les rétablira aussitôt).",
    ],
    access_denied: [
      "Accès refusé",
      "Windows a refusé la lecture de ce dossier : son contenu n'a pas pu être mesuré et la taille affichée (0 octet) est donc fausse. C'est le cas normal de « System Volume Information », « $Recycle.Bin » d'un autre utilisateur ou des profils voisins. Relancez l'analyse en administrateur pour le mesurer, ou ouvrez-le depuis l'explorateur.",
    ],
    program_files: [
      "Programme installé",
      "Appartient à un logiciel installé. Passez par « Applications et fonctionnalités » : une suppression manuelle laisse le programme à moitié installé et son désinstalleur cassé.",
    ],
    programdata: [
      "Données de programme",
      "Données partagées entre utilisateurs (licences, bases, configurations). Supprimer peut réinitialiser ou désactiver le logiciel.",
    ],
    windowsapps: [
      "Applications du Microsoft Store",
      "Applications du Store, protégées par des permissions strictes. Désinstallez-les depuis Paramètres > Applications.",
    ],
    appdata_roaming: [
      "Profil d'application",
      "Réglages, comptes et données locales de vos applications — pas un cache. Supprimer, c'est perdre la configuration (et parfois les données) du logiciel.",
    ],
    package_cache: [
      "Cache d'installeurs",
      "Copies des installeurs conservées pour la réparation et la mise à jour. Supprimable en dernier recours, mais les réparations demanderont alors le média d'origine.",
    ],
    game_library: [
      "Bibliothèque de jeux",
      "Jeux installés — souvent le plus gros poste du disque. Désinstallez depuis le launcher (Steam, Epic…) pour garder les sauvegardes.",
    ],
    vm_image: [
      "Image de machine virtuelle / conteneur",
      "Disque virtuel (VM, WSL, Docker). Énorme et supprimable, mais c'est tout le contenu de la machine virtuelle qui part avec.",
    ],
    mail_store: [
      "Archive de messagerie",
      "Boîte aux lettres locale (Outlook .pst/.ost). Contient vos courriers : à archiver, pas à supprimer.",
    ],
    ext_executable: [
      "Exécutable ou installeur",
      "Programme ou paquet d'installation. Sans risque système, mais vous perdez le logiciel ou la possibilité de le réinstaller hors ligne.",
    ],
    sync_cloud: [
      "Dossier synchronisé",
      "Synchronisé avec un cloud (OneDrive, Dropbox, Google Drive) : une suppression locale se propage à tous vos appareils.",
    ],
    temp_dir: [
      "Dossier temporaire",
      "Fichiers de travail que les applications oublient de nettoyer. Se vide sans risque, machine au repos.",
    ],
    browser_cache: [
      "Cache de navigateur",
      "Pages et images mises en cache. La suppression ne touche ni aux mots de passe ni à l'historique : les sites seront simplement un peu plus lents au premier chargement.",
    ],
    shader_cache: [
      "Cache de shaders / GPU",
      "Shaders précompilés par le pilote graphique ou le moteur de jeu. Régénérés automatiquement, au prix de quelques saccades la première fois.",
    ],
    pkg_cache: [
      "Cache de gestionnaire de paquets",
      "Archives téléchargées par npm, pip, cargo, NuGet, Gradle… Retéléchargées à la demande. Souvent plusieurs gigaoctets récupérables immédiatement.",
    ],
    build_output: [
      "Artefacts de compilation",
      "Sortie de build régénérable par une simple recompilation (target, build, dist, obj…). Le plus gros gisement d'espace d'une machine de développement.",
    ],
    node_modules: [
      "Dépendances node_modules",
      "Reconstruit intégralement par « npm install ». Des milliers de petits fichiers pour une valeur nulle une fois le projet inactif.",
    ],
    logs: [
      "Journaux",
      "Traces d'exécution. Utiles pour diagnostiquer un incident récent, inutiles passé quelques jours.",
    ],
    crash_dump: [
      "Rapport de plantage",
      "Vidage mémoire produit lors d'un crash — plusieurs centaines de Mo pièce. Ne sert qu'à un diagnostic sur le moment.",
    ],
    win_update_cache: [
      "Cache de Windows Update",
      "Paquets de mise à jour déjà installés, conservés pour la distribution sur le réseau local. Windows les recréera si besoin.",
    ],
    prefetch: [
      "Prefetch / SuperFetch",
      "Statistiques de démarrage des applications. Se vide sans danger : Windows le reconstruit en quelques lancements.",
    ],
    recycle_bin: [
      "Corbeille",
      "Fichiers déjà supprimés qui occupent encore le disque. Videz la corbeille pour récupérer l'espace pour de bon.",
    ],
    windows_old: [
      "Ancienne installation de Windows",
      "Copie de l'installation précédente conservée après une mise à niveau. Souvent 15 à 30 Go. À supprimer via le Nettoyage de disque (« Installations précédentes de Windows ») — mais vous perdez le retour arrière.",
    ],
    thumbnails: [
      "Miniatures et icônes",
      "Vignettes de l'explorateur. Reconstruites à la volée à la prochaine ouverture des dossiers.",
    ],
    setup_logs: [
      "Journaux d'installation Windows",
      "Traces des mises à niveau (Panther, inf, DISM). Sans usage une fois l'installation réussie.",
    ],
    error_report: [
      "Rapports d'erreur Windows",
      "File d'attente WER en attente d'envoi à Microsoft. Sans intérêt local.",
    ],
    download_cache: [
      "Téléchargement interrompu",
      "Fichier partiel laissé par un téléchargement abandonné. Inutilisable en l'état.",
    ],
    temp_file: [
      "Fichier temporaire",
      "Fichier de travail (.tmp, .temp) laissé derrière par une application.",
    ],
    backup_file: [
      "Copie de sauvegarde automatique",
      "Doublon (.bak, .old) créé avant modification. À conserver seulement si l'original a été perdu.",
    ],
    office_lock: [
      "Fichier de verrouillage Office",
      "Fichier fantôme (~$…) laissé par un document Office fermé brutalement.",
    ],
    user_data: [
      "Données personnelles",
      "Vos documents. Rien ne les régénérera : vérifiez qu'une sauvegarde existe avant de toucher à quoi que ce soit ici.",
    ],
    downloads: [
      "Téléchargements",
      "Le fourre-tout classique. Presque toujours récupérable en retéléchargeant, mais jetez-y un œil avant : on y oublie des choses importantes.",
    ],
    media: [
      "Photo, vidéo ou audio",
      "Fichier multimédia. Poids lourd typique d'un disque personnel — à trier ou à déplacer sur un disque externe.",
    ],
    document: ["Document", "Document bureautique ou PDF."],
    archive: [
      "Archive ou image disque",
      "Archive (.zip, .7z) ou image (.iso). Souvent un doublon compressé de données déjà extraites ailleurs.",
    ],
    source_code: [
      "Code source",
      "Fichier de code. Léger, et normalement versionné dans un dépôt Git.",
    ],
    folder: [
      "Dossier",
      "Dossier sans caractéristique particulière : c'est son contenu qui compte.",
    ],
    file: [
      "Fichier standard",
      "Aucune règle ne s'applique — à vous de juger, ou demandez à l'assistant.",
    ],
    aggregate: ["Regroupement", "Éléments trop petits pour être dessinés individuellement."],
  },
};
