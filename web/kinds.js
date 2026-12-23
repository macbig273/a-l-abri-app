// Nature de chaque point d'un trajet (abrité, soleil, soleil de face, pluie), et ses couleurs.
export const COLORS = { shelter: "#1f6f7c", sun: "#e9a820", glare: "#d8432b", wet: "#3a6fd0" };
export const EMPTY = { type: "FeatureCollection", features: [] };

export const kindOf = (p) => (p.wet > 0.25 ? "wet" : p.glare > 0.35 ? "glare" : p.sun > 0.35 ? "sun" : "shelter");

/** Regroupe les points consécutifs de même nature en tronçons colorés. */
export function pathFeatures(points) {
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

/** Longueur, en points, de chaque suite de même nature. */
export const runs = (points) => points.reduce((a, p) => {
  const kind = kindOf(p);
  if (a.at(-1)?.kind === kind) a.at(-1).n++; else a.push({ kind, n: 1 });
  return a;
}, []);
