// Corrections du modèle : signaler un arbre, un bâtiment ou un abri qui a changé.
import { $, status } from "./dom.js";
import { number, shortDate, t } from "./i18n.js";

// Par type : libellé du curseur, puis min, max et valeur de départ (m).
const KINDS = {
  gone: {},
  tree: { ask: "fix.height", range: [3, 35, 10] },
  building: { ask: "fix.height", range: [3, 60, 9] },
  canopy: { ask: "fix.clearance", range: [2, 8, 3] },
};
const polygon = (ring) => ({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[...ring, ring[0]]] } });

/** list : corrections déjà enregistrées ; onChange(liste) après un ajout ou un retrait. */
export function createFixes({ view, area, list, onChange }) {
  const { map, setData } = view;
  const fix = { step: null, ring: [], list };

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
  function saveFixes(next) {
    fix.list = next;
    drawFixes();
    onChange(next);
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
    map.setPaintProperty("buildings", "fill-extrusion-opacity", step ? 0 : 0.8); // ils cacheraient la photo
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

  return {
    /** Vrai pendant une correction : toucher la carte ne place alors ni départ ni arrivée. */
    get active() { return Boolean(fix.step); },
    draw: drawFixes,
  };
}
