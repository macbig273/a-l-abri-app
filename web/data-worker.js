// Télécharge et construit le relief et les rues, hors du fil de l'interface.
import { createSwissSource } from "../engine/swiss/source.js";
import { STORE, openStore } from "./store.js";

const get = async (url, options) => {
  for (let k = 0; ; k++) {
    try {
      const r = await fetch(url, options);
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return r;
    } catch (e) {
      if (k === 2) throw e;
      await new Promise((ok) => setTimeout(ok, 600 * (k + 1)));
    }
  }
};
const pipe = (buf, stream) => new Response(new Blob([buf]).stream().pipeThrough(stream)).arrayBuffer();

const source = createSwissSource({
  range: async (url, a, b) => (await get(url, { headers: { Range: `bytes=${a}-${b - 1}` } })).arrayBuffer(),
  json: async (url) => (await get(url)).json(),
  post: async (url, query) => {
    const r = await fetch(url, { method: "POST", body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    return r.json();
  },
  png: async (url) => {
    const img = await createImageBitmap(await (await get(url)).blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
    const g = new OffscreenCanvas(img.width, img.height).getContext("2d", { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    return { width: img.width, data: g.getImageData(0, 0, img.width, img.height).data };
  },
  zip: (buf) => pipe(buf, new CompressionStream("gzip")),
  unzip: (buf) => pipe(buf, new DecompressionStream("gzip")),
  store: openStore(STORE),
});

onmessage = async ({ data: { id, method, arg } }) => {
  try {
    const value = await source[method](arg);
    postMessage({ id, value }, value instanceof ArrayBuffer ? [value] : []);
  } catch (e) {
    postMessage({ id, error: e.message, code: e.code });
  }
};
