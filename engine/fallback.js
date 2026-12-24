// Plusieurs sources pour la même donnée : on les essaie dans l'ordre, jusqu'à ce qu'une réponde.
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

/**
 * sources : fonctions (...args) => Promise, interchangeables, la préférée d'abord. Une source en panne lève une erreur.
 * Celle qui a répondu passe en tête pour les demandes suivantes : on n'attend pas à chaque fois une source en panne.
 * Si aucune ne répond après `rounds` tours, l'erreur porte `code`, que l'interface sait expliquer.
 */
export function createFallback(sources, { code, rounds = 2, pause = 2000 }) {
  let best = 0;
  return async (...args) => {
    const errors = [], start = best;
    for (let k = 0; k < rounds * sources.length; k++) {
      if (k && k % sources.length === 0) await sleep(pause);
      const i = (start + k) % sources.length;
      try {
        const value = await sources[i](...args);
        best = i;
        return value;
      } catch (e) { errors.push(e); }
    }
    throw Object.assign(new Error(`${code} : ${errors.map((e) => e.message).join(" ; ")}`), { code });
  };
}
