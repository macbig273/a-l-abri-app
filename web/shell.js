// Fichiers de l'app gardés sur l'appareil. tests/pwa.test.js vérifie que la liste est complète.
// Script classique, pas un module : tous les navigateurs n'acceptent pas les modules dans un service worker.
globalThis.SHELL = [
  "./", "app.js", "buildings-layer.js", "consent.js", "data-worker.js", "dom.js", "fixes.js", "follow.js", "i18n.js", "install.js", "kinds.js", "link.js", "map-view.js",
  "mask-worker.js", "measures.js", "mode.js", "places.js", "platform.js", "routes-view.js", "search.js", "shadow-layer.js", "shadow-worker.js",
  "shell.js", "store.js", "style.css", "waiting.js", "weather.js", "manifest.webmanifest", "icons/180.png", "icons/192.png", "icons/512.png",
  "lang/de.json", "lang/en.json", "lang/fr.json", "lang/it.json",
  "vendor/maplibre-gl-shared.mjs", "vendor/maplibre-gl-worker.mjs", "vendor/maplibre-gl.css", "vendor/maplibre-gl.mjs",
  "../engine/buildings.js", "../engine/corrections.js", "../engine/exposure.js", "../engine/fallback.js", "../engine/graph.js", "../engine/index.js", "../engine/network.js", "../engine/progress.js",
  "../engine/projection.js", "../engine/router.js", "../engine/shadow.js", "../engine/skymask.js", "../engine/sun.js",
  "../engine/swiss/cog.js", "../engine/swiss/memo.js", "../engine/swiss/osm.js", "../engine/swiss/relief.js", "../engine/swiss/source.js",
  "../engine/swiss/swisstopo.js", "../engine/swiss/terrarium.js",
  "../LICENSES.md",
];
