// Prévisions MétéoSuisse (ICON-CH) servies par Open-Meteo : libre, sans clé, usage non commercial.
const FIELDS = "precipitation,wind_speed_10m,wind_direction_10m,direct_normal_irradiance";

export async function fetchForecast([lon, lat]) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}`
    + `&minutely_15=${FIELDS}&wind_speed_unit=ms&forecast_days=4&timeformat=unixtime&models=meteoswiss_icon_seamless`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Open-Meteo : ${r.status}`);
  const m = (await r.json()).minutely_15;
  const at = (ms) => {
    const i = Math.ceil((ms / 1000 - m.time[0]) / 900); // cumul ou moyenne des 15 min précédentes
    if (i < 0 || i >= m.time.length || m.precipitation[i] == null) return null;
    return { rain: m.precipitation[i] * 4, windSpeed: m.wind_speed_10m[i] ?? 0,
      windDirection: m.wind_direction_10m[i] ?? 0, dni: m.direct_normal_irradiance[i] ?? 0 };
  };
  return { at, fetched: Date.now() };
}

export const CLEAR = { rain: 0, windSpeed: 0, windDirection: 0, dni: 700 };
export const rainy = (windDirection) => ({ rain: 3, windSpeed: 8, windDirection, dni: 0 });
