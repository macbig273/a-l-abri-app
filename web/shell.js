// Fichiers de l'app gardés sur l'appareil. tests/pwa.test.js vérifie que la liste est complète.
// Script classique, pas un module : tous les navigateurs n'acceptent pas les modules dans un service worker.
globalThis.SHELL = [
  "./", "app.js", "consent.js", "data-worker.js", "i18n.js", "mask-worker.js", "platform.js", "shadow-layer.js", "shadow-worker.js",
  "shell.js", "store.js", "style.css", "waiting.js", "weather.js", "manifest.webmanifest", "icons/180.png", "icons/192.png", "icons/512.png",
  "lang/de.json", "lang/en.json", "lang/fr.json", "lang/it.json",
  "vendor/maplibre-gl-shared.mjs", "vendor/maplibre-gl-worker.mjs", "vendor/maplibre-gl.css", "vendor/maplibre-gl.mjs",
  "../engine/corrections.js", "../engine/exposure.js", "../engine/graph.js", "../engine/index.js", "../engine/network.js",
  "../engine/projection.js", "../engine/router.js", "../engine/shadow.js", "../engine/skymask.js", "../engine/sun.js",
  "../engine/swiss/cog.js", "../engine/swiss/osm.js", "../engine/swiss/relief.js", "../engine/swiss/source.js",
  "../LICENSES.md",
];
