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

const STORE_KEY = "spacesniffer.assistant";

/**
 * Fournisseurs proposés dans le sélecteur des réglages.
 *
 * `group` pilote les `<optgroup>` : les trois moteurs mis en avant d'abord,
 * les compatibles historiques ensuite. Aucun n'installe quoi que ce soit —
 * Ollama en particulier doit être démarré par l'utilisateur, l'application se
 * contente de s'y connecter.
 */
export const PROVIDERS = {
  gemini: {
    label: "Gemini — Google",
    group: "Moteurs",
    baseUrl: "https://generativelanguage.googleapis.com",
    model: "gemini-2.5-flash",
    needsKey: true,
    note: "Rapide et généreux en quota gratuit. La clé se crée en une minute sur Google AI Studio.",
    docs: "Clé depuis aistudio.google.com/apikey. « Détecter » liste les modèles autorisés par votre clé.",
  },
  deepseek: {
    label: "DeepSeek",
    group: "Moteurs",
    baseUrl: "https://api.deepseek.com",
    model: "deepseek-chat",
    needsKey: true,
    note: "API compatible OpenAI, tarif très bas. « deepseek-chat » suffit largement ici.",
    docs: "Clé au format sk-… depuis platform.deepseek.com.",
  },
  ollama: {
    label: "Ollama — modèle local",
    group: "Moteurs",
    baseUrl: "http://localhost:11434",
    model: "llama3.2",
    needsKey: false,
    note: "Rien ne sort de la machine. À vous de lancer « ollama serve » puis « ollama pull llama3.2 » : l'application ne l'installe pas.",
    docs: "Modèles conseillés : llama3.2, qwen2.5:7b, mistral-nemo.",
  },
  anthropic: {
    label: "Anthropic — Claude",
    group: "Autres services compatibles",
    baseUrl: "https://api.anthropic.com",
    model: "claude-sonnet-5",
    needsKey: true,
    note: "La clé est stockée en clair dans le profil local de l'application, comme n'importe quel réglage.",
    docs: "Clé au format sk-ant-…",
  },
  openai: {
    label: "OpenAI ou compatible",
    group: "Autres services compatibles",
    baseUrl: "https://api.openai.com",
    model: "gpt-4o-mini",
    needsKey: true,
    note: "Compatible avec tout serveur exposant /v1/chat/completions (LM Studio, vLLM, Groq, OpenRouter…).",
    docs: "Pour LM Studio : http://localhost:1234",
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
- "confidence" est un entier de 0 à 100. "reasons" contient 2 à 4 arguments courts.
- "title" fait 8 mots maximum, "summary" 2 phrases maximum. Écris en français, sans jargon inutile.`;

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
      title: "Réponse libre du modèle",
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
    throw new Error("Assistant non configuré — ouvrez les réglages pour choisir un modèle.");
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
    system: SYSTEM,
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
