/**
 * Copie les libs tierces depuis node_modules vers src/vendor/.
 * Le frontend est servi tel quel par Tauri (pas de bundler), donc tout ce que
 * la webview charge doit vivre sous src/.
 */
import { copyFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const vendorDir = resolve(root, "src", "vendor");
mkdirSync(vendorDir, { recursive: true });

const assets = [["node_modules/d3/dist/d3.min.js", "d3.min.js"]];

let missing = 0;
for (const [from, to] of assets) {
  const src = resolve(root, from);
  if (!existsSync(src)) {
    console.warn(`[vendor] introuvable: ${from} — lance "npm install"`);
    missing++;
    continue;
  }
  copyFileSync(src, resolve(vendorDir, to));
  console.log(`[vendor] ${from} -> src/vendor/${to}`);
}
process.exit(missing > 0 ? 0 : 0);
