// Accès à la page et ligne d'état, partagés par les modules de l'interface.
import { t } from "./i18n.js";

export const $ = (id) => document.getElementById(id);

let said = [""]; // gardé pour pouvoir changer de langue
/** key : clé de traduction, ou "" pour effacer. */
export function status(key, error = false, values) {
  said = [key, error, values];
  $("status").textContent = key && t(key, values);
  $("status").classList.toggle("error", error);
}
export const translateStatus = () => status(...said);
