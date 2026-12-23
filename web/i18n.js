// Textes de l'interface. Aucun texte visible dans le code : tout est dans lang/<langue>.json.
export const LANGUAGES = { de: "Deutsch", fr: "Français", it: "Italiano", en: "English" };
const FALLBACK = "en";
let lang = FALLBACK, texts = {};

export const language = () => lang;
export const locale = () => `${lang}-CH`;

export function pickLanguage(saved, preferred = navigator.languages) {
  return [saved, ...preferred.map((l) => l.slice(0, 2).toLowerCase())].find((l) => Object.hasOwn(LANGUAGES, l ?? "")) ?? FALLBACK;
}
export async function loadLanguage(next) {
  const r = await fetch(new URL(`./lang/${next}.json`, import.meta.url));
  if (!r.ok) throw new Error(`${r.status} lang/${next}`);
  [texts, lang] = [await r.json(), next];
  translatePage();
}
export const t = (key, values = {}) => (texts[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => values[k]);

/** data-i18n="clé" remplit le texte ; data-i18n-<attribut>="clé" remplit un attribut. */
function translatePage() {
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
  for (const name of ["placeholder", "aria-label", "content"])
    for (const el of document.querySelectorAll(`[data-i18n-${name}]`)) el.setAttribute(name, t(el.getAttribute(`data-i18n-${name}`)));
}
export const number = (v, digits = 0) => v.toLocaleString(locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const clock = (d) => new Date(d).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit", hour12: false });
export const longDate = (d) => new Date(d).toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" });
export const shortDate = (d) => new Date(d).toLocaleDateString(locale());
