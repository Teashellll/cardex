# Cardex

Application personnelle de gestion de cartes Pokémon, sur téléphone et ordinateur : stock et prix d'achat, cotes Cardmarket, prix moyen, courbe investi / valeur, alertes, scanner et classeur de collection.

- **Mettre en ligne et installer** : [INSTALLATION.md](INSTALLATION.md)
- **Ajouter une fonctionnalité** : [ARCHITECTURE.md](ARCHITECTURE.md)

| Commande | Effet |
| --- | --- |
| `npm install` puis `npm run dev` | Lance l'app en développement (ajouter `?demo` à l'adresse pour des données fictives) |
| `npm test` | Vérifie les calculs, les alertes, la synchronisation et le veilleur |
| `npm run build` | Fabrique le site dans `dist/` |
| `npm run build:single` | Fabrique un seul fichier HTML dans `dist-single/` |
| `npm run build:demo` | Fabrique la démonstration dans `dist-demo/` |

Données et illustrations : [TCGdex](https://tcgdex.dev). Cotes : Cardmarket et TCGplayer via TCGdex. Catalogue embarqué : [tcgdex/cards-database](https://github.com/tcgdex/cards-database), licence MIT. Projet personnel, sans lien avec The Pokémon Company.
