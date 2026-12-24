// Où on en est le long d'un trajet, d'après une position GPS.
import { toLV95 } from "./projection.js";

// Un trajet peut repasser au même endroit : à distance égale, on préfère le passage le plus proche du dernier connu.
const JUMP = 0.03;

/** points : [{ lonLat }] régulièrement espacés ; length : longueur du trajet en mètres. */
export function createProgress(points, length) {
  const xy = points.map((p) => toLV95(p.lonLat)), step = length / points.length;
  let last = 0;
  /** index : point du trajet le plus proche ; left : mètres restants ; off : écart au trajet, en mètres. */
  return (lonLat) => {
    const [x, y] = toLV95(lonLat);
    let best = Infinity, off = 0, index = 0;
    xy.forEach(([a, b], i) => {
      const d = Math.hypot(a - x, b - y), cost = d + JUMP * step * Math.abs(i - last);
      if (cost < best) { best = cost; off = d; index = i; }
    });
    last = index;
    return { index, left: (points.length - 1 - index) * step, off };
  };
}
