// Façade du moteur. Aucune dépendance au navigateur : la plateforme fournit
//   source { cells(ids), tile(id) }                 (données, voir swiss/source.js)
//   compute(around, pts) -> Uint32Array | Promise   (worker, thread natif ou appel direct)
//   cache { get(key), put(key, Uint32Array) }       (facultatif)
import { polygons, roofHeight } from "./buildings.js";
import { applyCorrection, eachCell, ringBox, tilesOf } from "./corrections.js";
import { conditions, exposure } from "./exposure.js";
import { buildGraph } from "./graph.js";
import { BRIDGE, COVERED, createNetwork } from "./network.js";
import { toLV95, toLonLat } from "./projection.js";
import { createRouter } from "./router.js";
import { MASK_VERSION, TILE, WORDS, computeMasks, decodeTile } from "./skymask.js";
import { sunPosition } from "./sun.js";

const MAX_TRIP = 6000; // mètres à vol d'oiseau : au-delà, trop de données à charger
const OPEN_SKY = new Uint32Array(WORDS);
export const inSwitzerland = (ll) => { const [e, n] = toLV95(ll); return e > 2485000 && e < 2834000 && n > 1075000 && n < 1296000; };

/** Empreinte des points d'une tuile : un masque enregistré ne vaut que pour exactement ces points. */
function fingerprint(pts) {
  let h = 2166136261;
  for (const v of new Uint32Array(pts.buffer)) h = Math.imul(h ^ v, 16777619);
  return (h >>> 0).toString(36);
}

export function createEngine({ source, compute = computeMasks, cache }) {
  let corrections = [], net = null, origin = [0, 0], loaded = new Set(), center = [8.2, 46.8], building = Promise.resolve();
  const geo = new Map(), masks = new Map(), pending = new Map();
  const xy = (id) => id.split("_").map(Number);
  const local = (ll) => { const [e, n] = toLV95(ll); return [e - origin[0], n - origin[1]]; };
  const lonLat = (x, y) => toLonLat([x + origin[0], y + origin[1]]);
  const tileOf = (i) => `${Math.floor((net.x[i] + origin[0]) / TILE)}_${Math.floor((net.y[i] + origin[1]) / TILE)}`;

  /* ---- relief ---- */
  const geometry = (id) => {
    if (!geo.has(id)) {
      if (geo.size > 60) geo.delete(geo.keys().next().value); // ~0.8 Mo par tuile
      const p = Promise.resolve(source.tile(id)).then((buf) => {
        if (!buf) return null;
        const t = decodeTile(buf);
        for (const c of corrections) if (c.tiles.has(id)) applyCorrection(t, id, c);
        return t;
      });
      p.catch(() => geo.delete(id));
      geo.set(id, p);
    }
    return geo.get(id);
  };
  const groundAt = async (x, y) => {
    const X = x + origin[0], Y = y + origin[1], tx = Math.floor(X / TILE), ty = Math.floor(Y / TILE);
    const t = await geometry(`${tx}_${ty}`);
    return t ? t.ground[Math.floor((Y - ty * TILE) / 2) * 128 + Math.floor((X - tx * TILE) / 2)] / 10 : NaN;
  };

  /* ---- masques ---- */
  const nearby = (id) => corrections.filter((c) => c.reach.has(id)).map((c) => c.id).sort().join("/");

  async function buildMask(id, network, fixes) {
    const [tx, ty] = xy(id), list = network.byTile.get(id), pts = new Float32Array(list.length * 4);
    for (let k = 0; k < list.length; k++) {
      const i = list[k], edge = network.edgeOf[i], flags = network.edges[edge][5];
      let deck = NaN;
      if (flags & BRIDGE) {
        // Le modèle de sol passe sous les ponts : on interpole entre les deux culées.
        const { pts: line } = network.lines[edge], f = (i - network.first[edge] + 0.5) / (network.first[edge + 1] - network.first[edge]);
        deck = (await groundAt(...line[0])) * (1 - f) + (await groundAt(...line.at(-1))) * f;
      }
      pts.set([network.x[i] + origin[0] - tx * TILE, network.y[i] + origin[1] - ty * TILE, deck, flags & COVERED], k * 4);
    }
    const key = [MASK_VERSION, id, fingerprint(pts), fixes].join("/"), saved = await cache?.get(key);
    if (saved) return saved;
    const around = [];
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) around.push(geometry(`${tx + i}_${ty + j}`));
    const m = await compute(await Promise.all(around), pts);
    await cache?.put(key, m);
    return m;
  }
  const ensureTile = (id) => {
    if (masks.has(id)) return Promise.resolve();
    if (!pending.has(id)) {
      const job = (async () => {
        // Une correction ou un nouveau réseau peut arriver pendant le calcul : on recommence alors.
        while (net.byTile.has(id)) {
          const network = net, fixes = nearby(id), m = await buildMask(id, network, fixes);
          if (network === net && fixes === nearby(id)) { masks.set(id, m); break; }
        }
      })().finally(() => pending.delete(id));
      pending.set(id, job);
    }
    return pending.get(id);
  };

  /* ---- réseau ---- */
  /** Tuiles à moins de `radius` mètres du segment reliant les points, les plus proches d'abord. */
  function tilesNear(points, radius) {
    const p = points.map(toLV95), a = p[0], b = p.at(-1), dx = b[0] - a[0], dy = b[1] - a[1], len2 = dx * dx + dy * dy, out = [];
    const f = (v) => Math.floor(v / TILE);
    for (let ty = f(Math.min(a[1], b[1]) - radius); ty <= f(Math.max(a[1], b[1]) + radius); ty++)
      for (let tx = f(Math.min(a[0], b[0]) - radius); tx <= f(Math.max(a[0], b[0]) + radius); tx++) {
        const x = (tx + 0.5) * TILE, y = (ty + 0.5) * TILE;
        const t = len2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / len2)) : 0;
        const d = Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
        if (d <= radius + TILE / 2) out.push({ id: `${tx}_${ty}`, d });
      }
    return out.sort((u, v) => u.d - v.d).map((t) => t.id);
  }
  /** Construit le réseau des km2 touchés par ces tuiles, en gardant l'existant s'il reste petit. */
  function ensureNetwork(tiles) {
    building = building.catch(() => {}).then(async () => {
      const need = new Set();
      for (const id of tiles) {
        const [tx, ty] = xy(id);
        for (const i of [0, 1]) for (const j of [0, 1]) need.add(`${Math.floor(((tx + i) * TILE - i) / 1000)}-${Math.floor(((ty + j) * TILE - j) / 1000)}`);
      }
      if (net && [...need].every((c) => loaded.has(c))) return;
      if (loaded.size + need.size <= 16) loaded.forEach((c) => need.add(c));
      // Le relief des tuiles voisines a aussi besoin des bâtiments : tout part en une seule demande.
      const wide = new Set(need);
      for (const id of tiles) {
        const [tx, ty] = xy(id);
        for (const i of [-1, 2]) for (const j of [-1, 2]) wide.add(`${Math.floor(((tx + i) * TILE) / 1000)}-${Math.floor(((ty + j) * TILE) / 1000)}`);
      }
      const cells = await source.cells([...need, ...[...wide].filter((c) => !need.has(c))]), ways = new Map();
      for (const c of cells.slice(0, need.size)) for (const w of c.ways) ways.set(w.id, w);
      const k = [...need].map((c) => c.split("-").map(Number));
      origin = [Math.min(...k.map((c) => c[0])) * 1000, Math.min(...k.map((c) => c[1])) * 1000];
      net = createNetwork(buildGraph([...ways.values()].sort((a, b) => a.id - b.id), origin), origin);
      loaded = need;
      masks.clear();
    });
    return building;
  }

  /** Charge le voisinage et calcule les masques (ou les relit du cache). onProgress(étape, fait, total) : "streets", puis "shade" */
  async function prepare(points, radius, { onProgress, signal, parallel = 4 } = {}) {
    const tiles = tilesNear(points, radius), ready = ensureNetwork(tiles);
    for (const id of tiles.slice(0, 24)) geometry(id).catch(() => {}); // le relief se charge pendant les rues
    onProgress?.("streets", 0, 0);
    await ready;
    const todo = tiles.filter((id) => net.byTile.has(id) && !masks.has(id)), total = todo.length;
    let done = 0;
    if (total) onProgress?.("shade", 0, total);
    await Promise.all(Array.from({ length: parallel }, async () => {
      while (todo.length && !signal?.aborted) {
        await ensureTile(todo.shift());
        onProgress?.("shade", ++done, total);
      }
    }));
  }

  const conditionsFor = (weather) => {
    const slots = new Map(), here = center;
    return (ms) => {
      const k = Math.floor(ms / 300000);
      if (!slots.has(k)) slots.set(k, conditions(ms, sunPosition(ms, ...here), weather(ms)));
      return slots.get(k);
    };
  };

  return {
    prepare, lonLat,
    get network() { return net; },
    /** Lieu de référence pour la position du soleil. */
    setCenter(ll) { center = ll; },
    sun: (ms) => sunPosition(ms, ...center),
    /** weather : (ms) => { dni, rain, windSpeed, windDirection }. Donner departure ou arrival, en ms. */
    async route({ from, to, departure, arrival, weather, prefs, onProgress }) {
      const a = toLV95(from), b = toLV95(to), span = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (span > MAX_TRIP) throw Object.assign(new Error("trajet trop long"), { code: "TOO_FAR" });
      center = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
      const reach = 300 + Math.min(900, (prefs.extraMinutes * 60 * (prefs.speed ?? 1.3)) / 2);
      await prepare([from, to], reach, { onProgress });
      const s = net.nearest(...local(from)), t = net.nearest(...local(to));
      if (s.distance > 300 || t.distance > 300) throw Object.assign(new Error("aucune rue proche"), { code: "NO_STREET" });
      // Point sans masque (loin du trajet) : supposé à découvert, sinon il paraîtrait idéal.
      const maskOf = (i) => { const m = masks.get(tileOf(i)); return m ? [m, net.slot[i]] : [OPEN_SKY, 0]; };
      const r = createRouter(net, maskOf, conditionsFor(weather)).route(s.sample, t.sample, { departure, arrival }, prefs);
      if (r) for (const p of [r.direct, r.comfort]) for (const q of p.points) q.lonLat ??= lonLat(q.x, q.y);
      return r;
    },
    /** Accès au relief, pour dessiner les ombres (shadow.js). */
    tileAt: (ll) => toLV95(ll).map((v) => Math.floor(v / TILE)).join("_"),
    tilesFor(id, radius) {
      const [tx, ty] = xy(id), out = [];
      for (let j = -radius; j <= radius; j++) for (let i = -radius; i <= radius; i++) out.push(geometry(`${tx + i}_${ty + j}`));
      return Promise.all(out);
    },
    /** Bâtiments du carré de tuiles : [{ height, coordinates }], hauteur en mètres et polygone en longitude/latitude. */
    async buildings(id, radius) {
      const [tx, ty] = xy(id), box = [tx - radius, ty - radius, tx + radius + 1, ty + radius + 1].map((v) => v * TILE);
      const [x0, y0, x1, y1] = box, ids = tilesOf([x0, y0, x1 - 1, y1 - 1]), cells = [], found = new Map();
      for (let y = Math.floor(y0 / 1000); y * 1000 < y1; y++) for (let x = Math.floor(x0 / 1000); x * 1000 < x1; x++) cells.push(`${x}-${y}`);
      const [streets, relief] = await Promise.all([source.cells(cells), Promise.all(ids.map(geometry))]);
      const tiles = new Map(ids.map((t, k) => [t, relief[k]]));
      const footprints = [...streets.flatMap((c) => c.buildings), ...corrections.filter((c) => c.kind === "building").map((c) => [[...c.ring, c.ring[0]]])];
      for (const rings of footprints) for (const polygon of polygons(rings)) {
        const [a, b, c, d] = ringBox(polygon[0]), x = (a + c) / 2, y = (b + d) / 2;
        if (x < x0 || x >= x1 || y < y0 || y >= y1) continue;
        const height = roofHeight(polygon[0], tiles);
        // À cheval sur deux carrés, un bâtiment figure dans les deux : la clé évite le doublon.
        if (height) found.set(polygon[0][0].join(), { height, coordinates: polygon.map((ring) => ring.map(toLonLat)) });
      }
      return [...found.values()];
    },
    /** Coins du carré de tuiles : nord-ouest, nord-est, sud-est, sud-ouest. */
    tileCorners(id, radius) {
      const [tx, ty] = xy(id), a = -radius, b = radius + 1;
      return [[a, b], [b, b], [b, a], [a, a]].map(([i, j]) => toLonLat([(tx + i) * TILE, (ty + j) * TILE]));
    },
    /** Remplace les corrections (voir corrections.js). Un id désigne toujours la même correction. */
    setCorrections(list) {
      const next = list.map(({ ring, ...rest }) => {
        const r = ring.map(toLV95), box = ringBox(r);
        return { ...rest, ring: r, tiles: new Set(tilesOf(box)), reach: new Set(tilesOf(box, 1)) };
      });
      const ids = (l) => new Set(l.map((c) => c.id)), a = ids(corrections), b = ids(next);
      const changed = [...corrections.filter((c) => !b.has(c.id)), ...next.filter((c) => !a.has(c.id))];
      corrections = next;
      for (const c of changed) {
        for (const id of c.tiles) geo.delete(id);
        for (const id of c.reach) masks.delete(id);
      }
    },
    /** Ce que le modèle connaît dans un contour : surfaces en m2, hauteur maximale en m. */
    async obstaclesIn(ring) {
      const r = ring.map(toLV95), out = { area: 0, trees: 0, buildings: 0, height: 0 };
      for (const id of tilesOf(ringBox(r))) {
        const t = await geometry(id);
        if (t) eachCell(id, r, (i) => {
          out.area += 0.25;
          if (t.top[i]) out.buildings += 0.25; else if (t.veg[i]) out.trees += 0.25;
          out.height = Math.max(out.height, t.top[i] / 4, t.veg[i] / 4);
        });
      }
      return out;
    },
    /** Exposition de tous les points déjà calculés (pour la carte). visit(point, soleil, pluie) */
    survey(ms, weather, visit) {
      const c = conditionsFor(weather)(ms), o = {};
      for (const [id, m] of masks) {
        const list = net.byTile.get(id);
        for (let k = 0; k < list.length; k++) {
          exposure(c, m, k, 0, 0, o);
          visit(list[k], o.sun, o.wet);
        }
      }
    },
  };
}
