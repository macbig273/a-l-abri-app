// Relief swisstopo : quel fichier couvre quel km2, et lecture des altitudes par blocs.
import { toLonLat } from "../projection.js";
import { openCog } from "./cog.js";
import { memo } from "./memo.js";

const STAC = "https://data.geo.admin.ch/api/stac/v1/collections/";
const SETS = {
  surface: { id: "ch.swisstopo.swisssurface3d-raster", end: "_0.5_2056_5728.tif", level: 1, step: 1 },
  ground: { id: "ch.swisstopo.swissalti3d", end: "_2_2056_5728.tif", level: 0, step: 2 },
};

/** io : { json, range, store } (voir source.js) */
export function createSwisstopo(io) {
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

  return { sampler };
}
