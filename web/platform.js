// Adaptateur navigateur : données et calculs en arrière-plan, stockage local.
// Une app mobile ou desktop fournit le même objet, avec son propre dossier et ses threads.
import { STORE, openStore } from "./store.js";

const start = (file) => new Worker(new URL(file, import.meta.url), { type: "module" });

function remote(file, methods) {
  const worker = start(file), waiting = new Map();
  let id = 0;
  worker.onmessage = ({ data }) => {
    const { ok, ko } = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error) ko(Object.assign(new Error(data.error), { code: data.code })); else ok(data.value);
  };
  return Object.fromEntries(methods.map((method) => [method, (arg) => new Promise((ok, ko) => {
    waiting.set(++id, { ok, ko });
    worker.postMessage({ id, method, arg });
  })]));
}

function workerPool(size) {
  const idle = Array.from({ length: size }, () => start("./mask-worker.js")), queue = [];
  const next = () => {
    if (!idle.length || !queue.length) return;
    const w = idle.pop(), { data, ok, ko } = queue.shift();
    const end = (f) => (e) => { idle.push(w); f(e); next(); };
    w.onmessage = end((e) => ok(e.data));
    w.onerror = end((e) => ko(new Error(e.message || "Calcul du masque interrompu")));
    w.postMessage(data);
  };
  return (around, pts) => new Promise((ok, ko) => { queue.push({ data: { around, pts }, ok, ko }); next(); });
}

export const threads = Math.max(1, Math.min(4, (navigator.hardwareConcurrency ?? 2) - 1));

export function browserPlatform() {
  const store = openStore(STORE);
  const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  return {
    source: remote("./data-worker.js", ["cells", "tile"]),
    compute: workerPool(threads),
    cache: {
      get: async (k) => { const b = await store.get(`mask/${k}`); return b && new Uint32Array(b); },
      put: (k, m) => store.put(`mask/${k}`, m.buffer),
    },
    clear: store.clear,
    /** Corrections de l'utilisateur : à part, pour survivre à l'effacement du cache. */
    corrections: {
      load: () => read("corrections") ?? read("corrections/sierre") ?? [],
      save: (list) => localStorage.setItem("corrections", JSON.stringify(list)),
    },
    consent: { load: () => read("consent"), save: (v) => localStorage.setItem("consent", JSON.stringify(v)) },
    language: { load: () => read("language"), save: (v) => localStorage.setItem("language", JSON.stringify(v)) },
    shadows: { load: () => read("shadows") ?? true, save: (v) => localStorage.setItem("shadows", JSON.stringify(v)) },
    buildings: { load: () => read("buildings") ?? false, save: (v) => localStorage.setItem("buildings", JSON.stringify(v)) },
    trip: { load: () => read("trip"), save: (v) => localStorage.setItem("trip", JSON.stringify(v)) },
    view: { load: () => read("view"), save: (v) => localStorage.setItem("view", JSON.stringify(v)) },
  };
}
