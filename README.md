# À l'abri

**Un GPS à pied qui ne cherche pas le chemin le plus court, mais le plus agréable maintenant** : sans soleil dans les yeux, et au sec quand il pleut.

*A walking GPS for Switzerland that avoids sun in your eyes and rain. Interface in German, French, Italian and English.*

> Codé en vibe coding, et bourré. Ça marche étonnamment bien, mais garde un œil sur la route.

## Essayer

<a href="https://macbig273.github.io/a-l-abri-app/"><img src="docs/img/qr.png" width="200" alt="QR code vers https://macbig273.github.io/a-l-abri-app/"></a>

Scanne ce code avec ton téléphone, ou ouvre **https://macbig273.github.io/a-l-abri-app/**

Pour l'installer comme une app :
- **Android** : bouton « Installer l'app », ou menu ⋮ puis « Ajouter à l'écran d'accueil ».
- **iPhone** : dans Safari, Partager, puis « Sur l'écran d'accueil ».

![Carte avec les ombres et deux itinéraires, Confort et Direct](docs/img/apercu.png)

## Ce que ça fait

- **Deux itinéraires** : le plus direct et le plus confortable, avec les minutes de soleil de face et de pluie.
- **Le bon moment** : chaque point du trajet est évalué à l'heure où tu y passes. Le soleil de face pèse bien plus lourd que le soleil dans le dos.
- **Temps en rab** : tu dis combien de minutes de marche en plus tu acceptes pour être mieux.
- **Ombre ou pluie** : l'app choisit selon la météo, ou tu décides. En mode ombre, les ombres s'affichent sur la carte ; un bouton les masque pour mieux voir le trajet.
- **Bâtiments en relief** : un bouton affiche ceux que l'app connaît, avec leur hauteur mesurée au laser.
- **Départ ou arrivée** : partir maintenant, partir à une heure donnée, ou arriver à l'heure.
- **Suivre le trajet** : il est verrouillé, la carte suit ta position et montre le temps et la distance qui restent. Écran éteint, la position est coupée : elle revient en quelques secondes quand tu ressors le téléphone.
- **Partager un trajet** : le lien contient le départ, l'arrivée, l'heure, le temps en rab et le mode. Celui qui l'ouvre voit le trajet calculé chez lui.
- **Corrections** : un arbre coupé, un nouveau bâtiment ou un balcon se signalent sur la carte. Elles restent sur ton appareil.

## Comment ça marche

Il n'y a pas de serveur de calcul. Ton appareil télécharge le relief de swisstopo et les rues d'OpenStreetMap autour du trajet. Pour chaque trottoir, tous les 3 mètres, il calcule ensuite quelles parties du ciel sont cachées par les bâtiments, les arbres et les montagnes. Le soleil et la pluie arrivent tous deux en ligne droite : il suffit de regarder si leur direction est bouchée.

Le premier trajet dans un quartier prend souvent de 15 secondes à une minute, parfois plus. Ensuite, tout est gardé en mémoire et c'est presque immédiat.

## Limites

- Suisse uniquement, 6 km au maximum à vol d'oiseau.
- C'est un prototype vibe codé bourré : les ombres n'ont pas encore été vérifiées sur place. Ne le suis pas les yeux fermés.
- Balcons et avant-toits sont mal connus, ce qui compte surtout pour la pluie.
- Il faut du réseau pour un nouveau quartier, la recherche d'adresse et la météo.
- Les rues viennent de serveurs bénévoles, parfois lents ou en panne.

## Vie privée

Au premier lancement, l'app demande ton accord avant de contacter le moindre service externe. Il se retire dans les réglages. Les itinéraires sont calculés sur l'appareil, sans compte ni suivi. La recherche d'adresse passe par swisstopo. La météo, le relief, les rues et le fond de carte sont demandés à leurs services pour le secteur affiché : ils voient donc à peu près quel quartier t'intéresse. Un lien partagé contient les lieux exacts, visibles pour qui le reçoit ; ils sont placés après le `#`, que le navigateur n'envoie pas au site.

## Lancer chez soi

Des fichiers statiques, rien à compiler. Depuis la racine du dépôt :

```
python -m http.server 5180
```

Puis ouvrir http://localhost:5180/web/

- `engine/` : lecture des données, relief, ombres, choix du trajet. JavaScript sans dépendance.
- `web/` : l'interface. Les textes sont dans `web/lang/`, un fichier par langue.

## Sources et licences

Données © swisstopo, © les contributeurs d'OpenStreetMap, MétéoSuisse via Open-Meteo. Liste complète des API, bibliothèques et licences : [LICENSES.md](LICENSES.md).

Le code de l'app, lui, est sous [licence « Fais-en ce que tu veux, mais tu me dois une bière »](LICENSE), un mélange de WTFPL et de Beerware.
