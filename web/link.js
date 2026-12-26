// Un trajet dans une adresse web : #from=46.29,7.53,Gare&to=…&leave=11:00&extra=5&mode=shade
// Après # et non ? : le navigateur n'envoie jamais cette partie au serveur, les lieux restent entre ceux qui ont le lien.
import { inSwitzerland } from "../engine/index.js";

const MODES = ["auto", "shade", "rain"], WHEN = ["leave", "arrive"];
const SLACK_MAX = 30; // comme le curseur de la page

/** Les adresses gardent leur nom ; les autres points n'ont que leurs coordonnées, au mètre près. */
export function writeLink({ places, labels, when, time, slack, mode }) {
  const point = (which) => [places[which][1].toFixed(5), places[which][0].toFixed(5),
    ...(typeof labels[which] === "string" ? [encodeURIComponent(labels[which])] : [])].join(",");
  const bits = [`from=${point("from")}`, `to=${point("to")}`];
  if (WHEN.includes(when)) bits.push(`${when}=${time}`);
  bits.push(`extra=${slack}`, `mode=${mode}`);
  return `#${bits.join("&")}`;
}

/** Inverse de writeLink, ou null si le départ ou l'arrivée manque ou sort de Suisse. Le reste a une valeur par défaut. */
export function readLink(hash) {
  const params = new URLSearchParams(hash.replace(/^#/, "")), places = {}, labels = {};
  for (const which of ["from", "to"]) {
    const [, lat, lon, name] = /^(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)(?:,(.*))?$/.exec(params.get(which) ?? "") ?? [];
    places[which] = [Number(lon), Number(lat)];
    if (!lat || !inSwitzerland(places[which])) return null;
    labels[which] = name?.slice(0, 100) || { key: "map.point" };
  }
  const when = WHEN.find((k) => /^([01]\d|2[0-3]):[0-5]\d$/.test(params.get(k))) ?? "now";
  const extra = params.get("extra"), mode = params.get("mode");
  return {
    places, labels, when, time: params.get(when),
    slack: /^\d+$/.test(extra) ? Math.min(Number(extra), SLACK_MAX) : 5,
    mode: MODES.includes(mode) ? mode : "auto",
  };
}
