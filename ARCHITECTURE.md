# Architecture

Règle unique : les dépendances vont vers le bas. `core` ne connaît personne, `features` ne se connaissent pas entre elles.

```
src/
  features/   un dossier par fonctionnalité, détecté automatiquement
  shared/     écrans communs à plusieurs modules (fiche carte, formulaire d'achat, recherche)
  ui/         briques visuelles (bouton, champ, panneau, graphique), sans logique métier
  themes/     un dossier par style graphique, détecté automatiquement
  app/        coquille : navigation, registre des modules, application du style
  data/       stockage local, catalogue, actions, synchronisation, réglages
  core/       calculs purs et testés : prix moyen, cotes, alertes, fusion, lecture de scan
tools/        veilleur quotidien, cotes et photos du scellé, mise à jour du catalogue
tests/        vérification du core et du veilleur
```

## Trois décisions qui tiennent l'ensemble

1. **Le stock n'est jamais stocké, il est calculé.** On enregistre des achats et des ventes ; quantité, prix moyen, investi et plus-value en découlent (`core/portfolio.ts`). Corriger un achat corrige tout.
2. **Le cycle de cote est une fonction sans effet de bord** (`core/daily.ts`). L'app et le veilleur l'appellent tous les deux : ils ne peuvent pas diverger.
3. **Chaque ligne porte `updatedAt` et `deleted`.** La fusion entre appareils (`core/merge.ts`) vaut donc pour toute table, y compris les futures.

## Ajouter une fonctionnalité

Créer `src/features/echanges/index.tsx`. Rien d'autre à modifier.

```tsx
import type { FeatureModule } from '../../app/module.ts'
import { Repeat } from 'lucide-react'

function Page() {
  return <div className="page"><h1>Échanges</h1></div>
}

export default {
  id: 'echanges', label: 'Échanges', icon: Repeat, order: 60, nav: 'more', Page,
  widgets: [],      // blocs sur l'accueil
  assetPanels: [],  // blocs dans la fiche d'une carte
  settings: [],     // sections dans les réglages
} satisfies FeatureModule
```

Supprimer le dossier retire la fonctionnalité partout.

## Autres ajouts courants

| Besoin | Où |
| --- | --- |
| Nouveau style | `src/themes/<nom>/index.ts` et `style.css` : recopier les jetons d'un style existant |
| Nouvelle donnée enregistrée | une interface et une ligne dans `TABLES` (`core/types.ts`), puis augmenter la version dans `data/db.ts` |
| Nouvelle source de cote | `pickQuote` et `fetchQuotes` dans `core` ; prix par langue dans `core/langprice.ts` |
| Réglage commun à tous les appareils | une ligne dans la table `prefs`, comme `basis` |
| Autre source de photos d'items | `tools/build-photos.ts` et `rankProducts` dans `core/items.ts` |
| Nouveau type d'alerte | `AlertKind` dans `core/types.ts`, puis `check` et `describeRule` dans `core/alerts.ts` |
| Autre stockage partagé | un `RemoteStore` avec `pull` et `push`, à côté de `data/sync/github.ts` |
| Rafraîchir le catalogue embarqué | cloner tcgdex/cards-database puis `npm run catalogue -- <dossier>` |

Les écrans n'écrivent pas dans la base pour les achats, ventes et cotes : ils passent par `data/actions.ts`. Après une modification : `npm run check && npm test`.

## Idées pour la suite

Suivi des boosters ouverts (coût contre valeur tirée), échanges, objectifs de budget mensuel, rangement par classeur et par boîte, cotes des cartes gradées, partage d'une liste de recherche en lecture seule.
