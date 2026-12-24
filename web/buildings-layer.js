// Bâtiments en relief autour du centre de la carte. La carte s'incline pour qu'on voie leur hauteur.
import { EMPTY } from "./kinds.js";

export function createBuildingsLayer({ map, setData }, area, radius, onError) {
  let visible = false, anchor = null, loading = 0;

  /** Charge les bâtiments alentour, si on a changé de tuile. */
  async function follow(force = false) {
    if (!visible || map.getZoom() < 14) return; // de plus loin, on téléchargerait trop pour rien
    const at = area.tileAt(map.getCenter().toArray());
    if (!force && anchor === at) return;
    const turn = ++loading, list = await area.buildings(at, radius).catch((e) => { console.warn(e); if (visible) onError(e); return null; });
    if (turn !== loading || !list) return;
    anchor = at;
    setData("buildings", { type: "FeatureCollection", features: list.map(({ height, coordinates }) =>
      ({ type: "Feature", properties: { height }, geometry: { type: "Polygon", coordinates } })) });
  }
  map.on("moveend", () => follow());
  return {
    setVisible(v) {
      visible = v;
      map.easeTo({ pitch: v ? 45 : 0 });
      if (v) return follow();
      loading++; // un chargement en cours ne doit plus rien dessiner
      anchor = null;
      setData("buildings", EMPTY);
    },
    reload: () => follow(true),
  };
}
