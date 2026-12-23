import { TILE } from "./skymask.js";

const SPACING = 3;
export const COVERED = 1, BRIDGE = 2;

/** Graphe piéton échantillonné tous les ~3 m. Coordonnées en mètres depuis l'origine de la zone. */
export function createNetwork(graph, origin) {
  const { edges } = graph, E = edges.length;
  const lines = edges.map(([, , , , , , q]) => {
    const pts = [], cum = [0];
    for (let i = 0; i < q.length; i += 2) {
      pts.push([q[i] / 10, q[i + 1] / 10]);
      const k = pts.length - 1;
      if (k) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
    }
    return { pts, cum, length: Math.max(cum.at(-1), 0.1) };
  });
  const first = new Uint32Array(E + 1);
  lines.forEach((l, i) => { first[i + 1] = first[i] + Math.max(1, Math.round(l.length / SPACING)); });
  const S = first[E];
  const x = new Float32Array(S), y = new Float32Array(S), hx = new Float32Array(S), hy = new Float32Array(S);
  const edgeOf = new Uint32Array(S), slot = new Uint32Array(S), byTile = new Map();
  const adjacency = Array.from({ length: graph.nodes }, () => []);

  lines.forEach(({ pts, cum, length }, e) => {
    adjacency[edges[e][0]].push(e);
    adjacency[edges[e][1]].push(e);
    const n = first[e + 1] - first[e];
    for (let i = 0, k = 1; i < n; i++) {
      const at = ((i + 0.5) / n) * length, s = first[e] + i;
      while (k < pts.length - 1 && cum[k] < at) k++;
      const [ax, ay] = pts[k - 1], [bx, by] = pts[k], seg = cum[k] - cum[k - 1] || 1;
      const f = Math.min(1, (at - cum[k - 1]) / seg);
      x[s] = ax + (bx - ax) * f;
      y[s] = ay + (by - ay) * f;
      hx[s] = (bx - ax) / seg;
      hy[s] = (by - ay) / seg;
      edgeOf[s] = e;
      const id = `${Math.floor((x[s] + origin[0]) / TILE)}_${Math.floor((y[s] + origin[1]) / TILE)}`;
      if (!byTile.has(id)) byTile.set(id, []);
      slot[s] = byTile.get(id).push(s) - 1;
    }
  });

  return {
    edges, lines, first, x, y, hx, hy, edgeOf, slot, byTile, adjacency, count: S,
    step: (e) => lines[e].length / (first[e + 1] - first[e]),
    /** Point du réseau le plus proche. */
    nearest(px, py) {
      let best = -1, dist = Infinity;
      for (let s = 0; s < S; s++) {
        const d = (x[s] - px) ** 2 + (y[s] - py) ** 2;
        if (d < dist) { dist = d; best = s; }
      }
      return { sample: best, distance: Math.sqrt(dist) };
    },
  };
}
