/** Petit magasin clé -> valeur sur IndexedDB. Sans stockage (navigation privée), tout marche sans cache. */
export function openStore(name) {
  const db = new Promise((ok, ko) => {
    const r = indexedDB.open(name, 2);
    r.onupgradeneeded = () => {
      // Version 2 : données lues à la volée ; l'ancien cache par zone ne sert plus.
      if (r.result.objectStoreNames.contains("files")) r.result.deleteObjectStore("files");
      r.result.createObjectStore("files");
    };
    r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result); };
    r.onerror = () => ko(r.error);
  });
  const run = async (mode, f) => {
    try {
      const store = (await db).transaction("files", mode).objectStore("files");
      return await new Promise((ok, ko) => {
        const r = f(store);
        r.onsuccess = () => ok(r.result);
        r.onerror = () => ko(r.error);
      });
    } catch (e) {
      console.warn("Stockage local indisponible", e);
    }
  };
  return {
    get: (k) => run("readonly", (s) => s.get(k)),
    put: (k, v) => run("readwrite", (s) => s.put(v, k)),
    clear: () => run("readwrite", (s) => s.clear()),
  };
}
export const STORE = "gps-for-feets";
