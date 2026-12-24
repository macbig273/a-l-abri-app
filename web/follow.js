// Suivi d'un trajet choisi : il est verrouillé, la carte suit la position et montre ce qu'il reste à marcher.
import { createProgress } from "../engine/progress.js";
import { $ } from "./dom.js";
import { clock, number, t } from "./i18n.js";
import { EMPTY, pathFeatures } from "./kinds.js";

const NEAR = 25, LOST = 40; // mètres : arrivé, et hors du trajet
const FORGET = 6 * 36e5; // un suivi interrompu plus longtemps n'est pas repris

/**
 * store : { load(), save() }, pour reprendre le suivi si le téléphone ferme l'app dans la poche.
 * onChange(actif) : au début et à la fin, pour verrouiller ou rendre le reste de l'écran.
 */
export function createFollow({ view, store, onChange }) {
  const { map, setData } = view;
  let trip = null, locate = null, here = null, watch = null, pin = null, centred = true, problem = "";

  function draw() {
    if (!trip) return;
    const { route } = trip, index = here?.index ?? 0;
    setData("path", pathFeatures(route.points.slice(index)));
    setData("other", index ? pathFeatures(route.points.slice(0, index + 1)) : EMPTY); // déjà parcouru
    const left = here?.left ?? route.length, minutes = route.minutes * (left / route.length), arrived = here && left < NEAR && here.off < LOST;
    $("follow-left").textContent = arrived ? t("follow.arrived") : t("route.size", { min: Math.ceil(minutes), m: number(Math.round(left / 10) * 10) });
    $("follow-eta").textContent = arrived ? "" : t("follow.eta", { time: clock(Date.now() + minutes * 60000) });
    $("follow-bar").value = 1 - left / route.length;
    const lost = here && here.off > Math.max(LOST, here.accuracy);
    $("follow-text").textContent = problem ? t(problem) : !here ? t("locate.searching") : lost ? t("follow.lost", { m: number(Math.round(here.off / 10) * 10) }) : "";
    $("follow-centre").hidden = centred || !here;
  }
  function centre() {
    centred = true;
    if (here) map.easeTo({ center: here.lonLat, zoom: Math.max(map.getZoom(), 16.5), duration: 600 });
    draw();
  }
  function moved({ coords }) {
    const lonLat = [coords.longitude, coords.latitude];
    here = { lonLat, accuracy: coords.accuracy, ...locate(lonLat) };
    problem = "";
    if (!pin) {
      const el = document.createElement("div");
      el.className = "pin me";
      pin = view.addPin(el, lonLat, false);
    }
    pin.setLngLat(lonLat);
    if (centred) centre(); else draw();
  }
  /** Le téléphone coupe la position écran éteint : on la redemande à chaque retour. */
  function listen() {
    navigator.geolocation?.clearWatch(watch);
    if (!navigator.geolocation) { problem = "locate.unavailable"; return draw(); }
    watch = navigator.geolocation.watchPosition(moved, (e) => {
      problem = e.code === 1 ? "follow.denied" : "locate.searching";
      draw();
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
  }
  function show(on) {
    $("follow").hidden = !on;
    $("main").hidden = on;
    $("panel").classList.toggle("following", on);
    onChange(on);
  }
  function begin(next) {
    trip = next;
    locate = createProgress(trip.route.points, trip.route.length);
    here = null;
    centred = true;
    problem = "";
    show(true);
    listen();
    draw();
  }

  map.on("dragstart", () => { if (trip) { centred = false; draw(); } });
  document.addEventListener("visibilitychange", () => { if (trip && !document.hidden) listen(); });
  $("follow-centre").onclick = centre;
  $("follow-stop").onclick = () => {
    navigator.geolocation?.clearWatch(watch);
    pin?.remove();
    trip = here = pin = null;
    store.save(null);
    show(false);
  };

  return {
    get active() { return Boolean(trip); },
    draw,
    /** places : départ et arrivée (places.js), rendus par resume() si l'app a été fermée entre-temps. */
    start({ points, length, minutes }, places) {
      const route = { length, minutes, points: points.map(({ lonLat, sun, glare, wet }) => ({ lonLat, sun, glare, wet })) };
      const next = { route, places, since: Date.now() };
      store.save(next);
      begin(next);
    },
    /** Reprend le suivi en cours à la dernière fermeture. Renvoie ses lieux, ou null. */
    resume() {
      const saved = store.load();
      if (!saved || Date.now() - saved.since > FORGET) return null;
      begin(saved);
      return saved.places;
    },
  };
}
