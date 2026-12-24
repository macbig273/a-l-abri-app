// Accord avant tout appel à un service externe. Sans lui, l'app ne contacte que son propre site.
import { LANGUAGES, language, loadLanguage, t } from "./i18n.js";

const VERSION = 2; // à augmenter si un service s'ajoute : l'accord est alors redemandé
/** Nom affiché, texte, et serveurs contactés : tests/consent.test.js vérifie qu'aucun ne manque. */
export const SERVICES = [
  ["OpenFreeMap", "consent.map", ["tiles.openfreemap.org"]],
  ["OpenStreetMap (Overpass)", "consent.streets", ["overpass.osm.ch", "ovp.dresel.systems", "overpass.private.coffee"]],
  ["swisstopo (geo.admin.ch)", "consent.terrain", ["data.geo.admin.ch", "wmts.geo.admin.ch", "api3.geo.admin.ch"]],
  ["AWS Terrain Tiles", "consent.mountains", ["s3.amazonaws.com"]],
  ["Open-Meteo", "consent.weather", ["api.open-meteo.com"]],
];

/** Se termine quand la personne accepte. Un refus laisse l'écran ouvert, sans rien contacter. */
export function askConsent(dialog, store, saveLanguage) {
  if (store.load() === VERSION) return Promise.resolve();
  const $ = (name) => dialog.querySelector(`[data-consent="${name}"]`);
  const draw = () => $("services").replaceChildren(...SERVICES.map(([name, key, hosts]) => {
    const li = document.createElement("li"), b = document.createElement("b"), small = document.createElement("span");
    b.textContent = name;
    small.className = "fine";
    small.textContent = ` (${hosts.join(", ")})`;
    li.append(b, t(key), small);
    return li;
  }));
  $("lang").replaceChildren(...Object.entries(LANGUAGES).map(([k, name]) => new Option(name, k)));
  $("lang").value = language();
  $("lang").oninput = () => loadLanguage($("lang").value).then(() => { saveLanguage(language()); draw(); }, (e) => console.error(e));
  draw();
  dialog.oncancel = (ev) => ev.preventDefault(); // Échap ne vaut ni oui ni non
  dialog.showModal();
  return new Promise((ok) => {
    $("no").onclick = () => { $("refused").hidden = false; };
    $("yes").onclick = () => { store.save(VERSION); dialog.close(); ok(); };
  });
}
