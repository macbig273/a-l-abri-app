import { createEngine, inSwitzerland } from "../engine/index.js";
import { LANGUAGES, clock, language, loadLanguage, longDate, number, pickLanguage, shortDate, t } from "./i18n.js";
import { browserPlatform, threads } from "./platform.js";
import { createShadowLayer } from "./shadow-layer.js";
import { askConsent } from "./consent.js";
import { createWaiting } from "./waiting.js";
import { CLEAR, fetchForecast, rainy } from "./weather.js";
import * as maplibregl from "./vendor/maplibre-gl.mjs";

const $ = (id) => document.getElementById(id);
const COLORS = { shelter: "#1f6f7c", sun: "#e9a820", glare: "#d8432b", wet: "#3a6fd0" };
const EMPTY = { type: "FeatureCollection", features: [] };
const state = { from: null, to: null, labels: {}, routes: null, shown: "comfort", forecast: null, follow: true, run: 0 };

const platform = browserPlatform();
const SHADOW_ZOOM = 14;
let area, map, shadows;
const pins = {}, waiting = createWaiting($("waiting"));

/** key : clé de traduction, ou "" pour effacer. Gardée pour pouvoir changer de langue. */
let said = [""];
const status = (key, error = false, values) => {
  said = [key, error, values];
  $("status").textContent = key && t(key, values);
  $("status").classList.toggle("error", error);
};

/* ---------- heure et météo ---------- */
const departure = () => {
  // Un jour passé depuis plus de six mois désigne l'année prochaine : en décembre, janvier est devant nous.
  const today = new Date(), day = Number($("day").value), h = Number($("hour").value);
  const year = today.getFullYear() + (dayOfYear(today) - day > 183 ? 1 : 0);
  return new Date(year, 0, day, Math.floor(h / 60), h % 60).getTime();
};
const dayOfYear = (d) => Math.min(365, Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 0)) / 864e5));
function setTime(d) {
  $("day").value = dayOfYear(d);
  $("hour").value = d.getHours() * 60 + d.getMinutes();
}
function setNow() {
  setTime(new Date());
  state.follow = true;
}
/** null si aucune prévision ne couvre cet instant : on suppose alors un ciel clair, en le disant. */
const known = (ms) => {
  const mode = $("weather").value;
  if (mode === "clear") return CLEAR;
  if (mode === "rain") return rainy(Number($("wind").value));
  return state.forecast?.at(ms) ?? null;
};
const weather = (ms) => known(ms) ?? CLEAR;

function showSky() {
  const ms = departure(), sun = area.sun(ms), w = known(ms);
  $("clock").textContent = clock(ms);
  $("date").textContent = longDate(ms);
  const dial = $("dial"), night = sun.elevation <= 0;
  dial.hidden = false;
  dial.classList.toggle("night", night);
  dial.style.setProperty("--az", `${sun.azimuth}deg`);
  dial.querySelector("span").textContent = night ? t("sun.night") : `${Math.round(sun.elevation)}°`;
  dial.setAttribute("aria-label", night ? t("sun.set") : t("sun.direction", { deg: Math.round(sun.azimuth) }));
  shadows?.setTime(ms);
  $("slack-out").textContent = $("slack").value === "0" ? t("slack.none") : t("slack.value", { n: $("slack").value });
  $("wind-line").hidden = $("weather").value !== "rain";
  const parts = [night ? t("sun.set") : t("sun.height", { deg: Math.round(sun.elevation) })];
  if (!w) parts.push(t("sky.unknown"));
  else if (w.rain > 0.05) parts.push(t("sky.rain", { rain: number(w.rain, 1), wind: Math.round(w.windSpeed * 3.6) }));
  else if (sun.elevation > 0) parts.push(t(w.dni > 300 ? "sky.clear" : w.dni > 60 ? "sky.hazy" : "sky.overcast"));
  else parts.push(t("sky.dry"));
  $("sky").textContent = parts.join(", ") + ".";
}

/* ---------- carte ---------- */
const kindOf = (p) => (p.wet > 0.25 ? "wet" : p.glare > 0.35 ? "glare" : p.sun > 0.35 ? "sun" : "shelter");

/** Regroupe les points consécutifs de même nature en tronçons colorés. */
function pathFeatures(points) {
  const out = [];
  points.forEach((p, i) => {
    const kind = kindOf(p);
    if (out.at(-1)?.properties.kind !== kind) {
      out.at(-1)?.geometry.coordinates.push(p.lonLat);
      out.push({ type: "Feature", properties: { kind, color: COLORS[kind] }, geometry: { type: "LineString", coordinates: [] } });
    }
    out.at(-1).geometry.coordinates.push(p.lonLat);
    if (i === points.length - 1 && out.at(-1).geometry.coordinates.length < 2) out.at(-1).geometry.coordinates.push(p.lonLat);
  });
  return { type: "FeatureCollection", features: out };
}
const setData = (id, data) => map.getSource(id)?.setData(data);

function drawShade() {
  if (!$("shade").checked) return setData("shade", EMPTY);
  const lines = { shelter: [], sun: [], wet: [] }, n = area.network;
  if (n) area.survey(departure(), weather, (s, sun, wet) => {
    const h = 1.5, k = wet > 0.25 ? "wet" : sun > 0.35 ? "sun" : "shelter";
    lines[k].push([area.lonLat(n.x[s] - n.hx[s] * h, n.y[s] - n.hy[s] * h), area.lonLat(n.x[s] + n.hx[s] * h, n.y[s] + n.hy[s] * h)]);
  });
  setData("shade", { type: "FeatureCollection", features: Object.entries(lines).map(([k, coordinates]) =>
    ({ type: "Feature", properties: { color: COLORS[k] }, geometry: { type: "MultiLineString", coordinates } })) });
}

/** Noms de lieux dans la langue choisie s'ils existent, sinon le nom local. */
function labelMap() {
  if (!map?.isStyleLoaded()) return;
  for (const l of map.getStyle().layers)
    if (l.type === "symbol" && JSON.stringify(l.layout?.["text-field"] ?? "").includes("name"))
      map.setLayoutProperty(l.id, "text-field", ["coalesce", ["get", `name:${language()}`], ["get", "name"]]);
}
let credits;
function showCredits() {
  if (credits) map.removeControl(credits);
  credits = new maplibregl.AttributionControl({ compact: true,
    customAttribution: `© swisstopo, MeteoSwiss / Open-Meteo, <a href="../LICENSES.md">${t("map.sources")}</a>` });
  map.addControl(credits);
  // MapLibre écrit ses boutons en anglais.
  for (const [selector, key] of [["canvas", "map.label"], ["ctrl-zoom-in", "map.zoomIn"], ["ctrl-zoom-out", "map.zoomOut"], ["ctrl-compass", "map.north"], ["ctrl-attrib-button", "map.credits"]]) {
    const el = map.getContainer().querySelector(`.maplibregl-${selector}`);
    el?.setAttribute("aria-label", t(key));
    if (el?.title) el.title = t(key);
  }
}
function createMap() {
  const view = platform.view.load() ?? { center: [8.23, 46.8], zoom: 7 };
  map = new maplibregl.Map({
    container: "map", style: "https://tiles.openfreemap.org/styles/positron", ...view,
    maxBounds: [[5.3, 45.4], [11.2, 48.2]], attributionControl: false,
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), "top-right");
  showCredits();
  map.on("load", () => {
    labelMap();
    map.addSource("photo", { type: "raster", tileSize: 256, maxzoom: 19, attribution: "© swisstopo",
      tiles: ["https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg"] });
    map.addLayer({ id: "photo", type: "raster", source: "photo", layout: { visibility: "none" } });
    map.addSource("shadows", { type: "image", url: "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==", coordinates: area.tileCorners(area.tileAt(view.center), 1) });
    map.addLayer({ id: "shadows", type: "raster", source: "shadows", paint: { "raster-fade-duration": 0, "raster-resampling": "nearest" } });
    for (const id of ["shade", "other", "path", "fixes"]) map.addSource(id, { type: "geojson", data: EMPTY });
    const line = { "line-cap": "round", "line-join": "round" };
    map.addLayer({ id: "shade", type: "line", source: "shade", paint: { "line-color": ["get", "color"], "line-width": ["interpolate", ["linear"], ["zoom"], 14, 1.5, 18, 6], "line-opacity": 0.75 } });
    map.addLayer({ id: "other", type: "line", source: "other", layout: line, paint: { "line-color": "#77868c", "line-width": 4, "line-dasharray": [1, 1.8] } });
    map.addLayer({ id: "halo", type: "line", source: "path", layout: line, paint: { "line-color": "#fff", "line-width": 10 } });
    map.addLayer({ id: "path", type: "line", source: "path", layout: line, paint: { "line-color": ["get", "color"], "line-width": 6 } });
    map.addLayer({ id: "fixes", type: "fill", source: "fixes", paint: { "fill-color": COLORS.glare, "fill-opacity": 0.3, "fill-outline-color": COLORS.glare } });
    drawRoutes();
    drawShade();
    drawFixes();
    shadows = createShadowLayer(map, area, 1, () => { $("zoom-hint").hidden = map.getZoom() >= SHADOW_ZOOM; });
    shadows.setTime(departure());
    shadows.setVisible($("shadows").checked);
  });
  map.on("moveend", () => {
    const c = map.getCenter().toArray();
    platform.view.save({ center: c, zoom: map.getZoom() });
    if (!state.from) area.setCenter(c);
    updateForecast(c).then(showSky);
  });
  map.on("click", (ev) => !fix.step && setPlace(state.from ? "to" : "from", ev.lngLat.toArray(), { key: "map.point" }));
}

/* ---------- lieux ---------- */
const labelOf = (which) => { const l = state.labels[which]; return l?.key ? t(l.key) : l ?? ""; };
/** label : texte tel quel (adresse), ou { key } pour un texte à traduire. */
function setPlace(which, lonLat, label) {
  if (!inSwitzerland(lonLat)) return status("place.outside", true);
  state[which] = lonLat;
  state.labels[which] = label;
  $(which).value = labelOf(which);
  if (!pins[which]) {
    const el = document.createElement("div");
    el.className = `pin ${which}`;
    pins[which] = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(lonLat).addTo(map);
    pins[which].on("dragend", () => setPlace(which, pins[which].getLngLat().toArray(), { key: "map.point" }));
  }
  pins[which].setLngLat(lonLat);
  if (state.from && state.to) refresh(true);
  else {
    map.easeTo({ center: lonLat, zoom: Math.max(map.getZoom(), 16) });
    status(state.from ? "place.chooseTo" : "place.chooseFrom");
    area.prepare([lonLat], 250).then(drawShade, (e) => console.warn(e)); // on prend de l'avance
  }
}

async function searchPlaces(text) {
  const q = new URLSearchParams({ type: "locations", searchText: text, origins: "address,gazetteer", limit: 6, sr: 4326, lang: language() });
  const r = await fetch(`https://api3.geo.admin.ch/rest/services/ech/SearchServer?${q}`);
  if (!r.ok) throw new Error(`recherche : ${r.status}`);
  return (await r.json()).results.map(({ attrs }) => ({
    label: new DOMParser().parseFromString(attrs.label, "text/html").body.textContent.trim(), lonLat: [attrs.lon, attrs.lat],
  }));
}

for (const which of ["from", "to"]) {
  const input = $(which), list = input.parentElement.querySelector(".hits");
  let timer, turn = 0;
  const close = () => { list.hidden = true; turn++; clearTimeout(timer); };
  input.addEventListener("focus", () => input.select());
  input.addEventListener("input", () => {
    close();
    const text = input.value.trim(), mine = turn;
    if (text.length < 3) return;
    timer = setTimeout(async () => {
      try {
        const hits = await searchPlaces(text);
        if (mine !== turn) return;
        list.replaceChildren(...(hits.length ? hits.map((h) => {
          const b = document.createElement("button");
          b.type = "button";
          b.textContent = h.label;
          b.onclick = () => { close(); setPlace(which, h.lonLat, h.label); };
          const li = document.createElement("li");
          li.append(b);
          return li;
        }) : [Object.assign(document.createElement("li"), { textContent: t("search.none") })]));
        list.hidden = false;
      } catch { status("search.failed", true); }
    }, 300);
  });
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") close();
    if (ev.key === "Enter") { ev.preventDefault(); list.querySelector("button")?.click(); }
  });
  document.addEventListener("pointerdown", (ev) => { if (!input.parentElement.contains(ev.target)) close(); });
}
$("places").addEventListener("submit", (ev) => ev.preventDefault());

$("locate").onclick = () => {
  if (!navigator.geolocation) return status("locate.unavailable", true);
  status("locate.searching");
  navigator.geolocation.getCurrentPosition(
    (p) => setPlace("from", [p.coords.longitude, p.coords.latitude], { key: "place.mine" }),
    () => status("locate.failed", true),
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 });
};
$("swap").onclick = () => {
  if (!state.from || !state.to) return;
  [state.from, state.to] = [state.to, state.from];
  [state.labels.from, state.labels.to] = [state.labels.to, state.labels.from];
  for (const which of ["from", "to"]) $(which).value = labelOf(which);
  pins.from.setLngLat(state.from);
  pins.to.setLngLat(state.to);
  refresh();
};

/* ---------- itinéraires ---------- */
function summary(r) {
  const bits = ["glare", "sun", "wet"].filter((k) => r.exposed[k] >= 0.3 && (k !== "sun" || $("sun").value !== "0"))
    .map((k) => t(`route.${k}`, { min: number(r.exposed[k], 1) }));
  return bits.length ? bits.join(", ") : t("route.fine");
}
function card(key, title) {
  const r = state.routes[key], b = document.createElement("button");
  b.type = "button";
  b.className = "route";
  b.setAttribute("aria-pressed", state.shown === key);
  b.innerHTML = `<b></b><span class="time"></span><span class="why"></span><span class="bar" aria-hidden="true"></span>`;
  b.children[0].textContent = title;
  b.children[1].textContent = t("route.size", { min: Math.round(r.minutes), m: number(Math.round(r.length / 10) * 10) });
  b.children[2].textContent = t("route.arrival", { time: clock(state.routes.departure + r.minutes * 60000), summary: summary(r) });
  for (const f of runs(r.points)) {
    const i = document.createElement("i");
    i.style.cssText = `flex:${f.n};background:${COLORS[f.kind]}`;
    b.children[3].append(i);
  }
  b.onclick = () => { state.shown = key; drawRoutes(); };
  return b;
}
const runs = (points) => points.reduce((a, p) => {
  const kind = kindOf(p);
  if (a.at(-1)?.kind === kind) a.at(-1).n++; else a.push({ kind, n: 1 });
  return a;
}, []);

function drawRoutes() {
  const r = state.routes, box = $("results");
  box.hidden = !r;
  if (!r) return;
  const same = r.comfort.points.every((p, i) => p.edge === r.direct.points[i]?.edge);
  if (same) state.shown = "comfort";
  const other = state.shown === "comfort" ? "direct" : "comfort";
  setData("path", pathFeatures(r[state.shown].points));
  setData("other", same ? EMPTY : pathFeatures(r[other].points));
  const legend = document.createElement("p");
  legend.className = "legend";
  for (const k of new Set([...r.comfort.points, ...r.direct.points].map(kindOf))) {
    const s = document.createElement("span"), i = document.createElement("i");
    i.style.background = COLORS[k];
    s.append(i, t(`legend.${k}`));
    legend.append(s);
  }
  box.replaceChildren(...(same ? [card("comfort", t("route.same"))]
    : [card("comfort", t("route.comfort")), card("direct", t("route.direct"))]), legend);
}

async function refresh(fit = false) {
  showSky();
  if (!state.from || !state.to) return drawShade();
  await updateForecast(state.from);
  const run = ++state.run, leaving = departure();
  const prefs = { sun: Number($("sun").value), glare: 3, rain: 3, extraMinutes: Number($("slack").value) };
  status("");
  waiting.start();
  try {
    const routes = await area.route({
      from: state.from, to: state.to, departure: leaving, weather, prefs,
      onProgress: (...step) => run === state.run && waiting.progress(...step),
    });
    if (run !== state.run) return;
    if (!routes) return status("route.none", true);
    status("");
    state.routes = { ...routes, departure: leaving };
    drawRoutes();
    drawShade();
    if (fit) {
      const b = new maplibregl.LngLatBounds();
      for (const p of [...routes.comfort.points, ...routes.direct.points]) b.extend(p.lonLat);
      map.fitBounds(b, { padding: 50, maxZoom: 17 });
    }
  } catch (e) {
    console.error(e);
    if (run === state.run) status(["TOO_FAR", "NO_STREET"].includes(e.code) ? `route.${e.code}` : "route.failed", true);
  } finally {
    if (run === state.run) waiting.stop();
  }
}

/* ---------- corrections du modèle ---------- */
const fix = { step: null, ring: [], list: [], found: null };
// Par type : libellé du curseur, puis min, max et valeur de départ (m).
const KINDS = {
  gone: {},
  tree: { ask: "fix.height", range: [3, 35, 10] },
  building: { ask: "fix.height", range: [3, 60, 9] },
  canopy: { ask: "fix.clearance", range: [2, 8, 3] },
};
const polygon = (ring) => ({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[...ring, ring[0]]] } });

function drawFixes() {
  const rings = fix.list.map((f) => f.ring);
  if (fix.ring.length > 2) rings.push(fix.ring);
  setData("fixes", { type: "FeatureCollection", features: rings.map(polygon) });
  $("fixes").replaceChildren(...fix.list.map((f) => {
    const li = document.createElement("li"), b = document.createElement("button");
    li.append(t(`fix.done.${f.kind}`, { date: shortDate(f.date) }), b);
    b.type = "button";
    b.textContent = t("fix.undo");
    b.onclick = () => saveFixes(fix.list.filter((g) => g !== f));
    return li;
  }));
}
function saveFixes(list) {
  fix.list = list;
  platform.corrections.save(list);
  area.setCorrections(list);
  shadows?.reload();
  drawFixes();
  refresh();
}
/** Étapes : locate (on déplace la carte), draw (on entoure), confirm. */
function fixStep(step, text = "") {
  fix.step = step;
  $("fix").hidden = !step;
  $("main").hidden = Boolean(step);
  $("fix-text").textContent = text;
  $("fix-main").hidden = step === "draw";
  $("fix-form").hidden = step !== "confirm";
  $("fix-main").textContent = t(step === "confirm" ? "fix.save" : "fix.circle");
  map.setLayoutProperty("photo", "visibility", step ? "visible" : "none");
  map.dragPan[step === "draw" ? "disable" : "enable"]();
  map.getCanvasContainer().style.touchAction = step === "draw" ? "none" : "";
  map.getCanvas().style.cursor = step === "draw" ? "crosshair" : "";
  if (step !== "confirm") fix.ring = [];
  drawFixes();
}
function startDrawing() {
  fixStep("draw", t("fix.draw"));
  const box = map.getCanvasContainer(), stop = new AbortController(), on = { signal: stop.signal };
  let down = null;
  const add = (ev) => {
    const r = box.getBoundingClientRect();
    fix.ring.push(map.unproject([ev.clientX - r.left, ev.clientY - r.top]).toArray());
    drawFixes();
  };
  fix.stop = stop;
  box.addEventListener("pointerdown", (ev) => { if (down === null) { down = ev.pointerId; fix.ring = []; add(ev); } }, on);
  window.addEventListener("pointermove", (ev) => { if (ev.pointerId === down) add(ev); }, on);
  window.addEventListener("pointercancel", () => { down = null; }, on);
  window.addEventListener("pointerup", async (ev) => {
    if (ev.pointerId !== down) return;
    down = null;
    const ring = fix.ring;
    const o = ring.length > 2 ? await area.obstaclesIn(ring) : { area: 0 };
    if (fix.step !== "draw" || ring !== fix.ring) return;
    if (!o.area) { $("fix-text").textContent = t("fix.small"); return; }
    stop.abort();
    const known = o.trees + o.buildings;
    fix.found = o;
    $("fix-kind").options[0].disabled = known < 1;
    $("fix-kind").value = known < 1 ? "tree" : "gone";
    fixStep("confirm", known < 1 ? t("fix.unknown")
      : t(o.buildings > o.trees ? "fix.knownBuilding" : "fix.knownTrees", { m: Math.round(o.height) }));
    showKind();
  }, on);
}
function showKind() {
  const { ask, range } = KINDS[$("fix-kind").value], input = $("fix-height");
  $("fix-height-line").hidden = input.hidden = !range;
  if (!range) return;
  $("fix-height-label").textContent = t(ask);
  [input.min, input.max] = range;
  input.step = 0.5;
  input.value = range[2];
  showHeight();
}
const showHeight = () => { $("fix-height-out").textContent = t("fix.metres", { n: number(Number($("fix-height").value), 1) }); };
$("fix-kind").oninput = showKind;
$("fix-height").oninput = showHeight;
$("fix-open").onclick = () => {
  if (!map.getLayer("photo")) return status("map.notReady");
  fixStep("locate", t("fix.move"));
  if (map.getZoom() < 17.5) map.easeTo({ zoom: 17.5 });
  $("panel").scrollTop = 0;
};
$("fix-main").onclick = () => {
  if (fix.step === "locate") return startDrawing();
  const f = { id: crypto.randomUUID?.() ?? `${Date.now()}`, ring: fix.ring, kind: $("fix-kind").value,
    height: Number($("fix-height").value), date: new Date().toISOString() };
  fixStep(null);
  saveFixes([...fix.list, f]);
};
$("fix-cancel").onclick = () => { fix.stop?.abort(); fixStep(null); };

/* ---------- réglages ---------- */
let wait;
const later = (fit = false) => { showSky(); clearTimeout(wait); wait = setTimeout(() => refresh(fit), 150); };
$("slack").addEventListener("input", () => later(true)); // un trajet plus long peut sortir de l'écran
for (const id of ["hour", "day"]) $(id).addEventListener("input", () => { state.follow = false; later(); });
$("shadows").addEventListener("input", () => shadows?.setVisible($("shadows").checked));
for (const id of ["weather", "wind", "sun"]) $(id).addEventListener("input", () => later());
$("shade").addEventListener("input", async () => {
  drawShade();
  if ($("shade").checked) { await area.prepare([map.getCenter().toArray()], 600, { parallel: threads }); drawShade(); }
});
$("now").onclick = () => { stopPlay(); setNow(); refresh(); };
let playing = null;
function stopPlay() {
  clearInterval(playing);
  playing = null;
  $("play").textContent = t("time.play");
}
$("play").onclick = () => {
  if (playing) return stopPlay();
  $("play").textContent = t("time.stop");
  state.follow = false;
  if (area.sun(departure()).elevation <= 0) $("hour").value = 420;
  playing = setInterval(() => {
    const h = Number($("hour").value) + 5;
    if (h > Number($("hour").max)) return stopPlay();
    $("hour").value = h;
    later();
  }, 180);
};
$("clear").onclick = async () => { await platform.clear(); status("settings.erased"); };

$("withdraw").onclick = () => { platform.consent.save(null); location.reload(); };

/* ---------- installation ---------- */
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
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch((e) => console.warn(e));
navigator.storage?.persist?.(); // demande au navigateur de ne pas effacer les quartiers chargés

/** Prévision du lieu, redemandée si elle date ou si on s'est éloigné de plus de ~5 km. */
async function updateForecast(at = state.from ?? map.getCenter().toArray()) {
  const f = state.forecast;
  if (f && Date.now() - f.fetched < 15 * 60000 && Math.hypot((f.place[0] - at[0]) * 0.69, f.place[1] - at[1]) < 0.045) return;
  try { state.forecast = { ...(await fetchForecast(at)), place: at }; } catch (e) { console.warn(e); }
}

/** Réécrit tout ce qui est affiché après un changement de langue. */
async function setLanguage(next) {
  await loadLanguage(next);
  platform.language.save(next);
  for (const which of ["from", "to"]) if (state[which]) $(which).value = labelOf(which);
  $("play").textContent = t(playing ? "time.stop" : "time.play");
  status(...said);
  showSky();
  showCredits();
  labelMap();
  drawRoutes();
  drawFixes();
}
$("lang").replaceChildren(...Object.entries(LANGUAGES).map(([k, name]) => new Option(name, k)));
$("lang").oninput = () => setLanguage($("lang").value).catch((e) => console.error(e));

try {
  await loadLanguage(pickLanguage(platform.language.load()));
  await askConsent($("consent"), platform.consent, platform.language.save); // rien d'externe avant cette ligne
  $("lang").value = language();
  setNow();
  area = createEngine(platform);
  fix.list = platform.corrections.load();
  area.setCorrections(fix.list);
  showSky();
  createMap();
  status("place.chooseBoth");
  await updateForecast();
  refresh();
  setInterval(async () => {
    if (document.hidden) return;
    await updateForecast();
    if (state.follow) { setNow(); refresh(); }
  }, 60000);
} catch (e) {
  console.error(e);
  status("app.failed", true);
}
