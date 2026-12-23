// Ombre ou pluie : quel mode suivre, et quelle météo supposer. Sans accès à la page.
import { CLEAR, rainy } from "./weather.js";

export const wet = (w) => w?.rain > 0.05;
const dull = (w) => wet(w) || w.dni <= 60; // pas de soleil dont se protéger
const WEST = 270; // vent supposé quand la prévision n'en donne pas

/**
 * @param choice "auto", "shade" ou "rain"
 * @param known (ms) => météo prévue, ou null si aucune prévision ne couvre cet instant
 * @param at instant choisi ; arriving : c'est une heure d'arrivée
 * @returns { mode, forecast, assumed, weather } : mode suivi, prévision à cet instant, météo supposée
 *          contre la prévision (null, "rain" ou "sun"), et météo à utiliser à chaque instant
 */
export function readSky({ choice, known, at, arriving = false }) {
  const forecast = known(at);
  // Choix automatique : la pluie l'emporte s'il en tombe dans la demi-heure du trajet.
  const soon = () => [0, 15, 30].some((min) => wet(known(at + (arriving ? -min : min) * 60000)));
  const mode = choice === "auto" ? (soon() ? "rain" : "shade") : choice;
  return {
    mode, forecast,
    assumed: choice === "rain" && !wet(forecast) ? "rain" : choice === "shade" && forecast && dull(forecast) ? "sun" : null,
    /** Un mode choisi à la main vaut même si la météo prévue n'y correspond pas. */
    weather(ms) {
      const w = known(ms) ?? CLEAR;
      if (choice === "rain" && !wet(w)) return rainy(w.windSpeed ? w.windDirection : WEST);
      if (choice === "shade" && dull(w)) return CLEAR;
      return w;
    },
  };
}
