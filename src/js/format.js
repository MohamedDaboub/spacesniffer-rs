/**
 * Formatage — unités binaires (Kio arrondi à « Ko » comme le fait Windows).
 *
 * Les unités et le séparateur décimal viennent du dictionnaire de la langue
 * courante : le français dit « 1,5 Ko », l'anglais « 1.5 KB ». Le reste (mise à
 * l'échelle, précision décroissante) est commun.
 */

import { units, decimal, locale } from "./i18n.js";

/** 1536 → « 1,5 Ko ». Précision décroissante quand le nombre grandit. */
export function bytes(n) {
  const U = units();
  if (!Number.isFinite(n) || n <= 0) return `0 ${U[0]}`;
  let i = 0;
  let v = n;
  while (v >= 1024 && i < U.length - 1) {
    v /= 1024;
    i++;
  }
  const digits = i === 0 ? 0 : v >= 100 ? 0 : v >= 10 ? 1 : 2;
  return `${v.toFixed(digits).replace(".", decimal())} ${U[i]}`;
}

/** 1234567 → « 1 234 567 » (groupement propre à la langue). */
export function count(n) {
  return Math.round(n).toLocaleString(locale());
}

export function percent(p) {
  if (!Number.isFinite(p)) return "—";
  const d = decimal();
  if (p >= 10) return `${p.toFixed(0)} %`;
  if (p >= 1) return `${p.toFixed(1).replace(".", d)} %`;
  return `${p.toFixed(2).replace(".", d)} %`;
}

export function duration(ms) {
  const d = decimal();
  if (ms < 1000) return `${ms} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1).replace(".", d)} s`;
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
