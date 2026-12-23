// Accord avant tout appel à un service externe. Sans lui, l'app ne contacte que son propre site.
import { LANGUAGES, language, loadLanguage, t } from "./i18n.js";

const VERSION = 1; // à augmenter si un service s'ajoute : l'accord est alors redemandé
const SERVICES = [
  ["OpenFreeMap", "consent.map"],
  ["OpenStreetMap (Overpass)", "consent.streets"],
  ["swisstopo (geo.admin.ch)", "consent.terrain"],
  ["AWS Terrain Tiles", "consent.mountains"],
  ["Open-Meteo", "consent.weather"],
];

/** Se termine quand la personne accepte. Un refus laisse l'écran ouvert, sans rien contacter. */
export function askConsent(dialog, store, saveLanguage) {
  if (store.load() === VERSION) return Promise.resolve();
  const $ = (name) => dialog.querySelector(`[data-consent="${name}"]`);
  const draw = () => $("services").replaceChildren(...SERVICES.map(([name, key]) => {
    const li = document.createElement("li"), b = document.createElement("b");
    b.textContent = name;
    li.append(b, t(key));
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
