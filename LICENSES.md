# Sources, API et licences

Le code de ce projet a sa propre licence : [LICENSE](LICENSE). Cette page liste tout le reste.

Tout ce que l'app utilise, même gratuit. Aucune clé d'API. Conditions relues en décembre 2026, sauf mention « à relire ».

## API et données appelées par la page

| Service | Sert à | Licence ou conditions | Attribution | Limites |
|---|---|---|---|---|
| [swisstopo swissSURFACE3D Raster](https://www.swisstopo.admin.ch/en/terms-of-use-free-geodata-and-geoservices) | hauteur des toits et des arbres | données ouvertes (OGD), usage commercial permis | © swisstopo, obligatoire | usage excessif interdit |
| swisstopo swissALTI3D | altitude du sol | idem | © swisstopo | idem |
| [API STAC de geo.admin.ch](https://data.geo.admin.ch) | trouver le fichier de chaque km² | conditions de geo.admin.ch, à relire | © swisstopo | idem |
| Recherche geo.admin.ch (`api3.geo.admin.ch`) | recherche d'adresses | conditions de geo.admin.ch, à relire | © swisstopo | idem |
| swisstopo SWISSIMAGE (`wmts.geo.admin.ch`) | photo aérienne | données ouvertes, usage commercial permis | © swisstopo | idem |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) | rues, passages, contours des bâtiments | ODbL 1.0 | © les contributeurs d'OpenStreetMap, obligatoire | une base dérivée diffusée doit rester sous ODbL |
| Overpass : [`overpass.osm.ch`](https://overpass.osm.ch) (association OSM suisse), puis en secours [`ovp.dresel.systems`](https://ovp.dresel.systems/faq.html) et [`overpass.private.coffee`](https://overpass.private.coffee/) | lire OpenStreetMap par secteur | services bénévoles, sans garantie | celle d'OpenStreetMap | osm.ch : aucune limite publiée ; dresel.systems : 4 requêtes à la fois par adresse IP, requêtes journalisées 14 jours, prévenir avant un usage important ; private.coffee : prévenir au-delà de 10 requêtes par seconde |
| [AWS Terrain Tiles](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) (Mapzen/Tilezen) | montagnes lointaines | plusieurs sources libres | à reprendre de la page liée, obligatoire | - |
| [Open-Meteo](https://open-meteo.com/en/terms) (modèles ICON de MétéoSuisse) | pluie, vent, soleil | données CC BY 4.0 | Open-Meteo et MétéoSuisse | **API gratuite réservée au non commercial**, moins de 10 000 appels par jour |
| [OpenFreeMap](https://openfreemap.org/) | fond de carte | usage commercial permis | OpenFreeMap © OpenMapTiles, données OpenStreetMap | pas de limite de vues |

## Bibliothèque embarquée

| Nom | Sert à | Licence |
|---|---|---|
| [MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js) 6.23.1 (`web/vendor/`) | afficher la carte | BSD 3 clauses |

La lecture des GeoTIFF, la projection suisse, la position du soleil et le routage sont écrits dans ce projet.

## Seulement pour le développement

| Nom | Sert à | Licence |
|---|---|---|
| swisstopo swissBUILDINGS3D 3.0 et swissSURFACE3D (LiDAR) | relief de référence des tests | données ouvertes, © swisstopo |
| Copernicus DEM GLO-30 | horizon des données de test | licence Copernicus DEM, attribution obligatoire, à relire |
| numpy, numba, rasterio, shapely | préparer ces données (`pipeline/`) | BSD |
| pyogrio, pyproj, pytest | idem | MIT |

## À régler avant une sortie publique

- **Open-Meteo** : si l'app rapporte de l'argent (vente, publicité, abonnement), il faut leur offre payante ou une autre source météo.
- **Overpass** : serveurs bénévoles. Avant un usage important, prévenir ceux qui les tiennent (ticket 008).
- **Attributions** : la carte affiche l'essentiel et renvoie ici. Le texte complet d'AWS Terrain Tiles reste à ajouter.
