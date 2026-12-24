// Bâtiments à dessiner : contours OpenStreetMap, hauteurs lues dans le relief laser. Ce sont ceux qui font les ombres.
import { insideRing, ringBox } from "./corrections.js";
import { TILE } from "./skymask.js";

const N = 512, CELL = TILE / N;

const area = (ring) => Math.abs(ring.reduce((s, [x, y], i) => { const [u, v] = ring.at(i - 1); return s + u * y - x * v; }, 0)) / 2;

/** Sépare les murs extérieurs et les cours : [[extérieur, cour, ...], ...]. */
export function polygons(rings) {
  const out = [];
  for (const ring of [...rings].sort((a, b) => area(b) - area(a))) {
    const around = out.findLast(([outer]) => insideRing(outer, ...ring[0]));
    if (around && !around.slice(1).some((yard) => insideRing(yard, ...ring[0]))) around.push(ring);
    else out.push([ring]);
  }
  return out;
}

/** Hauteur médiane du toit en mètres, 0 si le relief n'y voit pas de bâtiment. tiles : Map(id -> tuile décodée ou null) */
export function roofHeight(ring, tiles) {
  const [x0, y0, x1, y1] = ringBox(ring), found = [];
  // Environ 400 points répartis sur l'emprise : la médiane n'en demande pas plus, et la page ne se fige pas.
  const step = Math.max(CELL, Math.sqrt(((x1 - x0) * (y1 - y0)) / 400));
  for (let y = y0 + step / 2; y < y1; y += step) for (let x = x0 + step / 2; x < x1; x += step) {
    if (!insideRing(ring, x, y)) continue;
    const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    const h = tiles.get(`${tx}_${ty}`)?.top[Math.floor((y - ty * TILE) / CELL) * N + Math.floor((x - tx * TILE) / CELL)];
    if (h) found.push(h);
  }
  return found.length ? found.sort((a, b) => a - b)[found.length >> 1] / 4 : 0;
}
