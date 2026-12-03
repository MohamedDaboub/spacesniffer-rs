/**
 * Traduction de l'interface.
 *
 * Trois principes, choisis pour qu'une langue supplémentaire reste un simple
 * fichier à déposer dans `js/i18n/` :
 *
 * 1. **Le français est la référence.** Toute clé absente d'une traduction
 *    retombe dessus au lieu d'afficher un identifiant brut à l'écran.
 * 2. **Le HTML porte les clés**, pas le texte : `data-i18n` (contenu),
 *    `data-i18n-title`, `data-i18n-placeholder`, `data-i18n-aria`. Un changement
 *    de langue se contente donc de repasser sur le DOM.
 * 3. **Les dictionnaires sont importés statiquement.** Un `import()` dynamique
 *    ferait dépendre le démarrage d'une requête réseau dans la webview ; à cette
 *    taille (quelques dizaines de Ko) ça ne vaut pas le risque.
 */

import fr from "./i18n/fr.js";
import en from "./i18n/en.js";
import es from "./i18n/es.js";
import de from "./i18n/de.js";
import it from "./i18n/it.js";
import ar from "./i18n/ar.js";

const DICTS = { fr, en, es, de, it, ar };

/** Langues proposées dans les réglages, dans leur propre langue. */
export const LANGS = [
  { code: "fr", label: "Français" },
  { code: "en", label: "English" },
  { code: "es", label: "Español" },
  { code: "de", label: "Deutsch" },
  { code: "it", label: "Italiano" },
  { code: "ar", label: "العربية" },
];

/** Locale utilisée pour les nombres et les dates. */
const LOCALES = {
  fr: "fr-FR",
  en: "en-US",
  es: "es-ES",
  de: "de-DE",
  it: "it-IT",
  ar: "ar-SA",
};

const STORE_KEY = "spacesniffer.lang";

let current = "fr";
let dict = fr;

/** Langue enregistrée, sinon celle du système, sinon le français. */
export function detect() {
  try {
    const saved = localStorage.getItem(STORE_KEY);
    if (saved && DICTS[saved]) return saved;
  } catch {
    /* mode privé */
  }
  for (const tag of navigator.languages || [navigator.language || ""]) {
    const code = String(tag).slice(0, 2).toLowerCase();
    if (DICTS[code]) return code;
  }
  return "fr";
}

export const lang = () => current;
export const locale = () => LOCALES[current] || "fr-FR";

export function setLang(code, persist = true) {
  if (!DICTS[code]) return false;
  current = code;
  dict = DICTS[code];
  document.documentElement.lang = code;
  document.documentElement.dir = code === "ar" ? "rtl" : "ltr";
  if (persist) {
    try {
      localStorage.setItem(STORE_KEY, code);
    } catch {
      /* mode privé : la langue vaut pour cette session seulement */
    }
  }
  return true;
}

/**
 * Traduit une clé. `params` remplace les jetons `{nom}`.
 * @example t("status.disk", { free: "12 Go", total: "500 Go" })
 */
export function t(key, params = null) {
  let s = dict[key];
  if (s === undefined) s = fr[key];
  if (s === undefined) return key;
  if (!params) return s;
  return s.replace(/\{(\w+)\}/g, (whole, name) =>
    params[name] === undefined ? whole : String(params[name])
  );
}

/**
 * Libellé et explication d'une règle du moteur Rust.
 *
 * Le backend envoie la clé stable (`browser_cache`, `win_sxs`…) **et** son texte
 * français. On traduit par la clé quand on sait le faire, et on garde le texte
 * du backend comme filet : une règle ajoutée côté Rust reste ainsi lisible sans
 * toucher aux cinq dictionnaires.
 */
export function ruleLabel(key, fallback = "") {
  const r = dict.rules?.[key] || fr.rules?.[key];
  return (r && r[0]) || fallback;
}

export function ruleDetail(key, fallback = "") {
  const r = dict.rules?.[key] || fr.rules?.[key];
  return (r && r[1]) || fallback;
}

/** Unités binaires de la langue courante : `o/Ko/Mo…` ou `B/KB/MB…`. */
export const units = () => dict.units || fr.units;

/** Séparateur décimal, pour les tailles formatées à la main. */
export const decimal = () => dict.decimal || fr.decimal;

/**
 * Applique les traductions à un fragment de DOM.
 *
 * Le texte est posé dans un `<span data-i18n>` et jamais sur le bouton lui-même :
 * `icons.hydrate()` injecte l'icône SVG en tête du bouton, et écraser son
 * `textContent` la ferait disparaître au premier changement de langue.
 */
export function apply(root = document) {
  for (const el of root.querySelectorAll("[data-i18n]")) {
    el.textContent = t(el.dataset.i18n);
  }
  for (const el of root.querySelectorAll("[data-i18n-html]")) {
    el.innerHTML = t(el.dataset.i18nHtml);
  }
  for (const el of root.querySelectorAll("[data-i18n-title]")) {
    el.title = t(el.dataset.i18nTitle);
  }
  for (const el of root.querySelectorAll("[data-i18n-placeholder]")) {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  }
  for (const el of root.querySelectorAll("[data-i18n-aria]")) {
    el.setAttribute("aria-label", t(el.dataset.i18nAria));
  }
}
