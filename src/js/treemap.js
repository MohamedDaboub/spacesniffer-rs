/**
 * Treemap « squarified » interactive (D3).
 *
 * Deux points structurants :
 *
 * 1. **Rendu imbriqué** — on n'affiche pas seulement les enfants directs mais
 *    N niveaux, comme SpaceSniffer : un dossier est un cadre avec un bandeau
 *    titre, ses enfants sont dessinés dedans. `paddingTop` réserve le bandeau.
 *
 * 2. **Zoom animé par morphing de calques** — au clic on ne réanime pas chaque
 *    rectangle (impossible : la hiérarchie change). On superpose deux `<g>` :
 *    l'ancien se dilate jusqu'à ce que la cellule cliquée remplisse l'écran, le
 *    nouveau part de cette même cellule et revient à l'identité. Les deux
 *    transitions étant exactement inverses, l'œil suit une continuité parfaite.
 */

import * as fmt from "./format.js";
import { t } from "./i18n.js";

const COLORS = {
  danger: "#e5484d",
  caution: "#e59918",
  safe: "#27b574",
  neutral: "#3b7be0",
};

const HEADER = 18; // hauteur du bandeau titre d'un dossier
const MIN_SIDE = 2; // en dessous, la cellule n'est pas dessinée
const MAX_CELLS = 4000; // garde-fou : au-delà le SVG devient lent
const DUR = 560; // durée du zoom (ms)
const CHAR_W = 6.05; // largeur moyenne d'un caractère à 11px

export class Treemap {
  /**
   * @param {SVGElement} el
   * @param {{onZoom:Function,onSelect:Function,onHover:Function,onContext:Function}} handlers
   */
  constructor(el, handlers = {}) {
    this.svg = d3.select(el);
    this.h = handlers;
    this.layer = null;
    this.data = null;
    this.depth = 3;
    this.dirsOnly = false;
    this.selectedId = null;
    this.filterCategory = null;
    this.animate = true;
    this.w = 0;
    this.h0 = 0;

    this.svg.on("mouseleave", () => this.h.onHover && this.h.onHover(null));

    const ro = new ResizeObserver(() => requestAnimationFrame(() => this.resize()));
    ro.observe(el.parentElement || el);
    this.resize(false);
  }

  /* ─────────────────────────────── dimensions ─────────────────────────────── */

  resize(redraw = true) {
    const r = this.svg.node().getBoundingClientRect();
    const w = Math.max(1, Math.floor(r.width));
    const h = Math.max(1, Math.floor(r.height));
    if (w === this.w && h === this.h0) return;
    this.w = w;
    this.h0 = h;
    this.svg.attr("viewBox", `0 0 ${w} ${h}`);
    if (redraw && this.data) this.render(this.data, null);
  }

  /* ──────────────────────────── préparation des données ───────────────────── */

  /** Coupe l'arbre à `depth` niveaux et, si demandé, regroupe les fichiers. */
  #trim(node, depth) {
    // `rule`/`ruleLabel` étaient perdus ici : l'infobulle retombait alors sur
    // le libellé générique de la catégorie au lieu du verdict du moteur.
    const out = {
      id: node.id,
      // Le regroupement est nommé côté Rust (« … N éléments plus petits ») pour
      // rester lisible hors interface ; ici on le renomme dans la langue
      // courante, sinon il resterait français dans les cinq traductions.
      name:
        node.aggregated && node.hiddenCount
          ? t("map.aggregate", { n: fmt.count(node.hiddenCount) })
          : node.name,
      path: node.path,
      size: node.size,
      isDir: node.isDir,
      files: node.files,
      category: node.category,
      rule: node.rule,
      ruleLabel: node.ruleLabel,
      denied: node.denied,
      aggregated: node.aggregated,
      parentId: node.parentId,
      hiddenCount: node.hiddenCount,
      hasMore: node.hasMore,
      lumpedByFilter: node.lumpedByFilter,
    };
    if (!node.children || !node.children.length || depth <= 0) return out;

    let kids = node.children;
    if (this.dirsOnly) {
      const dirs = kids.filter((k) => k.isDir);
      const loose = kids.filter((k) => !k.isDir);
      const lump = loose.reduce((s, k) => s + k.size, 0);
      kids = dirs;
      if (lump > 0) {
        kids = kids.concat([
          {
            id: -1,
            name: t("map.lumped", { n: loose.length }),
            path: node.path,
            size: lump,
            isDir: false,
            files: loose.length,
            category: "neutral",
            ruleLabel: t("map.lumpedLabel"),
            aggregated: true,
            // Décocher « Dossiers seuls » suffit à les revoir : pas de dossier
            // à rouvrir côté Rust, donc pas de `parentId`. Le drapeau distingue
            // ce cas du reliquat irréductible d'une vue déjà déployée.
            lumpedByFilter: true,
            hiddenCount: loose.length,
            children: [],
          },
        ]);
      }
      if (!kids.length) return out;
    }
    out.children = kids.map((k) => this.#trim(k, depth - 1));
    return out;
  }

  #layout(data) {
    const root = d3
      .hierarchy(this.#trim(data, this.depth))
      .sum((d) => (d.children && d.children.length ? 0 : Math.max(d.size, 0)))
      .sort((a, b) => b.value - a.value);

    d3
      .treemap()
      .tile(d3.treemapSquarify)
      .size([this.w, this.h0])
      .paddingOuter(3)
      .paddingInner(2)
      .paddingTop((d) => (d.children && d.depth > 0 ? HEADER : 0))
      .round(true)(root);

    return root;
  }

  /* ──────────────────────────────── rendu ─────────────────────────────────── */

  static fill(d) {
    const c = d3.hsl(COLORS[d.data.category] || COLORS.neutral);
    if (d.data.denied) {
      // Ni gris mort ni fausse alerte : un ambre désaturé, cohérent avec la
      // catégorie « caution » que porte la règle « Accès refusé ».
      const k = d3.hsl(COLORS.caution);
      k.s *= 0.55;
      k.l = 0.34;
      return k.formatHex();
    }
    if (d.data.aggregated) {
      c.s *= 0.22;
      c.l = 0.42;
    } else {
      c.l = Math.min(0.74, c.l + (d.depth - 1) * 0.045);
    }
    return c.formatHex();
  }

  #paint(layer, root) {
    const cells = root
      .descendants()
      .filter(
        (d) =>
          d.depth > 0 &&
          d.x1 - d.x0 >= MIN_SIDE &&
          d.y1 - d.y0 >= MIN_SIDE
      )
      .slice(0, MAX_CELLS);

    const g = layer
      .selectAll("g.cell")
      .data(cells)
      .join("g")
      // `closed` = dossier dont on n'affiche pas le contenu (limite de niveaux) :
      // il reste plein, avec juste son bandeau, pour signaler qu'il est zoomable.
      .attr("class", (d) => {
        const kind = d.data.isDir ? (d.children ? "dir open" : "dir closed") : "leaf";
        const cat = ` cat-${d.data.category || "neutral"}`;
        const flags =
          (d.data.aggregated ? ` aggregate${d.data.parentId >= 0 ? " expandable" : ""}` : "") +
          (d.data.denied ? " denied" : "");
        return `cell ${kind}${cat}${flags}`;
      })
      .attr("transform", (d) => `translate(${d.x0},${d.y0})`)
      .classed("selected", (d) => d.data.id >= 0 && d.data.id === this.selectedId);

    const W = (d) => d.x1 - d.x0;
    const H = (d) => d.y1 - d.y0;

    // Rectangle principal : plein pour un fichier, cadre pour un dossier.
    g.append("rect")
      .attr("width", W)
      .attr("height", H)
      .attr("rx", (d) => (Math.min(W(d), H(d)) > 12 ? 3.5 : 1))
      .attr("class", (d) => (d.children ? "frame" : ""))
      .attr("fill", Treemap.fill)
      .attr("stroke", (d) => (d.children ? Treemap.fill(d) : "none"))
      .attr("vector-effect", "non-scaling-stroke");

    // Bandeau titre du dossier (ouvert : son corps appartient à ses enfants ;
    // fermé : simple onglet posé sur le bloc plein).
    g.filter((d) => d.data.isDir && H(d) > HEADER + 2)
      .append("rect")
      .attr("class", "header-hit")
      .attr("width", W)
      .attr("height", HEADER)
      .attr("fill", (d) => (d.children ? Treemap.fill(d) : "#ffffff"))
      .attr("fill-opacity", (d) => (d.children ? 0.3 : 0.13));

    // Libellés
    g.each(function (d) {
      const w = W(d);
      const h = H(d);
      const sel = d3.select(this);
      const name = d.data.name;
      if (d.data.isDir) {
        if (w < 44 || h < HEADER + 4) return;
        const room = Math.floor((w - 12) / CHAR_W);
        const size = fmt.bytes(d.data.size);
        const label =
          room > size.length + 6
            ? `${fmt.ellipsize(name, room - size.length - 3)}`
            : fmt.ellipsize(name, room);
        sel
          .append("text")
          .attr("class", "label")
          .attr("x", 6)
          .attr("y", HEADER - 5)
          .text(label);
        if (room > size.length + 8) {
          sel
            .append("text")
            .attr("class", "dim")
            .attr("x", w - 6)
            .attr("y", HEADER - 5)
            .attr("text-anchor", "end")
            .text(size);
        }
      } else {
        if (w < 40 || h < 16) return;
        const room = Math.floor((w - 10) / CHAR_W);
        sel
          .append("text")
          .attr("class", "label")
          .attr("x", 5)
          .attr("y", 13)
          .text(fmt.ellipsize(name, room));
        if (h >= 30) {
          sel
            .append("text")
            .attr("class", "dim")
            .attr("x", 5)
            .attr("y", 25)
            .text(fmt.bytes(d.data.size));
        }
      }
    });

    // Interactions
    g.on("mousemove", (event, d) => {
      event.stopPropagation();
      this.h.onHover && this.h.onHover(d.data, event);
    })
      .on("click", (event, d) => {
        event.stopPropagation();
        // Le regroupement « … N éléments plus petits » n'a pas d'identifiant à
        // lui, mais il connaît le dossier dont il masque le contenu : le clic
        // demande donc la vue détaillée de ce dossier. C'est ce chaînon qui
        // manquait — le carré était dessiné, gris, et absorbait le clic.
        if (d.data.id < 0) {
          this.h.onExpand && this.h.onExpand(d.data);
          return;
        }
        this.h.onSelect && this.h.onSelect(d.data);
        if (d.data.isDir) {
          this.h.onZoom && this.h.onZoom(d.data, { x0: d.x0, y0: d.y0, x1: d.x1, y1: d.y1 });
        }
      })
      .on("contextmenu", (event, d) => {
        event.preventDefault();
        event.stopPropagation();
        if (d.data.id < 0) return;
        this.h.onContext && this.h.onContext(d.data, event);
      });

    return g;
  }

  /**
   * Dessine `data`. `anim` pilote la transition :
   *   {dir:'in',  rect}  rect = cellule cliquée, dans l'ANCIEN repère
   *   {dir:'out', rect}  rect = place de l'ancienne racine, dans le NOUVEAU repère
   */
  render(data, anim = null) {
    this.data = data;
    const root = this.#layout(data);
    const layer = this.svg.append("g").attr("class", "layer");
    this.#paint(layer, root);

    const old = this.layer;
    this.layer = layer;

    // Instantané de scan progressif : remplacement sec. Un fondu à 280 ms
    // enchaîné toutes les 700 ms ferait clignoter la carte en permanence.
    if (anim && anim.live) {
      if (old) old.remove();
      return root;
    }

    if (!old || !anim || !anim.rect || !this.animate) {
      if (old) old.remove();
      if (this.animate) {
        layer.style("opacity", 0).transition().duration(240).style("opacity", 1);
      }
      this.#applyFilter();
      return root;
    }

    const r = anim.rect;
    const kx = this.w / Math.max(1, r.x1 - r.x0);
    const ky = this.h0 / Math.max(1, r.y1 - r.y0);
    const zoomed = `translate(${-r.x0 * kx},${-r.y0 * ky}) scale(${kx},${ky})`;
    const shrunk = `translate(${r.x0},${r.y0}) scale(${1 / kx},${1 / ky})`;
    const ease = d3.easeCubicInOut;

    if (anim.dir === "in") {
      // L'ancien calque explose vers la cellule cliquée, le nouveau en émerge.
      old
        .transition()
        .duration(DUR)
        .ease(ease)
        .attr("transform", zoomed)
        .style("opacity", 0)
        .remove();
      layer
        .attr("transform", shrunk)
        .style("opacity", 0)
        .transition()
        .duration(DUR)
        .ease(ease)
        .attr("transform", "translate(0,0) scale(1,1)")
        .style("opacity", 1);
    } else {
      // Zoom arrière : le nouveau calque part « collé » à l'ancienne racine.
      old
        .transition()
        .duration(DUR)
        .ease(ease)
        .attr("transform", shrunk)
        .style("opacity", 0)
        .remove();
      layer
        .attr("transform", zoomed)
        .style("opacity", 0)
        .transition()
        .duration(DUR)
        .ease(ease)
        .attr("transform", "translate(0,0) scale(1,1)")
        .style("opacity", 1);
    }
    this.#applyFilter();
    return root;
  }

  /**
   * Position qu'occuperait le nœud `id` dans la mise en page de `data`.
   * Sert au zoom arrière : on a besoin de la place de la racine actuelle
   * *dans la future vue* pour animer la continuité.
   */
  rectOf(id, data = this.data) {
    if (!data) return null;
    const root = this.#layout(data);
    const hit = root.descendants().find((d) => d.data.id === id);
    return hit ? { x0: hit.x0, y0: hit.y0, x1: hit.x1, y1: hit.y1 } : null;
  }

  setSelected(id) {
    this.selectedId = id;
    if (this.layer) {
      this.layer
        .selectAll("g.cell")
        .classed("selected", (d) => d.data.id >= 0 && d.data.id === id);
    }
  }

  setFilter(category) {
    this.filterCategory = this.filterCategory === category ? null : category;
    this.#applyFilter();
    return this.filterCategory;
  }

  #applyFilter() {
    if (!this.layer) return;
    const cat = this.filterCategory;
    this.layer
      .selectAll("g.cell")
      .classed("dimmed", (d) => {
        if (!cat) return false;
        if (d.children && d.children.length) return false;
        return d.data.category !== cat;
      })
      .classed("filtered-match", (d) => Boolean(cat && !(d.children && d.children.length) && d.data.category === cat));
  }

  setDepth(n) {
    this.depth = n;
    if (this.data) this.render(this.data, null);
  }

  setDirsOnly(v) {
    this.dirsOnly = v;
    if (this.data) this.render(this.data, null);
  }

  setAnimate(v) {
    this.animate = Boolean(v);
  }

  clear() {
    this.svg.selectAll("*").remove();
    this.layer = null;
    this.data = null;
  }
}
