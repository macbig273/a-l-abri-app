import { TILE } from "./skymask.js";

// Une correction : { id, ring: [[lon, lat], ...], kind, height }
//   gone      plus rien ne dépasse du sol
//   tree      arbre de `height` mètres
//   building  bâtiment de `height` mètres
//   canopy    balcon ou auvent dont le dessous est à `height` mètres
const N = 512, CELL = TILE / N;

export function insideRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

export function ringBox(ring) {
  const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** Applique une correction à une tuile décodée. Hauteurs en pas de 0.25 m. */
export function applyCorrection(tile, id, { ring, kind = "gone", height = 0 }) {
  const { top, bottom, veg } = tile, h = Math.max(1, Math.min(254, Math.round(height * 4)));
  eachCell(id, ring, (i) => {
    if (kind === "gone") top[i] = bottom[i] = veg[i] = 0;
    else if (kind === "tree") veg[i] = h;
    else if (kind === "building") { top[i] = h; bottom[i] = veg[i] = 0; }
    else if (!top[i] || bottom[i]) { // rien à faire sous un bâtiment déjà posé au sol
      bottom[i] = top[i] ? Math.min(bottom[i], h) : h;
      top[i] = Math.max(top[i], h + 1);
    }
  });
}

/** Tuiles couvertes par l'emprise, élargie de `margin` tuiles. */
export function tilesOf([x0, y0, x1, y1], margin = 0) {
  const out = [], f = (v) => Math.floor(v / TILE);
  for (let ty = f(y0) - margin; ty <= f(y1) + margin; ty++)
    for (let tx = f(x0) - margin; tx <= f(x1) + margin; tx++) out.push(`${tx}_${ty}`);
  return out;
}

/** Appelle visit(indice) pour chaque case de la tuile dont le centre est dans le contour (LV95). */
export function eachCell(id, ring, visit) {
  const [tx, ty] = id.split("_").map(Number), [x0, y0, x1, y1] = ringBox(ring);
  const c = (v, o) => Math.max(0, Math.min(N, Math.floor((v - o * TILE) / CELL)));
  for (let r = c(y0, ty); r < Math.min(N, c(y1, ty) + 1); r++)
    for (let k = c(x0, tx); k < Math.min(N, c(x1, tx) + 1); k++)
      if (insideRing(ring, tx * TILE + (k + 0.5) * CELL, ty * TILE + (r + 0.5) * CELL)) visit(r * N + k);
}
