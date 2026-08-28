/**
 * Jeu d'icônes vectorielles maison.
 *
 * Toutes sur une grille 24×24, tracé de 1,6 px, extrémités arrondies, couleur
 * héritée via `currentColor` : elles s'accordent donc automatiquement au thème
 * et aux couleurs de catégorie sans variante à maintenir.
 */

const P = {
  // ─── Navigation ───
  up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  home: '<path d="M4 11.5 12 4l8 7.5"/><path d="M6 10.5V20h12v-9.5"/><path d="M10 20v-5h4v5"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-1.6 5.6"/><path d="M20 5v6h-6"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  play: '<path d="M8 5.5v13l10-6.5z"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  settings:
    '<path d="M4 7h10M18 7h2M4 12h2M10 12h10M4 17h8M16 17h4"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="14" cy="17" r="2"/>',

  // ─── Objets ───
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  file: '<path d="M14 3v5h5"/><path d="M19 8v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7z"/>',
  disk: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.5"/><path d="M17.5 7.5 13.8 11"/>',
  external: '<path d="M14 5h5v5"/><path d="M19 5l-8 8"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>',
  trash: '<path d="M4 7h16"/><path d="M9 7V5h6v2"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2"/>',

  // ─── Catégories ───
  shield: '<path d="M12 3.5 5 6.2v5.4c0 4.3 2.9 7.6 7 8.9 4.1-1.3 7-4.6 7-8.9V6.2z"/><path d="M12 8.5v4"/><circle cx="12" cy="15.6" r=".9" fill="currentColor" stroke="none"/>',
  box: '<path d="m12 3 8 4.2v9.6L12 21l-8-4.2V7.2z"/><path d="m4 7.2 8 4.3 8-4.3"/><path d="M12 11.5V21"/>',
  broom: '<path d="M14 4.5 9.5 9"/><path d="m8 7.5 4.2 4.2"/><path d="M11.5 10.7 5.7 16.5a2.4 2.4 0 0 0 0 3.4l.4.4 8.6-8.6z"/><path d="M17 4v2.5M20 7h-2.5M19.5 11.5 18 10"/>',
  document: '<path d="M14 3v5h5"/><path d="M19 8v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7z"/><path d="M9 13h6M9 17h4"/>',

  // ─── Assistant ───
  sparkles:
    '<path d="M12 3.5 13.6 8 18 9.6 13.6 11.2 12 15.7 10.4 11.2 6 9.6 10.4 8z"/><path d="M18.5 15.5l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7z"/><path d="M5.5 15l.5 1.4 1.4.5-1.4.5-.5 1.4-.5-1.4L3.6 17l1.4-.5z"/>',
  send: '<path d="M20 4 3.5 10.8l6.6 2.1 2.1 6.6z"/><path d="M20 4l-9.9 8.9"/>',
  brain:
    '<path d="M9.5 5.5A2.5 2.5 0 0 0 7 8a2.5 2.5 0 0 0-1.5 4.5A2.5 2.5 0 0 0 7 17a2.5 2.5 0 0 0 2.5 2.5V5.5z"/><path d="M14.5 5.5A2.5 2.5 0 0 1 17 8a2.5 2.5 0 0 1 1.5 4.5A2.5 2.5 0 0 1 17 17a2.5 2.5 0 0 1-2.5 2.5V5.5z"/><path d="M12 4v16"/>',
  check: '<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12.2 2.4 2.4 4.6-5"/>',
  warn: '<path d="M12 4.5 3.8 18.5h16.4z"/><path d="M12 10v4"/><circle cx="12" cy="16.4" r=".9" fill="currentColor" stroke="none"/>',
  danger: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5"/><circle cx="12" cy="16" r=".9" fill="currentColor" stroke="none"/>',
  question: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.5a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .9-1 1.6v.4"/><circle cx="12" cy="16.4" r=".9" fill="currentColor" stroke="none"/>',
  spinner: '<path d="M12 3.5v3.2" opacity=".95"/><path d="M12 17.3v3.2" opacity=".3"/><path d="M20.5 12h-3.2" opacity=".55"/><path d="M6.7 12H3.5" opacity=".8"/><path d="m18 6-2.3 2.3" opacity=".7"/><path d="M8.3 15.7 6 18" opacity=".35"/><path d="m18 18-2.3-2.3" opacity=".45"/><path d="M8.3 8.3 6 6" opacity=".9"/>',
};

/** Marque de l'application : une mini-treemap aux quatre couleurs du moteur. */
export const BRAND_MARK = `
<svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
  <rect width="32" height="32" rx="7" fill="#0a0e16"/>
  <rect x="3.5" y="3.5" width="14" height="14" rx="1.5" fill="var(--c-neutral)"/>
  <rect x="19" y="3.5" width="9.5" height="7.5" rx="1.5" fill="var(--c-danger)"/>
  <rect x="19" y="12.5" width="9.5" height="5" rx="1.5" fill="var(--c-caution)"/>
  <rect x="3.5" y="19" width="7.5" height="9.5" rx="1.5" fill="var(--c-safe)"/>
  <rect x="12.5" y="19" width="16" height="9.5" rx="1.5" fill="var(--c-neutral)" opacity=".78"/>
</svg>`;

/**
 * @param {string} name  clé dans le jeu d'icônes
 * @param {number} size  côté en pixels
 * @param {string} extra classes CSS additionnelles
 */
export function icon(name, size = 16, extra = "") {
  const body = P[name];
  if (!body) return "";
  return `<svg class="ic ${extra}" width="${size}" height="${size}" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"
    stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

/** Icône associée à une catégorie du moteur de règles. */
export const CATEGORY_ICON = {
  danger: "shield",
  caution: "box",
  safe: "broom",
  neutral: "document",
};

/** Icône associée à un verdict de l'assistant. */
export const VERDICT_ICON = {
  safe: "check",
  caution: "warn",
  danger: "danger",
  unknown: "question",
};

/** Remplit tous les `[data-icon]` d'un conteneur (les boutons du HTML statique). */
export function hydrate(root = document) {
  for (const el of root.querySelectorAll("[data-icon]")) {
    const size = Number(el.dataset.iconSize || 16);
    el.insertAdjacentHTML("afterbegin", icon(el.dataset.icon, size));
    delete el.dataset.icon;
  }
}
