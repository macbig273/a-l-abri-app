// Masque de ciel : pour chaque point, quelles directions sont bouchées ?
// 72 azimuts de 5 degrés ; 26 tranches d'élévation, donc un mot de 32 bits par azimut.
// Deux couches : solide (bâti, relief) et végétation (qui filtre sans bloquer).
export const MASK_VERSION = 1;
export const TILE = 256;
export const AZ = 72;
export const WORDS = AZ * 2;
const N = 512, G = 128, H = 1.6;
const RAD = Math.PI / 180;

// Fin sous 40 degrés, là où se joue l'essentiel du soleil ; plus grossier au-dessus.
const TAN = Float64Array.from({ length: 26 }, (_, i) =>
  Math.tan((i < 16 ? i * 2.5 + 1.25 : 40 + (i - 16) * 5 + 2.5) * RAD));
const FULL = 2 ** 26 - 1;

export const elevationBin = (el) =>
  Math.max(0, Math.min(25, el < 40 ? Math.floor(el / 2.5) : 16 + Math.floor((el - 40) / 5)));

/** Bits de toutes les tranches dont le centre est sous la pente r (dz/dx). */
function below(r) {
  if (r < TAN[0]) return 0;
  let a = 0, b = 26;
  while (a < b) {
    const m = (a + b) >> 1;
    if (TAN[m] <= r) a = m + 1; else b = m;
  }
  return 2 ** a - 1;
}

const RAYS = (() => {
  const d = [0];
  for (let x = 0; x < 252;) d.push(x += x < 20 ? 0.5 : x < 80 ? 1 : 2);
  return Float64Array.from(d);
})();
const STEPS = RAYS.length - 1;
const DIR = Array.from({ length: AZ }, (_, a) => [Math.sin((a * 5 + 2.5) * RAD), Math.cos((a * 5 + 2.5) * RAD)]);

/** Décode une tuile décompressée (format décrit dans pipeline/terrain.py). */
export function decodeTile(buf) {
  const g = G * G * 2, n = N * N;
  if (buf.byteLength !== g + 3 * n + 4 * AZ) throw new Error("Tuile de relief invalide");
  return {
    ground: new Uint16Array(buf, 0, G * G),
    bottom: new Uint8Array(buf, g, n),
    top: new Uint8Array(buf, g + n, n),
    veg: new Uint8Array(buf, g + 2 * n, n),
    horizon: new Uint8Array(buf, g + 3 * n, 4 * AZ),
  };
}

/**
 * Masques des points d'une tuile.
 * @param around 9 tuiles décodées (ou null), du sud-ouest au nord-est
 * @param pts Float32Array [x, y, sol, couvert] par point ; x, y en mètres depuis le coin de la tuile
 *            centrale ; sol = altitude imposée (ponts) ou NaN
 * @returns Uint32Array de WORDS mots par point : 72 solides puis 72 végétation
 */
export function computeMasks(around, pts) {
  const count = pts.length / 4, out = new Uint32Array(count * WORDS);
  // Mosaïque 3x3 : la boucle intérieure tourne des centaines de millions de fois,
  // elle ne doit faire que des lectures de tableaux.
  const W = 3 * N, GW = 3 * G;
  const bottom = new Uint8Array(W * W), tops = new Uint8Array(W * W), trees = new Uint8Array(W * W);
  const ground = new Float32Array(GW * GW).fill(-1e4);
  around.forEach((t, k) => {
    if (!t) return;
    const ox = k % 3, oy = Math.floor(k / 3);
    for (let r = 0; r < N; r++) {
      const at = (oy * N + r) * W + ox * N;
      bottom.set(t.bottom.subarray(r * N, (r + 1) * N), at);
      tops.set(t.top.subarray(r * N, (r + 1) * N), at);
      trees.set(t.veg.subarray(r * N, (r + 1) * N), at);
    }
    for (let r = 0; r < G; r++) for (let c = 0; c < G; c++)
      ground[(oy * G + r) * GW + ox * G + c] = t.ground[r * G + c] / 10;
  });
  const home = around[4];
  const cellAt = (x, y) => (((y + TILE) * 2) | 0) * W + (((x + TILE) * 2) | 0);
  const groundAt = (x, y) => ground[((y + TILE) >> 1) * GW + ((x + TILE) >> 1)];
  const inWall = (x, y) => { const c = cellAt(x, y); return tops[c] > 0 && bottom[c] === 0; };

  for (let i = 0; i < count; i++) {
    let [x, y, deck, covered] = pts.subarray(i * 4, i * 4 + 4);
    const base = i * WORDS;
    if (covered) {
      out.fill(FULL, base, base + AZ);
      continue;
    }
    // Un tracé OSM peut mordre dans une façade : on se replace au point libre le plus proche.
    if (Number.isNaN(deck) && inWall(x, y)) {
      search: for (let r = 0.5; r <= 6; r += 0.5) {
        for (let a = 0; a < AZ; a += 3) {
          const nx = x + r * DIR[a][0], ny = y + r * DIR[a][1];
          if (!inWall(nx, ny)) { x = nx; y = ny; break search; }
        }
      }
    }
    if (!home) continue;
    const eye = (Number.isNaN(deck) ? groundAt(x, y) : deck) + H;
    const half = (v) => (v >= TILE / 2 ? 1 : 0);
    const hz = (half(y) * 2 + half(x)) * AZ;

    for (let a = 0; a < AZ; a++) {
      const dx = DIR[a][0], dy = DIR[a][1];
      // skyline : pente sous laquelle tout est déjà bouché ; évite presque tous les calculs.
      let skyline = Math.tan((home.horizon[hz + a] / 4) * RAD), solid = 0, veg = 0;
      for (let k = 0; k < STEPS; k++) {
        const d0 = RAYS[k], d1 = RAYS[k + 1], d = (d0 + d1) / 2;
        const px = x + dx * d + TILE, py = y + dy * d + TILE;
        const c = ((py * 2) | 0) * W + ((px * 2) | 0), g = ground[(py >> 1) * GW + (px >> 1)] - eye;
        if (d > 3 && g > skyline * d) skyline = g / d;
        const top = tops[c], tree = trees[c];
        if (top) {
          // Dessous vu au plus loin de la case, dessus vu au plus près.
          const hi = g + top / 4, b = bottom[c], lo = g + b / 4;
          if (hi > skyline * d0) {
            const slope = d0 ? hi / d0 : Infinity;
            if (b && lo > skyline * d1) solid |= below(slope) & ~below(lo / d1);
            else skyline = slope;
          }
        }
        if (tree) {
          const hi = g + tree / 4, lo = g + Math.max(2, (tree / 4) * 0.35);
          if (hi > skyline * d0) veg |= below(d0 ? hi / d0 : Infinity) & ~(lo > 0 ? below(lo / d1) : 0);
        }
      }
      out[base + a] = solid | below(skyline);
      out[base + AZ + a] = veg;
    }
  }
  return out;
}
