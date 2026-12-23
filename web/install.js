// Bouton « Installer l'app ». À appeler tôt : le navigateur n'annonce la possibilité qu'une fois.
import { $, status } from "./dom.js";

export function setupInstall() {
  let installer = null;
  const ios = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const installed = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  addEventListener("beforeinstallprompt", (ev) => { ev.preventDefault(); installer = ev; $("install").hidden = false; });
  addEventListener("appinstalled", () => { $("install").hidden = true; });
  $("install").hidden = !ios || installed; // Safari n'annonce rien : on explique la marche à suivre
  $("install").onclick = async () => {
    if (!installer) return status("install.ios");
    installer.prompt();
    await installer.userChoice;
    installer = null;
    $("install").hidden = true;
  };
}
