// Toute la Suisse à la demande, lue directement chez swisstopo, OpenStreetMap et AWS Terrain Tiles.
// io : { range(url, a, b), json(url), post(url, query), png(url) -> {width, data RGBA}, store {get, put}, zip(buf), unzip(buf) }
import { TILE } from "../skymask.js";
import { cellOf, createStreets } from "./osm.js";
import { buildHorizon, buildTile } from "./relief.js";
import { createSwisstopo } from "./swisstopo.js";
import { createMountains } from "./terrarium.js";

const RELIEF = 1, OSM = 1; // à augmenter si le format ou la construction change

export function createSwissSource(io) {
  const { sampler } = createSwisstopo(io), mountains = createMountains(io), cell = createStreets(io, OSM);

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
