// Rues et bâtiments OpenStreetMap, par carrés de 1 km (LV95), via Overpass.
import { createFallback } from "../fallback.js";
import { toLV95, toLonLat } from "../projection.js";
import { memo } from "./memo.js";

const KEEP = ["highway", "footway", "foot", "access", "covered", "tunnel", "bridge", "sidewalk", "sidewalk:left", "sidewalk:right", "sidewalk:both"];

export const cellOf = (e, n) => `${Math.floor(e / 1000)}-${Math.floor(n / 1000)}`;

/** Range une réponse Overpass par carré. Une voie figure en entier dans chaque carré qu'elle touche. */
export function splitCells(elements, ids) {
  const cells = new Map(ids.map((id) => [id, { ways: [], buildings: [], marked: [] }]));
  const nodes = new Map(), lines = new Map(), marked = new Set(), members = new Set();
  for (const e of elements) {
    if (e.type === "node") {
      nodes.set(e.id, toLV95([e.lon, e.lat]));
      if (["crossing", "traffic_signals"].includes(e.tags?.highway)) marked.add(e.id);
    } else if (e.type === "way") lines.set(e.id, e.nodes);
    else for (const m of e.members) members.add(m.ref);
  }
  const put = (pts, kind, item) => {
    const xs = pts.map((p) => p[0] / 1000), ys = pts.map((p) => p[1] / 1000);
    for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++)
      for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x++) cells.get(`${x}-${y}`)?.[kind].push(item);
  };
  const at = (list) => list.map((n) => nodes.get(n));
  for (const e of elements) {
    if (e.type === "way" && e.tags?.highway && e.nodes.length > 1 && e.nodes.every((n) => nodes.has(n))) {
      const tags = Object.fromEntries(KEEP.filter((k) => e.tags[k]).map((k) => [k, e.tags[k]])), pts = at(e.nodes);
      put(pts, "ways", { id: e.id, tags, nodes: e.nodes, pts, marked: e.nodes.filter((n) => marked.has(n)) });
    }
    // La requête omet les étiquettes des bâtiments : sans étiquette, c'en est un, ou le morceau d'une relation.
    if (e.type !== "node" && (e.tags ? e.tags.building && e.tags.building !== "no" : !members.has(e.id))) {
      // Contour et cours intérieures : le remplissage pair-impair suffit.
      const rings = e.type === "way" ? [e.nodes]
        : e.type === "relation" ? stitch(e.members.filter((m) => m.type === "way").map((m) => lines.get(m.ref)).filter(Boolean)) : [];
      const good = rings.filter((r) => r.length > 3 && r.every((n) => nodes.has(n))).map(at);
      if (good.length) put(good.flat(), "buildings", good);
    }
  }
  return cells;
}

/** Raccorde les morceaux d'un multipolygone en anneaux fermés. */
function stitch(parts) {
  const rings = [], open = parts.map((p) => [...p]);
  while (open.length) {
    const ring = open.pop();
    while (ring[0] !== ring.at(-1)) {
      const i = open.findIndex((p) => p[0] === ring.at(-1) || p.at(-1) === ring.at(-1));
      if (i < 0) break;
      const p = open.splice(i, 1)[0];
      if (p[0] !== ring.at(-1)) p.reverse();
      ring.push(...p.slice(1));
    }
    rings.push(ring);
  }
  return rings;
}

/** Carrés -> boîtes « sud,ouest,nord,est », une par suite de carrés voisins sur la même ligne. */
export function boxes(ids) {
  const xy = ids.map((id) => id.split("-").map(Number)).sort((a, b) => a[1] - b[1] || a[0] - b[0]), runs = [];
  for (const [x, y] of xy) {
    const r = runs.at(-1);
    if (r && r.y === y && r.x1 === x) r.x1++; else runs.push({ y, x0: x, x1: x + 1 });
  }
  return runs.map(({ y, x0, x1 }) => {
    // Le quadrillage suisse est légèrement tourné par rapport aux méridiens : on prend l'enveloppe.
    const c = [[x0, y], [x1, y], [x0, y + 1], [x1, y + 1]].map(([a, b]) => toLonLat([a * 1000, b * 1000]));
    const lon = c.map((q) => q[0]), lat = c.map((q) => q[1]);
    return [Math.min(...lat), Math.min(...lon), Math.max(...lat), Math.max(...lon)].map((v) => v.toFixed(5)).join();
  });
}

/** Les serveurs n'étant pas compressés, on laisse de côté tout ce qui ne sert pas (étiquettes des bâtiments, surtout). */
const queryFor = (ids) => {
  const b = boxes(ids), all = (f) => b.map((x) => `${f}(${x});`).join("");
  return `[out:json][timeout:25];(${all('way["highway"]')})->.h;(${all('way["building"]["building"!="no"]')}${all('relation["building"]["building"!="no"]')})->.b;`
    + '.h out body;node(w.h)["highway"~"^(crossing|traffic_signals)$"];out body;.b out skel;(.b;)->.r;rel.r;way(r)->.m;.m out skel;(node(w.h);node(w.b);node(w.m););out skel qt;';
};

/** Une source de rues : (ids, post) => Map(carré -> { ways, buildings, marked }). Celle-ci interroge un serveur Overpass. */
const overpass = (url) => async (ids, post) => {
  const r = await post(url, queryFor(ids));
  if (r.remark?.includes("error")) throw new Error(`${url} : ${r.remark}`);
  return splitCells(r.elements, ids);
};

// Par ordre de préférence. Une source ajoutée ou retirée ici l'est aussi dans web/consent.js et LICENSES.md.
// Choisir des serveurs qui acceptent les apps : overpass-api.de le déconseille.
const SOURCES = [
  overpass("https://overpass.osm.ch/api/interpreter"), // association OSM suisse
  overpass("https://ovp.dresel.systems/api/interpreter"),
  overpass("https://overpass.private.coffee/api/interpreter"),
];

/** Par paquets, l'un après l'autre : ces serveurs sont bénévoles et limitent les requêtes simultanées. */
async function fetchCells(ids, fetchSome) {
  const out = new Map(), sorted = [...ids].sort();
  for (let i = 0; i < sorted.length; i += 9) for (const [k, v] of await fetchSome(sorted.slice(i, i + 9))) out.set(k, v);
  return out;
}

/**
 * Rues et bâtiments d'un carré, gardés sur l'appareil. Les demandes simultanées partent en une seule requête.
 * io : { post, store } (voir source.js)
 */
export function createStreets(io, version) {
  const read = createFallback(SOURCES, { code: "STREETS_DOWN" });
  let queue = null;
  return memo(async (id) => {
    const saved = await io.store.get(`osm/${version}/${id}`);
    if (saved) return saved;
    queue ??= { ids: [], result: new Promise((ok) => setTimeout(ok, 50)).then(() => {
      const { ids } = queue;
      queue = null;
      return fetchCells(ids, (some) => read(some, io.post));
    }) };
    queue.ids.push(id);
    const data = (await queue.result).get(id);
    await io.store.put(`osm/${version}/${id}`, data);
    return data;
  }, 60);
}
