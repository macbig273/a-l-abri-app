import { AZ, WORDS, elevationBin } from "./skymask.js";

const RAD = Math.PI / 180, DAZZLE = 0.2;
const blocked = (m, at, az, bin) => (m[at + (Math.floor((((az % 360) + 360) % 360) / 5) % AZ)] >>> bin) & 1;

/** Part de feuillage, de 0 (hiver) à 1 (été). Approximation pour l'hémisphère nord. */
export function foliage(ms) {
  const d = new Date(ms), m = d.getUTCMonth() + d.getUTCDate() / 31;
  return Math.max(0, Math.min(1, m < 7 ? (m - 3) / 1.2 : (10.8 - m) / 1.3));
}

/**
 * Conditions à un instant donné.
 * weather : { dni W/m2, rain mm/h, windSpeed m/s à 10 m, windDirection en degrés (d'où vient le vent) }
 */
export function conditions(ms, sun, weather) {
  const leaf = foliage(ms);
  const strength = sun.elevation > 0 ? Math.min(1, (weather.dni ?? 0) / 350) : 0;
  const rain = weather.rain > 0.05 ? Math.min(1, 0.3 + Math.sqrt(weather.rain / 4)) : 0;
  const rays = [];
  if (rain) {
    // La pluie est un « soleil » dont la hauteur dépend du vent. Au sol, en ville, on garde
    // la moitié du vent à 10 m ; l'éventail tient compte des rafales et des tourbillons.
    const wind = (weather.windSpeed ?? 0) * 0.5, fall = 4 + 2 * Math.min(1, weather.rain / 5);
    for (const [k, side] of [[0.4, 0], [1, 0], [1, -20], [1, 20], [1.6, 0]])
      rays.push([(weather.windDirection ?? 0) + side, elevationBin(Math.atan2(fall, wind * k) / RAD)]);
  }
  return {
    sun, strength, rain, rays,
    sunBin: elevationBin(Math.max(0, sun.elevation)),
    sunX: Math.sin(sun.azimuth * RAD), sunY: Math.cos(sun.azimuth * RAD),
    // L'oeil sature : au-delà d'un cinquième du soleil direct, on est déjà ébloui. Un feuillage
    // enlève donc de la chaleur bien plus qu'il n'enlève l'éblouissement (ticket 001).
    leafGlare: Math.min(1, (1 - (0.35 + 0.5 * leaf)) / DAZZLE),
    leafSun: 1 - (0.35 + 0.5 * leaf), leafRain: 1 - (0.15 + 0.45 * leaf),
    // Gênant surtout sous ~25 degrés : au-delà, le soleil sort du champ de vision.
    low: Math.max(0, Math.min(1, (45 - sun.elevation) / 20)),
  };
}

/** Exposition d'un point pour un marcheur orienté (hx, hy). Valeurs de 0 à 1. */
export function exposure(c, masks, index, hx, hy, out) {
  const at = index * WORDS;
  out.sun = 0;
  out.wet = 0;
  let dazzle = 0;
  if (c.strength && !blocked(masks, at, c.sun.azimuth, c.sunBin)) {
    const leaves = blocked(masks, at + AZ, c.sun.azimuth, c.sunBin);
    out.sun = c.strength * (leaves ? c.leafSun : 1);
    dazzle = c.strength * (leaves ? c.leafGlare : 1);
  }
  const facing = hx * c.sunX + hy * c.sunY;
  out.glare = facing > 0 ? dazzle * facing * facing * c.low : 0;
  if (c.rain) {
    for (const [az, bin] of c.rays)
      if (!blocked(masks, at, az, bin)) out.wet += blocked(masks, at + AZ, az, bin) ? c.leafRain : 1;
    out.wet *= c.rain / c.rays.length;
  }
  return out;
}
