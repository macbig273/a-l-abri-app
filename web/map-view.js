// La carte : fond, calques, crédits et textes. Les autres modules y dessinent avec setData().
import { language, t } from "./i18n.js";
import { COLORS, EMPTY } from "./kinds.js";
import * as maplibregl from "./vendor/maplibre-gl.mjs";

/** lastView : { load(), save() }, le dernier endroit affiché ; onReady() quand les calques existent ; onMove(centre) ; onTap(point) */
export function createMapView({ area, lastView, onReady, onMove, onTap }) {
  const start = lastView.load() ?? { center: [8.23, 46.8], zoom: 7 };
  const map = new maplibregl.Map({
    container: "map", style: "https://tiles.openfreemap.org/styles/positron", ...start,
    maxBounds: [[5.3, 45.4], [11.2, 48.2]], attributionControl: false,
  });

  /** Noms de lieux dans la langue choisie s'ils existent, sinon le nom local. */
  function labelMap() {
    if (!map.isStyleLoaded()) return;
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

  map.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), "top-right");
  showCredits();
  map.on("load", () => {
    labelMap();
    map.addSource("photo", { type: "raster", tileSize: 256, maxzoom: 19, attribution: "© swisstopo",
      tiles: ["https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg"] });
    map.addLayer({ id: "photo", type: "raster", source: "photo", layout: { visibility: "none" } });
    map.addSource("shadows", { type: "image", url: "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==", coordinates: area.tileCorners(area.tileAt(start.center), 1) });
    map.addLayer({ id: "shadows", type: "raster", source: "shadows", paint: { "raster-fade-duration": 0, "raster-resampling": "nearest" } });
    for (const id of ["buildings", "shade", "other", "path", "fixes"]) map.addSource(id, { type: "geojson", data: EMPTY });
    const line = { "line-cap": "round", "line-join": "round" };
    map.addLayer({ id: "buildings", type: "fill-extrusion", source: "buildings", paint: { "fill-extrusion-color": "#d8cdbf", "fill-extrusion-height": ["get", "height"], "fill-extrusion-opacity": 0.8 } });
    map.addLayer({ id: "shade", type: "line", source: "shade", paint: { "line-color": ["get", "color"], "line-width": ["interpolate", ["linear"], ["zoom"], 14, 1.5, 18, 6], "line-opacity": 0.75 } });
    map.addLayer({ id: "other", type: "line", source: "other", layout: line, paint: { "line-color": "#77868c", "line-width": 4, "line-dasharray": [1, 1.8] } });
    map.addLayer({ id: "halo", type: "line", source: "path", layout: line, paint: { "line-color": "#fff", "line-width": 10 } });
    map.addLayer({ id: "path", type: "line", source: "path", layout: line, paint: { "line-color": ["get", "color"], "line-width": 6 } });
    map.addLayer({ id: "fixes", type: "fill", source: "fixes", paint: { "fill-color": COLORS.glare, "fill-opacity": 0.3, "fill-outline-color": COLORS.glare } });
    onReady();
  });
  map.on("moveend", () => {
    const center = map.getCenter().toArray();
    lastView.save({ center, zoom: map.getZoom() });
    onMove(center);
  });
  map.on("click", (ev) => onTap(ev.lngLat.toArray()));

  return {
    map,
    /** Sans effet tant que la carte n'est pas prête. */
    setData: (id, data) => map.getSource(id)?.setData(data),
    translate() { showCredits(); labelMap(); },
    center: () => map.getCenter().toArray(),
    fit(points) {
      const b = new maplibregl.LngLatBounds();
      for (const p of points) b.extend(p);
      map.fitBounds(b, { padding: 50, maxZoom: 17 });
    },
    addPin: (el, lonLat, draggable = true) => new maplibregl.Marker({ element: el, draggable }).setLngLat(lonLat).addTo(map),
  };
}
