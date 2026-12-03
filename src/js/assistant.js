/**
 * Assistant « puis-je supprimer ça ? ».
 *
 * Tout ce qui est configuration vit ici, côté frontend : fournisseur, URL,
 * modèle et clé API sont saisis dans le panneau Réglages et conservés en
 * `localStorage`. Seul l'appel HTTP est relayé par Rust (`ai_ask`), parce
 * qu'Ollama ne renvoie pas d'en-têtes CORS pour l'origine de la webview — voir
 * le commentaire en tête de `src-tauri/src/ai.rs`.
 */

import { api } from "./api.js";
import * as fmt from "./format.js";
import { t } from "./i18n.js";

const STORE_KEY = "spacesniffer.assistant";

/**
 * Fournisseurs proposés dans le sélecteur des réglages.
 *
 * `groupKey` pilote les `<optgroup>` : les moteurs mis en avant d'abord, le
 * serveur auto-hébergé ensuite, les compatibles historiques en dernier. Aucun
 * n'installe quoi que ce soit — Ollama en particulier doit être démarré par
 * l'utilisateur, l'application se contente de s'y connecter.
 *
 * Deux drapeaux distincts pour la clé :
 *   - `needsKey`     : sans elle, la configuration est invalide (services payants).
 *   - `optionalKey`  : le champ reste affiché, mais vide est légitime. C'est le
 *     cas d'un Ollama exposé derrière un proxy authentifié ou d'un LM Studio
 *     local — ils acceptent un `Bearer` sans jamais l'exiger.
 */
export const PROVIDERS = {
  gemini: {
    label: "Google Gemini",
    groupKey: "prov.group.engines",
    baseUrl: "https://generativelanguage.googleapis.com",
    model: "gemini-2.5-flash",
    needsKey: true,
    noteKey: "prov.gemini.note",
    docsKey: "prov.gemini.docs",
  },
  deepseek: {
    label: "DeepSeek",
    groupKey: "prov.group.engines",
    baseUrl: "https://api.deepseek.com",
    model: "deepseek-chat",
    needsKey: true,
    noteKey: "prov.deepseek.note",
    docsKey: "prov.deepseek.docs",
  },
  ollama: {
    label: "Ollama",
    groupKey: "prov.group.self",
    baseUrl: "http://localhost:11434",
    model: "llama3.2",
    needsKey: false,
    optionalKey: true,
    noteKey: "prov.ollama.note",
    docsKey: "prov.ollama.docs",
  },
  // Beaucoup d'utilisateurs n'exposent pas Ollama directement : ils installent
  // Open WebUI devant, et n'ont donc qu'une adresse d'interface et une clé
  // personnelle. C'est cette configuration-là que cette entrée couvre.
  openwebui: {
    label: "Open WebUI",
    groupKey: "prov.group.self",
    baseUrl: "http://localhost:3000",
    model: "llama3.2:latest",
    needsKey: true,
    noteKey: "prov.openwebui.note",
    docsKey: "prov.openwebui.docs",
  },
  anthropic: {
    label: "Anthropic Claude",
    groupKey: "prov.group.other",
    baseUrl: "https://api.anthropic.com",
    model: "claude-sonnet-5",
    needsKey: true,
    noteKey: "prov.anthropic.note",
    docsKey: "prov.anthropic.docs",
  },
  openai: {
    label: "OpenAI / compatible",
    groupKey: "prov.group.other",
    baseUrl: "https://api.openai.com",
    model: "gpt-4o-mini",
    needsKey: false,
    optionalKey: true,
    noteKey: "prov.openai.note",
    docsKey: "prov.openai.docs",
  },
};

const DEFAULTS = {
  provider: "ollama",
  baseUrl: PROVIDERS.ollama.baseUrl,
  model: PROVIDERS.ollama.model,
  apiKey: "",
};

export function loadSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORE_KEY) || "{}") };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(s));
  } catch {
    /* mode privé : on continue sans persistance */
  }
}

/** Le fournisseur est-il utilisable en l'état ? */
export function isReady(s = loadSettings()) {
  const p = PROVIDERS[s.provider];
  if (!p) return false;
  if (!s.model.trim() || !s.baseUrl.trim()) return false;
  return !p.needsKey || Boolean(s.apiKey.trim());
}

/* ────────────────────────────────── Invite ────────────────────────────────── */

const SYSTEM = `Tu es un expert Windows spécialisé dans le nettoyage d'espace disque.
On te donne la fiche d'un fichier ou d'un dossier, produite par un analyseur qui a déjà appliqué ses propres règles de sécurité. Ton rôle est de dire à l'utilisateur s'il peut le supprimer.

Réponds EXCLUSIVEMENT par un objet JSON valide, sans texte avant ni après, sans bloc de code, à ce format exact :
{"verdict":"safe|caution|danger|unknown","confidence":0,"title":"","summary":"","reasons":[""],"recommendation":"","alternative":""}

Signification des verdicts :
- "safe"    : suppression sans conséquence, l'élément se régénère ou ne sert plus.
- "caution" : supprimable, mais quelque chose est perdu (réglages, jeu, sauvegarde, données personnelles).
- "danger"  : ne pas supprimer, risque pour le système ou pour un logiciel installé.
- "unknown" : les informations fournies ne permettent pas de trancher.

Consignes impératives :
- Ne recommande JAMAIS de supprimer manuellement un composant système, un pilote, une ruche de registre, un fichier verrouillé par Windows, ou le contenu de WinSxS et Windows\\Installer.
- Quand une méthode officielle existe (désinstalleur, Nettoyage de disque, Assistant Stockage, launcher de jeu, « npm cache clean »…), mets-la dans "alternative" et préfère-la.
- Appuie-toi sur le chemin réel, le nom, la taille et le contenu listé. N'invente pas ce que tu ne vois pas.
- Chaque fois que tu désignes un emplacement, écris son chemin Windows ABSOLU et entoure-le d'accents graves, par exemple \`C:\\Users\\Nom\\AppData\\Local\\Temp\`. L'application les transforme en liens : un clic ouvre l'explorateur dessus. N'écris entre accents graves que des chemins réels, tirés de la fiche technique — pas d'exemple générique, pas de nom d'utilisateur inventé (utilise \`%USERPROFILE%\` ou \`%LOCALAPPDATA%\` si tu ne connais pas le nom).
- "confidence" est un entier de 0 à 100. "reasons" contient 2 à 4 arguments courts.
- "title" fait 8 mots maximum, "summary" 2 phrases maximum.
`;

/**
 * L'invite système reste en français — c'est une consigne technique, et les
 * modèles la suivent quelle que soit la langue. Seule la **langue de la
 * réponse** doit varier : elle est imposée ici, d'après l'interface.
 */
const system = () => `${SYSTEM}- ${t("ai.answerLang")}`;

/** Met la fiche technique en forme pour le modèle. */
function describe(ctx) {
  const lines = [
    `Chemin        : ${ctx.path}`,
    `Type          : ${ctx.kind}`,
    `Taille        : ${ctx.sizeHuman} (${fmt.percent(ctx.percentOfScan)} du volume analysé)`,
  ];
  if (ctx.kind === "dossier") lines.push(`Contenu       : ${fmt.count(ctx.files)} fichiers`);
  if (ctx.modified) lines.push(`Modifié le    : ${ctx.modified}`);
  lines.push(
    `Emplacement   : ${ctx.parents.join(" > ") || "racine du scan"}`,
    ``,
    `Verdict de l'analyseur : ${ctx.ruleLabel} (catégorie « ${ctx.category} », règle « ${ctx.rule} »)`,
    `Justification : ${ctx.ruleDetail}`
  );
  if (ctx.children?.length) {
    lines.push(``, `Plus gros éléments à l'intérieur :`);
    for (const c of ctx.children) {
      lines.push(`  - ${c.isDir ? "[dossier]" : "[fichier]"} ${c.name} — ${c.sizeHuman} (${c.ruleLabel})`);
    }
  }
  if (ctx.extensions?.length) {
    const ext = ctx.extensions.map(([e, s]) => `${e} ${fmt.bytes(s)}`).join(", ");
    lines.push(``, `Répartition par extension${ctx.partial ? " (échantillon)" : ""} : ${ext}`);
  }
  return lines.join("\n");
}

/** Isole l'objet JSON dans une réponse potentiellement bavarde. */
function extractJson(text) {
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

const VERDICTS = new Set(["safe", "caution", "danger", "unknown"]);

function normalize(parsed, raw) {
  if (!parsed) {
    // Le modèle a répondu en prose : on l'affiche telle quelle plutôt que d'échouer.
    return {
      verdict: "unknown",
      confidence: null,
      title: t("ai.freeform"),
      summary: raw.trim().slice(0, 900),
      reasons: [],
      recommendation: "",
      alternative: "",
      freeform: true,
    };
  }
  const verdict = VERDICTS.has(parsed.verdict) ? parsed.verdict : "unknown";
  const conf = Number(parsed.confidence);
  return {
    verdict,
    confidence: Number.isFinite(conf) ? Math.max(0, Math.min(100, Math.round(conf))) : null,
    title: String(parsed.title || "").slice(0, 120),
    summary: String(parsed.summary || "").slice(0, 900),
    reasons: Array.isArray(parsed.reasons)
      ? parsed.reasons.filter(Boolean).map((r) => String(r).slice(0, 300)).slice(0, 5)
      : [],
    recommendation: String(parsed.recommendation || "").slice(0, 400),
    alternative: String(parsed.alternative || "").slice(0, 400),
    freeform: false,
  };
}

/**
 * Pose une question à propos d'un nœud.
 * @param {number} id       identifiant du nœud dans l'arbre Rust
 * @param {string} question question de l'utilisateur
 * @param {Array}  history  échanges précédents [{question, answer}]
 */
export async function ask(id, question, history = []) {
  const settings = loadSettings();
  if (!isReady(settings)) {
    throw new Error(t("ai.notReady"));
  }
  const backend = await api();
  const ctx = await backend.aiContext(id);

  const parts = [`Question de l'utilisateur : « ${question} »`, ``, `Fiche technique :`, describe(ctx)];
  if (history.length) {
    parts.push(``, `Échanges précédents :`);
    for (const h of history.slice(-3)) {
      parts.push(`  Q: ${h.question}`, `  R: ${h.summary}`);
    }
  }

  const raw = await backend.aiAsk({
    provider: settings.provider,
    baseUrl: settings.baseUrl,
    model: settings.model,
    apiKey: settings.apiKey,
    system: system(),
    prompt: parts.join("\n"),
    maxTokens: 800,
  });

  return { ...normalize(extractJson(raw), raw), context: ctx };
}

/** Modèles disponibles chez le fournisseur configuré. */
export async function listModels(settings = loadSettings()) {
  const backend = await api();
  return backend.aiModels(settings.provider, settings.baseUrl, settings.apiKey);
}
