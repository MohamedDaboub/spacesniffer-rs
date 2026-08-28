/** Formatage — tout est en français, unités binaires (Kio arrondi à « Ko » comme Windows). */

const UNITS = ["o", "Ko", "Mo", "Go", "To", "Po"];

/** 1536 → « 1,5 Ko ». Précision décroissante quand le nombre grandit. */
export function bytes(n) {
  if (!Number.isFinite(n) || n <= 0) return "0 o";
  let i = 0;
  let v = n;
  while (v >= 1024 && i < UNITS.length - 1) {
    v /= 1024;
    i++;
  }
  const digits = i === 0 ? 0 : v >= 100 ? 0 : v >= 10 ? 1 : 2;
  return `${v.toFixed(digits).replace(".", ",")} ${UNITS[i]}`;
}

/** 1234567 → « 1 234 567 » (espaces insécables fines). */
export function count(n) {
  return Math.round(n).toLocaleString("fr-FR");
}

export function percent(p) {
  if (!Number.isFinite(p)) return "—";
  if (p >= 10) return `${p.toFixed(0)} %`;
  if (p >= 1) return `${p.toFixed(1).replace(".", ",")} %`;
  return `${p.toFixed(2).replace(".", ",")} %`;
}

export function duration(ms) {
  if (ms < 1000) return `${ms} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1).replace(".", ",")} s`;
  return `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
}

/** Tronque un nom de fichier au milieu : « très_long_nom.txt » → « très_lo…om.txt ». */
export function ellipsize(text, max) {
  if (text.length <= max) return text;
  if (max <= 3) return "…";
  const head = Math.ceil((max - 1) * 0.6);
  const tail = max - 1 - head;
  return `${text.slice(0, head)}…${tail > 0 ? text.slice(-tail) : ""}`;
}

export const CATEGORY_LABEL = {
  danger: "Système critique",
  caution: "Programme",
  safe: "Temporaire / cache",
  neutral: "Fichier standard",
};
