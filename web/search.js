// Recherche d'adresses et de lieux chez swisstopo.
export async function searchPlaces(text, lang) {
  const q = new URLSearchParams({ type: "locations", searchText: text, origins: "address,gazetteer", limit: 6, sr: 4326, lang });
  const r = await fetch(`https://api3.geo.admin.ch/rest/services/ech/SearchServer?${q}`);
  if (!r.ok) throw new Error(`swisstopo : ${r.status}`);
  return (await r.json()).results.map(({ attrs }) => ({
    label: new DOMParser().parseFromString(attrs.label, "text/html").body.textContent.trim(), lonLat: [attrs.lon, attrs.lat],
  }));
}
