// Assemble l'app : heure, météo, calcul des trajets et réglages. Chaque partie de l'écran a son module.
import { createEngine } from "../engine/index.js";
import { createBuildingsLayer } from "./buildings-layer.js";
import { askConsent } from "./consent.js";
import { $, status, translateStatus } from "./dom.js";
import { createFixes } from "./fixes.js";
import { createFollow } from "./follow.js";
import { LANGUAGES, language, loadLanguage, longDate, number, pickLanguage, t } from "./i18n.js";
import { setupInstall } from "./install.js";
import { COLORS, EMPTY } from "./kinds.js";
import { readLink, writeLink } from "./link.js";
import { createMapView } from "./map-view.js";
import { createMeasures } from "./measures.js";
import { readSky, wet } from "./mode.js";
import { createPlaces } from "./places.js";
import { browserPlatform, threads } from "./platform.js";
import { createRoutesView } from "./routes-view.js";
import { createShadowLayer } from "./shadow-layer.js";
import { createWaiting } from "./waiting.js";
import { CLEAR, fetchForecast, rainy } from "./weather.js";

const LAYER_ZOOM = 14;
const state = { forecast: null, when: "now", at: Date.now(), mode: "auto", shadows: null, buildings: false, run: 0 };
const platform = browserPlatform(), waiting = createWaiting($("waiting"));
let area, view, places, fixes, follow, routesView, shadows, buildings;

/* ---------- heure et météo ---------- */
const HOUR = 36e5;
// Outils d'essai (date, météo simulée, exposition des rues) : ouvrir la page avec ?essais
const asked = new URLSearchParams(location.search), lab = asked.has("essais");
/** Le trajet entré, à mettre au bout de l'adresse (link.js). */
const tripLink = () => writeLink({ ...places.save(), when: state.when, time: $("time").value, slack: $("slack").value, mode: state.mode });
const measures = asked.has("mesures")
  ? createMeasures(platform, { threads, again() { history.replaceState(null, "", tripLink()); location.reload(); } }) : null;

/** Instant choisi : départ, ou arrivée si le choix « Arriver à » est actif. */
const moment = () => state.at;
const pad = (n) => String(n).padStart(2, "0");
function setTime(ms) {
  const d = new Date(ms);
  state.at = ms;
  $("time").value = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
/** Heure saisie : aujourd'hui, ou demain si elle est passée depuis plus d'une heure. */
function readTime() {
  const [h, m] = $("time").value.split(":").map(Number);
  if (!Number.isFinite(m)) return; // champ vidé : on garde l'heure d'avant
  const now = new Date(), on = (days) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, h, m).getTime();
  const later = Number($("day").value);
  state.at = on(later || (on(0) < now - HOUR ? 1 : 0));
}

/** null si aucune prévision ne couvre cet instant. Les outils d'essai peuvent simuler la météo. */
const known = (ms) => {
  const simulated = $("weather").value;
  if (simulated === "clear") return CLEAR;
  if (simulated === "rain") return rainy(Number($("wind").value));
  return state.forecast?.at(ms) ?? null;
};
const sky = () => readSky({ choice: state.mode, known, at: moment(), arriving: state.when === "arrive" });

/** Prévision du lieu, redemandée si elle date ou si on s'est éloigné de plus de ~5 km. */
async function updateForecast(at = places.from ?? view.center()) {
  const f = state.forecast;
  if (f && Date.now() - f.fetched < 15 * 60000 && Math.hypot((f.place[0] - at[0]) * 0.69, f.place[1] - at[1]) < 0.045) return;
  try { state.forecast = { ...(await fetchForecast(at)), place: at }; } catch (e) { console.warn(e); }
}

function showSky() {
  const ms = moment(), sun = area.sun(ms), { mode, forecast: w, assumed } = sky();
  const dial = $("dial"), night = sun.elevation <= 0;
  dial.hidden = false;
  dial.classList.toggle("night", night);
  dial.style.setProperty("--az", `${sun.azimuth}deg`);
  dial.querySelector("span").textContent = night ? t("sun.night") : `${Math.round(sun.elevation)}°`;
  dial.setAttribute("aria-label", night ? t("sun.set") : t("sun.direction", { deg: Math.round(sun.azimuth) }));
  shadows?.setTime(ms);
  showLayers();
  for (const b of $("mode").children) b.setAttribute("aria-pressed", b.value === state.mode);
  $("mode").children[0].textContent = t(mode === "rain" ? "mode.autoRain" : "mode.autoShade");
  $("time").hidden = state.when === "now";
  $("slack-out").textContent = $("slack").value === "0" ? t("slack.none") : t("slack.value", { n: $("slack").value });
  $("wind-line").hidden = $("weather").value !== "rain";
  const parts = [];
  if (new Date(ms).toDateString() !== new Date().toDateString()) parts.push(longDate(ms));
  if (night) parts.push(t("sun.set"));
  if (!w) parts.push(t("sky.unknown"));
  else if (wet(w)) parts.push(t("sky.rain", { rain: number(w.rain, 1), wind: Math.round(w.windSpeed * 3.6) }));
  else parts.push(t(night ? "sky.dry" : w.dni > 300 ? "sky.clear" : w.dni > 60 ? "sky.hazy" : "sky.overcast"));
  if (assumed === "rain") parts.push(t("mode.asIfRain"));
  if (assumed === "sun" && !night) parts.push(t("mode.asIfSun"));
  const text = parts.join(", ");
  $("sky").textContent = `${text[0].toLocaleUpperCase()}${text.slice(1)}.`;
}
/** Les ombres du soleil suivent le mode : inutiles contre la pluie, et la nuit elles noirciraient toute la carte.
    Le bouton sur la carte les masque pour mieux voir le trajet ; le calcul, lui, ne change pas. */
function showLayers() {
  const useful = sky().mode === "shade" && area.sun(moment()).elevation > 0, wanted = platform.shadows.load(), on = useful && wanted;
  $("shadows").hidden = !useful;
  $("shadows").setAttribute("aria-pressed", wanted);
  const solid = platform.buildings.load();
  $("buildings").setAttribute("aria-pressed", solid);
  $("zoom-hint").hidden = !(on || solid) || !view || view.map.getZoom() >= LAYER_ZOOM;
  if (shadows && on !== state.shadows) shadows.setVisible(state.shadows = on);
  if (buildings && solid !== state.buildings) buildings.setVisible(state.buildings = solid);
}

/* ---------- itinéraires ---------- */
/** Outil d'essai : colore les rues déjà calculées. */
function drawShade() {
  if (!$("shade").checked) return view?.setData("shade", EMPTY);
  const lines = { shelter: [], sun: [], wet: [] }, n = area.network;
  if (n) area.survey(moment(), sky().weather, (s, sun, wet) => {
    const h = 1.5, k = wet > 0.25 ? "wet" : sun > 0.35 ? "sun" : "shelter";
    lines[k].push([area.lonLat(n.x[s] - n.hx[s] * h, n.y[s] - n.hy[s] * h), area.lonLat(n.x[s] + n.hx[s] * h, n.y[s] + n.hy[s] * h)]);
  });
  view?.setData("shade", { type: "FeatureCollection", features: Object.entries(lines).map(([k, coordinates]) =>
    ({ type: "Feature", properties: { color: COLORS[k] }, geometry: { type: "MultiLineString", coordinates } })) });
}

/** Le message le plus utile pour une erreur de calcul ou de chargement. */
function reason({ code }) {
  if (["TOO_FAR", "NO_STREET"].includes(code)) return `route.${code}`;
  if (!navigator.onLine) return "route.offline";
  return code === "STREETS_DOWN" ? "route.STREETS_DOWN" : "route.failed";
}

async function refresh(fit = false) {
  showSky();
  if (follow.active) return; // trajet verrouillé
  if (!places.from || !places.to) return drawShade();
  await updateForecast(places.from);
  const run = ++state.run, at = moment(), arriving = state.when === "arrive", { mode, weather } = sky();
  const prefs = { sun: Number($("sun").value || (mode === "shade" ? 0.7 : 0)), glare: 3, rain: 3, extraMinutes: Number($("slack").value) };
  status("");
  $("retry").hidden = $("follow-start").disabled = true;
  waiting.start();
  measures?.start();
  try {
    const routes = await area.route({
      from: places.from, to: places.to, [arriving ? "arrival" : "departure"]: at, weather, prefs,
      onProgress(...step) {
        if (run !== state.run) return;
        waiting.progress(...step);
        measures?.progress(...step);
      },
    });
    if (run !== state.run) return;
    if (!routes) { $("go").hidden = true; return status("route.none", true); }
    const late = arriving && routes.direct.departure < Date.now() - 60000;
    status(late ? "route.late" : "", late);
    routesView.show({ ...routes, sun: prefs.sun });
    $("go").hidden = $("follow-start").disabled = false;
    measures?.end({ length: Math.round(routes.comfort.length) });
    drawShade();
    if (fit) view.fit([...routes.comfort.points, ...routes.direct.points].map((p) => p.lonLat));
  } catch (e) {
    console.error(e);
    if (run !== state.run) return;
    status(reason(e), true);
    measures?.end({ error: e.code ?? e.message });
    $("go").hidden = true;
    $("retry").hidden = ["TOO_FAR", "NO_STREET"].includes(e.code); // réessayer n'y changerait rien
  } finally {
    if (run === state.run) waiting.stop();
  }
}

/* ---------- réglages ---------- */
let wait;
const later = (fit = false) => { showSky(); clearTimeout(wait); wait = setTimeout(() => refresh(fit), 150); };
$("slack").addEventListener("input", () => later(true)); // un trajet plus long peut sortir de l'écran
$("when").addEventListener("input", () => {
  stopPlay();
  state.when = $("when").value;
  $("day").value = 0;
  setTime(Date.now());
  later();
});
$("time").addEventListener("input", () => { stopPlay(); readTime(); later(); });
$("retry").onclick = () => refresh(true);
$("mode").addEventListener("click", (ev) => { if (ev.target.value) { state.mode = ev.target.value; later(true); } });
for (const id of ["shadows", "buildings"]) $(id).onclick = () => { platform[id].save(!platform[id].load()); showLayers(); };
/** Sur téléphone, le panneau replié ne garde que le trajet choisi et laisse la place à la carte. */
$("fold").onclick = () => $("fold").setAttribute("aria-expanded", !$("panel").classList.toggle("folded"));
$("follow-start").onclick = () => follow.start(routesView.current, places.save());
/** Partage du téléphone s'il existe, sinon copie du lien. */
$("share").onclick = async () => {
  const { origin, pathname } = location;
  const url = origin + pathname + tripLink();
  try {
    if (navigator.share) return await navigator.share({ title: document.title, url });
    await navigator.clipboard.writeText(url);
    status("share.copied");
  } catch (e) { if (e.name !== "AbortError") status("share.failed", true); } // AbortError : partage annulé
};
/** Remplit l'écran avec le trajet du lien ouvert, s'il y en a un. Le calcul reste à lancer. */
function openLink() {
  if (!location.hash) return false;
  const link = readLink(location.hash);
  history.replaceState(null, "", location.pathname + location.search); // l'adresse ne suivrait pas les changements faits ensuite
  if (!link) { status("share.bad", true); return false; }
  stopPlay();
  state.when = $("when").value = link.when;
  $("day").value = 0;
  setTime(Date.now());
  if (link.time) { $("time").value = link.time; readTime(); }
  $("slack").value = link.slack;
  state.mode = link.mode;
  places.restore(link);
  return true;
}
addEventListener("hashchange", () => { if (follow && !follow.active && openLink()) refresh(true); });
/** Pendant le suivi, rien ne recalcule le trajet, et la carte montre les ombres de maintenant. */
function lockTrip(on) {
  clearTimeout(wait);
  stopPlay();
  places.lock(on);
  if (on) {
    state.run++; // un calcul en cours ne doit pas remplacer le trajet suivi
    waiting.stop();
    state.planned = moment();
    setTime(Date.now());
    return showSky();
  }
  if (openLink()) return refresh(true); // lien ouvert pendant le suivi
  setTime(state.when === "now" ? Date.now() : state.planned);
  if (routesView.current) { showSky(); routesView.draw(); view.fit(routesView.current.points.map((p) => p.lonLat)); }
  else refresh(true); // suivi repris après une fermeture : le trajet est à recalculer
}
/** Les outils d'essai ont besoin d'une heure fixe. */
const fixTime = () => { if (state.when === "now") state.when = $("when").value = "leave"; };
$("day").addEventListener("input", () => { fixTime(); readTime(); later(); });
for (const id of ["weather", "wind", "sun"]) $(id).addEventListener("input", () => later());
$("shade").addEventListener("input", async () => {
  drawShade();
  if ($("shade").checked) { await area.prepare([view.center()], 600, { parallel: threads }); drawShade(); }
});
let playing = null;
function stopPlay() {
  clearInterval(playing);
  playing = null;
  $("play").textContent = t("time.play");
}
$("play").onclick = () => {
  if (playing) return stopPlay();
  $("play").textContent = t("time.stop");
  fixTime();
  if (area.sun(moment()).elevation <= 0) setTime(new Date(moment()).setHours(7, 0));
  playing = setInterval(() => {
    const next = moment() + 5 * 60000;
    if (new Date(next).getHours() >= 22) return stopPlay();
    setTime(next);
    later();
  }, 180);
};
$("clear").onclick = async () => { await platform.clear(); status("settings.erased"); };

$("withdraw").onclick = () => { platform.consent.save(null); location.reload(); };

/** Réécrit tout ce qui est affiché après un changement de langue. */
async function setLanguage(next) {
  await loadLanguage(next);
  platform.language.save(next);
  $("play").textContent = t(playing ? "time.stop" : "time.play");
  translateStatus();
  showSky();
  places.translate();
  view.translate();
  routesView.draw();
  fixes.draw();
}
$("lang").replaceChildren(...Object.entries(LANGUAGES).map(([k, name]) => new Option(name, k)));
$("lang").oninput = () => setLanguage($("lang").value).catch((e) => console.error(e));

/* ---------- démarrage ---------- */
function createScreen(list) {
  view = createMapView({
    area, lastView: platform.view,
    onReady() {
      routesView.draw();
      follow.draw();
      drawShade();
      fixes.draw();
      shadows = createShadowLayer(view.map, area, 1, showLayers);
      shadows.setTime(moment());
      buildings = createBuildingsLayer(view, area, 1, (e) => status(reason(e), true));
      showLayers();
    },
    onMove(center) {
      if (!places.from) area.setCenter(center);
      updateForecast(center).then(showSky);
    },
    onTap: (lonLat) => { if (!fixes.active && !follow.active) places.tap(lonLat); },
  });
  routesView = createRoutesView({ box: $("results"), setData: view.setData });
  places = createPlaces({
    view, onChange: refresh,
    onFirst: (lonLat) => area.prepare([lonLat], 250).then(drawShade, (e) => console.warn(e)), // on prend de l'avance
  });
  follow = createFollow({ view, store: platform.trip, onChange: lockTrip });
  fixes = createFixes({
    view, area, list,
    onChange(next) {
      platform.corrections.save(next);
      area.setCorrections(next);
      shadows?.reload();
      buildings?.reload();
      refresh();
    },
  });
}

setupInstall();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch((e) => console.warn(e));
navigator.storage?.persist?.(); // demande au navigateur de ne pas effacer les quartiers chargés

try {
  await loadLanguage(pickLanguage(platform.language.load()));
  await askConsent($("consent"), platform.consent, platform.language.save); // rien d'externe avant cette ligne
  $("lang").value = language();
  $("when").value = state.when; // certains navigateurs gardent l'ancien choix au rechargement
  $("lab").hidden = !lab;
  setTime(Date.now());
  area = createEngine(platform);
  const corrections = platform.corrections.load();
  area.setCorrections(corrections);
  showSky();
  createScreen(corrections);
  status("place.chooseBoth");
  const resumed = follow.resume();
  if (resumed) { places.restore(resumed); places.lock(true); }
  const linked = !resumed && openLink();
  await updateForecast();
  refresh(linked);
  setInterval(async () => {
    if (document.hidden) return;
    await updateForecast();
    if (follow.active) { setTime(Date.now()); showSky(); follow.draw(); }
    else if (state.when === "now") { setTime(Date.now()); refresh(); }
  }, 60000);
} catch (e) {
  console.error(e);
  status("app.failed", true);
}
