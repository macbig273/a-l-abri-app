// Construit une tuile de relief (voir skymask.js) à partir du sol, de la surface et des contours de bâtiments.
import { AZ, TILE } from "../skymask.js";

const N = 512, G = 128, FAR = 35000, NEAR = 300, RAD = Math.PI / 180;

/** Remplit les cases dont le centre est dans le bâtiment (règle pair-impair). x0, y0 : coin de la grille. */
export function fillRings(mask, size, rings, x0, y0) {
  const seg = [];
  let lo = Infinity, hi = -Infinity;
  for (const ring of rings) for (let i = 1; i < ring.length; i++) {
    const a = [(ring[i - 1][0] - x0) * 2, (ring[i - 1][1] - y0) * 2], b = [(ring[i][0] - x0) * 2, (ring[i][1] - y0) * 2];
    seg.push([a, b]);
    lo = Math.min(lo, a[1], b[1]);
    hi = Math.max(hi, a[1], b[1]);
  }
  for (let r = Math.max(0, Math.floor(lo)); r < Math.min(size, hi + 1); r++) {
    const y = r + 0.5, xs = [];
    for (const [a, b] of seg) if (a[1] > y !== b[1] > y) xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2)
      for (let c = Math.max(0, Math.ceil(xs[i] - 0.5)); c < Math.min(size, xs[i + 1] - 0.5); c++) mask[r * size + c] = 1;
  }
}

/**
 * ground(x, y), surface(x, y) : altitudes en LV95 (NaN si inconnue).
 * footprints : contours de bâtiments. horizon : Uint8Array 4*AZ.
 */
export function buildTile(id, { ground, surface, footprints, horizon }) {
  const [tx, ty] = id.split("_").map(Number), X = tx * TILE, Y = ty * TILE;
  const P = 6, S = N + 2 * P; // marge de 3 m, pour les avant-toits et le nettoyage des arbres
  const inside = new Uint8Array(S * S), high = new Float32Array(S * S);
  for (const rings of footprints) fillRings(inside, S, rings, X - P / 2, Y - P / 2);

  const buf = new ArrayBuffer(G * G * 2 + 3 * N * N + 4 * AZ);
  const g = new Uint16Array(buf, 0, G * G), at = G * G * 2;
  const bottom = new Uint8Array(buf, at, N * N), top = new Uint8Array(buf, at + N * N, N * N);
  const veg = new Uint8Array(buf, at + 2 * N * N, N * N);
  new Uint8Array(buf, at + 3 * N * N).set(horizon);
  let last = 0;
  for (let r = 0; r < G; r++) for (let c = 0; c < G; c++) {
    const z = ground(X + c * 2 + 1, Y + r * 2 + 1);
    if (!Number.isNaN(z)) last = z;
    g[r * G + c] = Math.round(last * 10);
  }
  // Hauteur au-dessus du sol, lue une fois par mètre.
  for (let r = 0; r < S; r += 2) for (let c = 0; c < S; c += 2) {
    const x = X + (c - P) / 2 + 0.5, y = Y + (r - P) / 2 + 0.5, h = surface(x, y) - ground(x, y);
    high[r * S + c] = high[r * S + c + 1] = high[(r + 1) * S + c] = high[(r + 1) * S + c + 1] = h > 0 ? h : 0;
  }
  const q = (h) => Math.max(1, Math.min(254, Math.round(h * 4)));
  const roof = new Float32Array(S * S);
  for (let r = 2; r < S - 2; r++) for (let c = 2; c < S - 2; c++) {
    const i = r * S + c;
    if (!inside[i]) continue;
    // Au bord, la surface moyenne mélange toit et sol : on prend le plus haut voisin du même bâtiment.
    let h = 0;
    for (const j of [i, i - 2, i + 2, i - 2 * S, i + 2 * S]) if (inside[j]) h = Math.max(h, high[j]);
    if (h > 2) roof[i] = h;
  }
  const tall = (i) => high[i] > 2.5 && !inside[i];
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const i = (r + P) * S + c + P, o = r * N + c;
    if (roof[i]) { top[o] = q(roof[i]); continue; }
    if (!tall(i)) continue;
    // Ce qui prolonge un toit à la même hauteur, à moins de 1.5 m du mur, est un avant-toit.
    let eave = 0;
    for (let k = 1; k <= 3 && !eave; k++)
      for (const j of [i - k, i + k, i - k * S, i + k * S]) if (roof[j] && Math.abs(roof[j] - high[i]) < 1.5) { eave = high[i]; break; }
    if (eave) { top[o] = q(eave); bottom[o] = q(eave - 0.4); continue; }
    // Un arbre a de l'épaisseur : on écarte poteaux, câbles et bords de murs.
    if (tall(i - 2) && tall(i + 2) || tall(i - 2 * S) && tall(i + 2 * S)) {
      let n = 0;
      for (const dr of [-2, 0, 2]) for (const dc of [-2, 0, 2]) n += tall(i + dr * S + dc);
      if (n >= 6) veg[o] = q(high[i]);
    }
  }
  return buf;
}

/** Relief au-delà de 300 m, en quarts de degré, pour les 4 quarts de la tuile. height(x, y) : altitude lointaine. */
export function buildHorizon(id, ground, height) {
  const [tx, ty] = id.split("_").map(Number), out = new Uint8Array(4 * AZ);
  for (let k = 0; k < 4; k++) {
    const x = tx * TILE + 64 + (k & 1) * 128, y = ty * TILE + 64 + (k >> 1) * 128, z = ground(x, y) + 1.6;
    for (let a = 0; a < AZ; a++) {
      const t = (a * 5 + 2.5) * RAD, dx = Math.sin(t), dy = Math.cos(t);
      let best = 0;
      for (let d = NEAR; d < FAR; d += Math.max(25, d * 0.01)) {
        const slope = (height(x + dx * d, y + dy * d, d) - (d * d * 0.87) / 12742000 - z) / d;
        if (slope > best) best = slope;
      }
      out[k * AZ + a] = Math.min(255, Math.round((Math.atan(best) / RAD) * 4));
    }
  }
  return out;
}
