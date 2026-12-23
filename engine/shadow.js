// Carte des ombres à hauteur de tête, pour l'affichage. Un seul rayon par case, vers le soleil.
import { AZ, TILE } from "./skymask.js";

const RAD = Math.PI / 180, H = 1.6, REACH = 250;
export const LIT = 0, LEAVES = 1, SHADE = 2;

/**
 * Assemble (2r+1)^2 tuiles décodées en une grille de 1 m, du sud-ouest au nord-est.
 * tiles : liste de (2r+1)^2 tuiles ou null.
 */
export function shadowField(tiles, side) {
  const W = side * TILE, G = side * 128;
  const f = { side, W, bottom: new Uint8Array(W * W), top: new Uint8Array(W * W), veg: new Uint8Array(W * W),
    ground: new Float32Array(G * G), known: new Uint8Array(side * side), horizon: new Uint8Array(side * side * 4 * AZ) };
  tiles.forEach((t, k) => {
    if (!t) return;
    const tx = k % side, ty = Math.floor(k / side);
    f.known[k] = 1;
    f.horizon.set(t.horizon, k * 4 * AZ);
    for (let r = 0; r < TILE; r++) for (let c = 0; c < TILE; c++) {
      const o = (ty * TILE + r) * W + tx * TILE + c;
      for (const i of [r * 1024 + c * 2, r * 1024 + c * 2 + 1, r * 1024 + 512 + c * 2, r * 1024 + 513 + c * 2]) {
        if (t.top[i] > f.top[o]) { f.top[o] = t.top[i]; f.bottom[o] = t.bottom[i]; }
        if (t.veg[i] > f.veg[o]) f.veg[o] = t.veg[i];
      }
    }
    for (let r = 0; r < 128; r++) for (let c = 0; c < 128; c++)
      f.ground[(ty * 128 + r) * G + tx * 128 + c] = t.ground[r * 128 + c] / 10;
  });
  return f;
}

/** Ombres des tuiles intérieures (une tuile de marge), une case tous les `cell` mètres. */
export function castShadows(f, sun, cell = 1) {
  const { W, side, bottom, top, veg, ground } = f, G = side * 128, n = ((side - 2) * TILE) / cell;
  const out = new Uint8Array(n * n);
  if (sun.elevation <= 0) return out.fill(SHADE);
  const dx = Math.sin(sun.azimuth * RAD), dy = Math.cos(sun.azimuth * RAD), rise = Math.tan(sun.elevation * RAD);
  const az = Math.floor(sun.azimuth / 5) % AZ;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const x = TILE + (c + 0.5) * cell, y = TILE + (r + 0.5) * cell, here = (y | 0) * W + (x | 0);
    const tile = Math.floor(y / TILE) * side + Math.floor(x / TILE);
    if (!f.known[tile] || (top[here] && !bottom[here])) continue; // hors zone ou toit
    const quarter = ((y % TILE) >= 128 ? 2 : 0) + ((x % TILE) >= 128 ? 1 : 0);
    if (sun.elevation < f.horizon[(tile * 4 + quarter) * AZ + az] / 4) { out[r * n + c] = SHADE; continue; }
    const eye = ground[(y >> 1) * G + (x >> 1)] + H;
    let state = LIT;
    for (let d = 0.5; d < REACH; d += d < 60 ? 1 : 2) {
      const px = x + dx * d, py = y + dy * d;
      const h = eye + d * rise - ground[(py >> 1) * G + (px >> 1)];
      if (h > 64) break; // plus haut que tout obstacle représentable
      const i = (py | 0) * W + (px | 0), t = top[i], v = veg[i];
      if (h < 0 || (t && h < t / 4 && (!bottom[i] || h > bottom[i] / 4))) { state = SHADE; break; }
      if (v && h < v / 4 && h > Math.max(2, (v / 4) * 0.35)) state = LEAVES;
    }
    out[r * n + c] = state;
  }
  return out;
}
