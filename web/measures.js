// Chronométrage sur un vrai téléphone (ticket 003) : ouvrir un lien de trajet avec ?mesures.
// Deux passages : le premier trajet, puis le même après rechargement de la page. Le texte se copie, rien n'est envoyé.
import { $, status } from "./dom.js";

const PASSES = 2, KEY = "measures"; // sessionStorage : survit au rechargement, pas à la fermeture de l'onglet
const round = (ms) => Math.round(ms / 100) / 10; // secondes
const megabytes = (n) => Math.round(n / 1e6);

/** À appeler avant createEngine : enveloppe les données et les calculs de la plateforme. again() : recharge le même trajet. */
export function createMeasures(platform, { threads, again }) {
  let start = 0, now = null;
  const load = () => JSON.parse(sessionStorage.getItem(KEY)) ?? [];

  /** Pour chaque étape : nombre d'appels, durée moyenne (attente comprise) et fin du dernier, depuis le départ. */
  const timed = (name, f) => async (...args) => {
    const pass = now, from = performance.now();
    try { return await f(...args); } finally {
      if (pass) {
        const s = (pass[name] ??= { count: 0, total: 0, last: 0 }), at = performance.now();
        s.count++;
        s.total += at - from;
        s.last = at - start;
      }
    }
  };
  const { source, compute } = platform;
  platform.source = { cells: timed("streets", source.cells), tile: timed("relief", source.tile) };
  const mask = timed("masks", compute);
  platform.compute = (around, points) => { if (now) now.points += points.length / 4; return mask(around, points); };
  document.addEventListener("visibilitychange", () => { if (now && document.hidden) now.hidden = true; });

  async function show(passes) {
    const { usage } = (await navigator.storage?.estimate?.()) ?? {};
    $("measures-text").value = JSON.stringify({
      device: navigator.userAgent, cores: navigator.hardwareConcurrency, threads,
      installed: matchMedia("(display-mode: standalone)").matches, storedMB: usage && megabytes(usage), passes,
    }, null, 1);
    $("measures").hidden = false;
  }
  $("measures-copy").onclick = async () => {
    $("measures-text").select(); // reste sélectionné si la copie est refusée
    try { await navigator.clipboard.writeText($("measures-text").value); status("lab.copied"); } catch { status("lab.select", true); }
  };

  return {
    start() {
      start = performance.now();
      now = load().length < PASSES ? { points: 0 } : null;
    },
    progress(stage) { if (now && stage === "shade") now.streetsReady ??= performance.now() - start; },
    /** result : { length } du trajet trouvé, ou { error }. */
    async end(result) {
      if (!now) return;
      const { streetsReady, points, hidden, ...steps } = now, total = performance.now() - start;
      now = null;
      const pass = { seconds: round(total), openedAfter: round(start), streetsReady: round(streetsReady ?? 0), points, ...result };
      for (const [k, s] of Object.entries(steps)) pass[k] = { count: s.count, meanMs: Math.round(s.total / s.count), lastAt: round(s.last) };
      if (hidden) pass.hidden = true; // écran éteint ou autre app : durée faussée
      const passes = [...load(), pass];
      sessionStorage.setItem(KEY, JSON.stringify(passes));
      if (result.error || passes.length >= PASSES) await show(passes); else again();
    },
  };
}
