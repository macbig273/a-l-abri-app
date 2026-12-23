// Ombres dessinées sur la carte : grille grossière pendant qu'on bouge le curseur, fine ensuite.
import { foliage } from "../engine/exposure.js";

export function createShadowLayer(map, area, radius, onMove) {
  const near = () => map.getZoom() >= 14; // de plus loin, on téléchargerait trop pour rien
  const worker = new Worker(new URL("./shadow-worker.js", import.meta.url), { type: "module" });
  const canvas = document.createElement("canvas"), side = 2 * radius + 3;
  let anchor = null, ms = null, busy = false, dirty = false, fine = null, id = 0, visible = true, loading = 0;

  const paint = (cells, n) => {
    canvas.width = canvas.height = n;
    const g = canvas.getContext("2d"), img = g.createImageData(n, n), px = new Uint32Array(img.data.buffer);
    const rgba = (a) => (Math.round(a * 255) << 24 | 0x4a321c) >>> 0; // bleu nuit
    const tone = [0, rgba(0.2 + 0.2 * foliage(ms)), rgba(0.5)];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) px[(n - 1 - r) * n + c] = tone[cells[r * n + c]];
    g.putImageData(img, 0, 0);
    map.getSource("shadows")?.updateImage({ url: canvas.toDataURL(), coordinates: anchor.corners });
  };
  const ask = (cell) => {
    busy = true;
    dirty = false;
    worker.postMessage({ id: ++id, sun: area.sun(ms), cell });
  };
  worker.onmessage = ({ data }) => {
    busy = false;
    if (data.id !== id || !visible) return;
    paint(data.cells, Math.sqrt(data.cells.length));
    if (dirty) ask(2);
  };
  const redraw = () => {
    if (!anchor || ms === null || !visible) return;
    if (busy) dirty = true; else ask(2);
    clearTimeout(fine);
    fine = setTimeout(() => ask(1), 250);
  };
  /** Charge le relief autour du centre de la carte, si on a changé de tuile. */
  async function follow(force = false) {
    onMove();
    if (!visible || !near()) return;
    const at = area.tileAt(map.getCenter().toArray());
    if (!force && anchor?.id === at) return;
    const turn = ++loading, tiles = await area.tilesFor(at, radius + 1).catch((e) => { console.warn(e); return null; });
    if (turn !== loading || !tiles) return;
    anchor = { id: at, corners: area.tileCorners(at, radius) };
    id++; // un rendu en cours porterait sur l'ancien endroit
    busy = false;
    worker.postMessage({ tiles, side });
    redraw();
  }
  map.on("moveend", () => follow());
  return {
    setTime(t) { ms = t; redraw(); },
    setVisible(v) { visible = v; map.setLayoutProperty("shadows", "visibility", v ? "visible" : "none"); if (v) follow().then(redraw); },
    reload: () => follow(true),
  };
}
