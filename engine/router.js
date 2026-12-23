import { exposure } from "./exposure.js";

const SLOT = 5 * 60000;
// Quand on a du temps devant soi, une minute de gêne vaut bien plus qu'une minute de marche.
const EAGER = 4;

class Heap {
  a = [];
  push(k, v) {
    const a = this.a;
    let i = a.push([k, v]) - 1;
    while (i) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      for (let i = 0; ;) {
        let m = i;
        for (const c of [2 * i + 1, 2 * i + 2]) if (c < a.length && a[c][0] < a[m][0]) m = c;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

/**
 * @param net réseau (network.js)
 * @param maskOf (sample) => [Uint32Array, indice] : masques contenant le point, et sa place dedans
 * @param at (ms) => conditions (exposure.js)
 */
export function createRouter(net, maskOf, at) {
  const tmp = { sun: 0, glare: 0, wet: 0 };
  const look = (s, dir, ms) => {
    const [m, slot] = maskOf(s);
    return exposure(at(ms), m, slot, net.hx[s] * dir, net.hy[s] * dir, tmp);
  };

  const discomfort = (o, prefs) => prefs.glare * o.glare + prefs.rain * o.wet
    + (prefs.sun >= 0 ? prefs.sun * o.sun : -prefs.sun * (1 - o.sun));

  function search(from, to, departure, prefs, scale) {
    const speed = prefs.speed ?? 1.3, cache = new Map();
    /** Coût des points i0..i1 (inclus) de l'arête, dans le sens dir. */
    const cost = (e, dir, i0, i1, ms) => {
      const key = `${e},${dir},${i0},${i1},${Math.floor(ms / SLOT)}`;
      let c = cache.get(key);
      if (c === undefined) {
        const step = net.step(e), f = net.edges[e][3];
        c = 0;
        for (let i = i0; i <= i1; i++)
          c += step * (f + (scale ? scale * discomfort(look(net.first[e] + i, dir, ms), prefs) : 0));
        cache.set(key, c);
      }
      return c;
    };
    const eA = net.edgeOf[from], eB = net.edgeOf[to];
    const iA = from - net.first[eA], iB = to - net.first[eB];
    const last = (e) => net.first[e + 1] - net.first[e] - 1;
    const best = new Map(), heap = new Heap(), GOAL = -1;
    const relax = (v, c, len, prev, part) => {
      if (c < (best.get(v)?.c ?? Infinity)) {
        best.set(v, { c, len, prev, part, done: false });
        heap.push(c, v);
      }
    };
    const leave = (v, e, dir, i0, i1, c, len, prev) => {
      const ms = departure + (len / speed) * 1000;
      relax(v, c + cost(e, dir, i0, i1, ms), len + (i1 - i0 + 1) * net.step(e), prev, [e, dir, i0, i1]);
    };
    leave(net.edges[eA][1], eA, 1, iA, last(eA), 0, 0, null);
    leave(net.edges[eA][0], eA, -1, 0, iA, 0, 0, null);
    if (eA === eB) leave(GOAL, eA, iB >= iA ? 1 : -1, Math.min(iA, iB), Math.max(iA, iB), 0, 0, null);
    while (heap.a.length) {
      const [, v] = heap.pop(), n = best.get(v);
      if (n.done) continue;
      n.done = true;
      if (v === GOAL) {
        const parts = [];
        for (let q = n; q; q = q.prev) parts.unshift(q.part);
        return { length: n.len, parts };
      }
      for (const e of net.adjacency[v]) {
        const dir = net.edges[e][0] === v ? 1 : -1;
        leave(net.edges[e][dir > 0 ? 1 : 0], e, dir, 0, last(e), n.c + net.edges[e][4], n.len, n);
        if (e === eB) leave(GOAL, e, dir, dir > 0 ? 0 : iB, dir > 0 ? iB : last(e), n.c, n.len, n);
      }
    }
    return null;
  }

  /** Détail point par point, et bilan en minutes. */
  function describe(path, departure, prefs) {
    const speed = prefs.speed ?? 1.3, points = [], sum = { sun: 0, glare: 0, wet: 0 };
    let len = 0, total = 0;
    for (const [e, dir, i0, i1] of path.parts) {
      const step = net.step(e), min = step / speed / 60;
      for (let k = 0; k <= i1 - i0; k++) {
        const s = net.first[e] + (dir > 0 ? i0 + k : i1 - k);
        const o = look(s, dir, departure + (len / speed) * 1000);
        points.push({ x: net.x[s], y: net.y[s], edge: e, sun: o.sun, glare: o.glare, wet: o.wet });
        for (const key in sum) sum[key] += o[key] * min;
        total += discomfort(o, prefs) * min;
        len += step;
      }
    }
    return { departure, length: len, minutes: len / speed / 60, exposed: sum, discomfort: total, points };
  }

  /**
   * Trajet direct, et trajet le moins gênant qui prend au plus prefs.extraMinutes de plus.
   * Avec `arrival`, chaque trajet part juste à temps pour arriver à cette heure-là.
   */
  function route(from, to, { departure, arrival }, prefs) {
    const leaving = (p) => (arrival == null ? departure : arrival - (p.length / (prefs.speed ?? 1.3)) * 1000);
    const path = search(from, to, departure ?? arrival, prefs, 0); // sans confort, l'heure ne compte pas
    if (!path) return null;
    const direct = describe(path, leaving(path), prefs);
    const cap = direct.length + prefs.extraMinutes * 60 * (prefs.speed ?? 1.3) + 1;
    let comfort = direct;
    let start = direct.departure;
    const attempt = (scale) => {
      const p = search(from, to, start, prefs, scale);
      if (p.length > cap) return false;
      const d = describe(p, leaving(p), prefs);
      if (d.discomfort < comfort.discomfort) comfort = d;
      return true;
    };
    const improve = () => {
      if (attempt(EAGER)) return;
      // Trop long : on cherche le plus grand poids de confort qui tient dans le temps.
      let lo = 0, hi = EAGER;
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) / 2;
        if (attempt(mid)) lo = mid; else hi = mid;
      }
    };
    improve();
    // Arrivée fixe : un trajet plus long part plus tôt, sous un autre soleil. On cherche à nouveau depuis là.
    if (comfort.departure !== start) { start = comfort.departure; improve(); }
    return { direct, comfort };
  }
  return { route };
}
