// Toute la Suisse à la demande, lue directement chez swisstopo, OpenStreetMap et AWS Terrain Tiles.
// io : { range(url, a, b), json(url), post(url, query), png(url) -> {width, data RGBA}, store {get, put}, zip(buf), unzip(buf) }
import { toLonLat } from "../projection.js";
import { TILE } from "../skymask.js";
import { openCog } from "./cog.js";
import { cellOf, fetchCells } from "./osm.js";
import { buildHorizon, buildTile } from "./relief.js";

const RELIEF = 1, OSM = 1; // à augmenter si le format ou la construction change
const STAC = "https://data.geo.admin.ch/api/stac/v1/collections/";
const SETS = {
  surface: { id: "ch.swisstopo.swisssurface3d-raster", end: "_0.5_2056_5728.tif", level: 1, step: 1 },
  ground: { id: "ch.swisstopo.swissalti3d", end: "_2_2056_5728.tif", level: 0, step: 2 },
};

/** Mémoïse une fonction asynchrone par clé, avec oubli des plus anciennes. */
function memo(f, max) {
  const m = new Map();
  return (k) => {
    if (!m.has(k)) {
      const p = f(k);
      p.catch(() => m.delete(k));
      m.set(k, p);
      if (m.size > max) m.delete(m.keys().next().value);
    }
    return m.get(k);
  };
}

export function createSwissSource(io) {
  /* ---- catalogue : quel fichier couvre quel km2 ---- */
  const files = memo(async (cell) => {
    const saved = await io.store.get(`files/${cell}`);
    if (saved) return saved;
    const [x, y] = cell.split("-").map(Number), found = {};
    const box = [...toLonLat([x * 1000 + 300, y * 1000 + 300]), ...toLonLat([x * 1000 + 700, y * 1000 + 700])].map((v) => v.toFixed(5)).join();
    await Promise.all(Object.entries(SETS).map(async ([name, set]) => {
      const { features } = await io.json(`${STAC}${set.id}/items?bbox=${box}&limit=50`);
      for (const f of features) {
        const m = f.id.match(/_(\d{4})_(\d{4}-\d{4})$/);
        const href = Object.values(f.assets).find((a) => a.href.endsWith(set.end))?.href;
        if (m?.[2] === cell && href && m[1] > (found[name]?.year ?? "")) found[name] = { year: m[1], href };
      }
    }));
    if (found.surface && found.ground) await io.store.put(`files/${cell}`, found);
    return found;
  }, 400);
  const cog = memo((url) => openCog(url, io.range), 60);

  /** Lecteur d'altitude (x, y) => z sur un rectangle LV95, une fois les blocs chargés. */
  async function sampler(name, x0, y0, x1, y1) {
    const { level, step } = SETS[name], parts = new Map(), jobs = [];
    for (let cy = Math.floor(y0 / 1000); cy <= Math.floor(y1 / 1000); cy++)
      for (let cx = Math.floor(x0 / 1000); cx <= Math.floor(x1 / 1000); cx++) jobs.push((async () => {
        const file = (await files(`${cx}-${cy}`))[name];
        if (!file) return;
        const c = await cog(file.href), L = c.levels[level], blocks = new Map(), size = L.bw * step;
        parts.set(`${cx}-${cy}`, { blocks, bw: L.bw, size });
        const lo = (v, o) => Math.max(0, v - o * 1000), hi = (v, o) => Math.min(999.9, v - o * 1000);
        const get = [];
        for (let by = Math.floor((1000 - hi(y1, cy)) / size); by <= Math.floor((999.9 - lo(y0, cy)) / size); by++)
          for (let bx = Math.floor(lo(x0, cx) / size); bx <= Math.floor(hi(x1, cx) / size); bx++)
            get.push(c.block(level, bx, by).then((b) => blocks.set(by * 64 + bx, b)));
        await Promise.all(get);
      })());
    await Promise.all(jobs);
    let key = "", part;
    let lx = NaN, ly = NaN;
    return (x, y) => {
      const cx = Math.floor(x / 1000), cy = Math.floor(y / 1000);
      if (cx !== lx || cy !== ly) { lx = cx; ly = cy; key = `${cx}-${cy}`; part = parts.get(key); }
      if (!part) return NaN;
      const u = Math.floor((x - cx * 1000) / step), v = Math.floor((1000 - (y - cy * 1000) - 1e-6) / step), { bw } = part;
      const b = part.blocks.get(Math.floor(v / bw) * 64 + Math.floor(u / bw));
      const z = b ? b[(v % bw) * bw + (u % bw)] : NaN;
      return z > -1000 ? z : NaN;
    };
  }

  /* ---- montagnes : tuiles Terrarium, fines de près, grossières de loin ---- */
  const terrarium = memo((k) => io.png(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${k}.png`), 80);
  async function mountains(x, y) {
    const zones = [[12, 4500], [9, 35500]], img = new Map();
    const at = (z, X, Y) => {
      const [lon, lat] = toLonLat([X, Y]), n = 2 ** z, s = Math.sin((lat * Math.PI) / 180);
      return [((lon + 180) / 360) * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
    };
    await Promise.all(zones.flatMap(([z, r]) => {
      const a = at(z, x - r, y + r), b = at(z, x + r, y - r), jobs = [];
      for (let j = Math.floor(a[1]); j <= Math.floor(b[1]); j++) for (let i = Math.floor(a[0]); i <= Math.floor(b[0]); i++)
        jobs.push(terrarium(`${z}/${i}/${j}`).then((p) => img.set(`${z}/${i}/${j}`, p)));
      return jobs;
    }));
    return (X, Y, d) => {
      const z = d < 4000 ? 12 : 9, [u, v] = at(z, X, Y), p = img.get(`${z}/${Math.floor(u)}/${Math.floor(v)}`);
      if (!p) return -1e4;
      const o = (Math.floor((v % 1) * p.width) * p.width + Math.floor((u % 1) * p.width)) * 4;
      return p.data[o] * 256 + p.data[o + 1] + p.data[o + 2] / 256 - 32768;
    };
  }

  /* ---- OpenStreetMap : les demandes simultanées partent en une seule requête ---- */
  let queue = null;
  const cell = memo(async (id) => {
    const saved = await io.store.get(`osm/${OSM}/${id}`);
    if (saved) return saved;
    queue ??= { ids: [], result: new Promise((ok) => setTimeout(ok, 50)).then(() => {
      const { ids } = queue;
      queue = null;
      return fetchCells(ids, io.post);
    }) };
    queue.ids.push(id);
    const data = (await queue.result).get(id);
    await io.store.put(`osm/${OSM}/${id}`, data);
    return data;
  }, 60);

  return {
    /** Rues et bâtiments de plusieurs km2. */
    cells: (ids) => Promise.all(ids.map(cell)),
    /** Tuile de relief au format de skymask.js, ou null hors des données. */
    async tile(id) {
      const key = `relief/${RELIEF}/${id}`, saved = await io.store.get(key);
      if (saved) return io.unzip(saved);
      const [tx, ty] = id.split("_").map(Number), x = tx * TILE, y = ty * TILE, m = 4;
      const box = [x - m, y - m, x + TILE + m, y + TILE + m];
      const [ground, surface, height] = await Promise.all([sampler("ground", ...box), sampler("surface", ...box), mountains(x + 128, y + 128)]);
      if (Number.isNaN(ground(x + 128, y + 128)) && Number.isNaN(ground(x + 5, y + 5))) return null;
      const ids = [...new Set([[0, 1], [2, 1], [0, 3], [2, 3]].map(([i, j]) => cellOf(box[i], box[j])))];
      const footprints = (await Promise.all(ids.map(cell))).flatMap((c) => c.buildings).filter((rings) =>
        rings.some((r) => r.some((p) => p[0] > box[0] - 200 && p[0] < box[2] + 200 && p[1] > box[1] - 200 && p[1] < box[3] + 200)));
      const buf = buildTile(id, { ground, surface, footprints, horizon: buildHorizon(id, ground, height) });
      await io.store.put(key, await io.zip(buf));
      return buf;
    },
  };
}
