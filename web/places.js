// Départ et arrivée : adresse, position, toucher de la carte, épingles à déplacer.
import { inSwitzerland } from "../engine/index.js";
import { $, status } from "./dom.js";
import { language, t } from "./i18n.js";
import { searchPlaces } from "./search.js";

/** onFirst(point) : un seul des deux est placé ; onChange(cadrer) : les deux le sont. */
export function createPlaces({ view, onFirst, onChange }) {
  const { map } = view, places = { from: null, to: null }, labels = {}, pins = {};
  let aimed = null;

  const labelOf = (which) => { const l = labels[which]; return l?.key ? t(l.key) : l ?? ""; };
  /** Le prochain toucher de la carte placera ce point ; null : l'ordre habituel, départ puis arrivée. */
  function aim(which) {
    aimed = which;
    for (const w of ["from", "to"]) $(`aim-${w}`).setAttribute("aria-pressed", w === which);
    map.getCanvas().style.cursor = which ? "crosshair" : "";
  }
  for (const which of ["from", "to"]) $(`aim-${which}`).onclick = () => {
    const on = aimed !== which;
    aim(on ? which : null);
    status(on ? (which === "from" ? "place.tapFrom" : "place.tapTo") : "");
  };
  function showPlace(which, lonLat, label) {
    places[which] = lonLat;
    labels[which] = label;
    $(which).value = labelOf(which);
    if (!pins[which]) {
      const el = document.createElement("div");
      el.className = `pin ${which}`;
      pins[which] = view.addPin(el, lonLat);
      pins[which].on("dragend", () => setPlace(which, pins[which].getLngLat().toArray(), { key: "map.point" }));
    }
    pins[which].setLngLat(lonLat);
  }
  /** label : texte tel quel (adresse), ou { key } pour un texte à traduire. */
  function setPlace(which, lonLat, label) {
    if (!inSwitzerland(lonLat)) return status("place.outside", true);
    aim(null);
    showPlace(which, lonLat, label);
    if (places.from && places.to) onChange(true);
    else {
      map.easeTo({ center: lonLat, zoom: Math.max(map.getZoom(), 16) });
      status(places.from ? "place.chooseTo" : "place.chooseFrom");
      onFirst(lonLat);
    }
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
          const hits = await searchPlaces(text, language());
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
    if (!places.from || !places.to) return;
    [places.from, places.to] = [places.to, places.from];
    [labels.from, labels.to] = [labels.to, labels.from];
    for (const which of ["from", "to"]) $(which).value = labelOf(which);
    pins.from.setLngLat(places.from);
    pins.to.setLngLat(places.to);
    onChange(false);
  };

  return {
    get from() { return places.from; },
    get to() { return places.to; },
    /** Départ et arrivée tels quels, pour les remettre plus tard sans relancer de calcul. */
    save: () => ({ places: { ...places }, labels: { ...labels } }),
    restore(saved) { for (const which of ["from", "to"]) showPlace(which, saved.places[which], saved.labels[which]); },
    /** Verrouille les épingles pendant le suivi. */
    lock(on) { for (const which in pins) pins[which].setDraggable(!on); },
    tap: (lonLat) => setPlace(aimed ?? (places.from ? "to" : "from"), lonLat, { key: "map.point" }),
    translate() { for (const which of ["from", "to"]) if (places[which]) $(which).value = labelOf(which); },
  };
}
