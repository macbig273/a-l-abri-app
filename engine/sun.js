const R = Math.PI / 180;

/** Position du soleil (algorithme NOAA simplifié). Azimut depuis le nord, sens horaire, en degrés. */
export function sunPosition(ms, lon, lat) {
  const d = ms / 86400000 - 10957.5; // jours depuis J2000
  const g = (357.529 + 0.98560028 * d) * R;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * R;
  const e = (23.439 - 0.00000036 * d) * R;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const h = (280.46061837 + 360.98564736629 * d + lon) * R - ra;
  const p = lat * R;
  const alt = Math.asin(Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(h)) / R;
  const az = Math.atan2(-Math.sin(h), Math.tan(dec) * Math.cos(p) - Math.sin(p) * Math.cos(h)) / R;
  // Réfraction atmosphérique (Bennett), utile seulement près de l'horizon.
  const refr = alt > -1 ? 1.02 / Math.tan((alt + 10.3 / (alt + 5.11)) * R) / 60 : 0;
  return { azimuth: (az + 360) % 360, elevation: alt + refr };
}
