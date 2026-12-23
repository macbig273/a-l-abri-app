// Montagnes au loin : tuiles Terrarium (AWS), fines de près, grossières de loin.
import { toLonLat } from "../projection.js";
import { memo } from "./memo.js";

/** io : { png } (voir source.js) */
export function createMountains(io) {
  const terrarium = memo((k) => io.png(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${k}.png`), 80);
  /** Lecteur d'altitude (X, Y, distance) => z autour d'un point LV95. */
  return async function mountains(x, y) {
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
  };
}
