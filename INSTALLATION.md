# Installer Cardex

Compte environ 20 minutes la première fois. Tout est gratuit, avec un seul compte GitHub.

## 1. Mettre l'application en ligne

1. Crée un compte sur https://github.com si tu n'en as pas.
2. Crée un dépôt **public** nommé `cardex` (GitHub demande un dépôt public pour héberger gratuitement un site). Il ne contient que le code, jamais ton stock.
3. Décompresse `cardex-projet.zip`, puis dans le dépôt : *Add file > Upload files*, et glisse **le contenu** du dossier.
   Le dossier `.github` est caché sur Mac : appuie sur `Cmd + Maj + .` pour le voir. S'il manque après l'envoi, crée le fichier `.github/workflows/cardex.yml` avec *Add file > Create new file* et colle son contenu.
4. *Settings > Pages > Source* : choisis **GitHub Actions**.
5. Onglet *Actions > Cardex > Run workflow*. Après deux ou trois minutes, l'adresse de l'app s'affiche : `https://ton-pseudo.github.io/cardex/`.

## 2. L'installer sur tes appareils

- **iPhone** : ouvre l'adresse dans Safari, *Partager > Sur l'écran d'accueil*.
- **Android** : ouvre l'adresse dans Chrome, menu *⋮ > Installer l'application*.
- **Ordinateur** : dans Chrome ou Edge, icône d'installation à droite de la barre d'adresse.

## 3. Partager le même stock entre téléphone et ordinateur

1. Crée un second dépôt, **privé** cette fois, nommé `cardex-donnees`.
2. *Photo de profil > Settings > Developer settings > Personal access tokens > Fine-grained tokens > Generate new token*.
   - *Repository access* : **Only select repositories**, puis `cardex-donnees`.
   - *Permissions > Repository permissions > Contents* : **Read and write**.
   - Choisis la durée la plus longue proposée et note la date : il faudra recréer la clé ensuite.
3. Dans Cardex, *Réglages > Téléphone et ordinateur* : saisis `ton-pseudo/cardex-donnees` et la clé. Fais-le sur chaque appareil.

Cette clé ouvre uniquement ce dépôt. Ne la donne à personne et ne la colle nulle part ailleurs.

## Prix des cartes françaises

**Sans clé ni compte :** colle une fois le lien Cardmarket de chaque carte (sur sa fiche, à l'achat ou dans *Stock > Relever les prix*). Un clic ouvre ensuite sa page, filtrée sur la langue, les vendeurs en France et l'état ; il suffit de recopier la première offre. Cardmarket bloque la lecture automatique de ses pages.

**Automatique, avec une clé :**

Le prix bas publié par Cardmarket mélange toutes les langues. Cardex utilise donc un second service, TCGGO, qui donne l'offre la plus basse par langue.

1. Crée un compte sur https://rapidapi.com puis ouvre https://rapidapi.com/tcggopro/api/pokemon-tcg-api/pricing et choisis l'offre **Basic** à 0 $.
   RapidAPI peut demander une carte bancaire. L'offre comprend 100 demandes par jour, et 0,005 $ par demande au-delà : Cardex s'arrête à 40 par appareil et 15 pour le veilleur. Une demande couvre jusqu'à 20 cartes.
2. Copie ta clé (`X-RapidAPI-Key`) dans *Réglages > Cote*, sur chaque appareil. Pour le veilleur, ajoute-la aussi en secret GitHub sous le nom `RAPIDAPI_KEY`.

Les cartes reverse et 1re édition gardent la tendance toutes langues : ce service ne les distingue pas.

## 4. Recevoir les alertes application fermée

Une application web ne peut pas surveiller les prix quand elle est fermée. Le veilleur le fait à sa place, chaque matin, depuis GitHub.

1. Installe l'application gratuite **ntfy** sur ton téléphone et abonne-toi à un sujet au nom long et impossible à deviner, par exemple `cardex-` suivi de 20 caractères au hasard. Toute personne qui connaît ce nom peut lire les alertes.
2. Dans le dépôt `cardex` : *Settings > Secrets and variables > Actions > New repository secret*, trois fois :

| Nom | Valeur |
| --- | --- |
| `DATA_REPO` | `ton-pseudo/cardex-donnees` |
| `DATA_TOKEN` | la clé de l'étape 3 |
| `NTFY_TOPIC` | le nom du sujet ntfy |

Le même passage quotidien relève les cotes des items scellés, met à jour leurs photos chaque semaine et ajoute un point à tes courbes, même si tu n'ouvres pas l'app.

GitHub met en pause les tâches quotidiennes d'un dépôt public resté 60 jours sans modification. Il prévient par e-mail, et un clic dans l'onglet *Actions* les relance.

## Sans compte GitHub

`Cardex.html` s'ouvre d'un double-clic sur ordinateur, avec les cotes réelles. Pas de partage entre appareils, pas de cote ni de photo automatique pour les items, pas de veilleur. Pour passer ensuite à la version en ligne : *Réglages > Sauvegarde > Télécharger*, puis *Importer* dans l'autre.
