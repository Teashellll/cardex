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
tests/        core, stockage, synchronisation et veilleur ; `fiabilite` et `stockage` rejouent les pertes trouvées à l'audit
```

## Trois décisions qui tiennent l'ensemble

1. **Le stock n'est jamais stocké, il est calculé.** On enregistre des achats et des ventes ; quantité, prix moyen, investi et plus-value en découlent (`core/portfolio.ts`). Corriger un achat corrige tout.
2. **Le cycle de cote est une fonction sans effet de bord** (`core/daily.ts`). L'app et le veilleur l'appellent tous les deux : ils ne peuvent pas diverger.
3. **Chaque ligne porte `updatedAt` et `deleted`.** La fusion entre appareils (`core/merge.ts`) vaut donc pour toute table, y compris les futures.

## Les ouvertures

- Une ouverture est **une seule ligne** (table `openings`) : produit, quantité, date, contenu avec la valeur estimée du jour. Rien n'est écrit dans `transactions`.
- `movements` (`core/openings.ts`) en déduit deux sortes de mouvements jamais enregistrés : `open` (le produit sort au prix moyen) et `pull` (la carte entre avec sa part du coût). Tous les calculs de `core` reçoivent cette liste ; passer `transactions` seul oublierait les ouvertures.
- Le coût est réparti selon les valeurs estimées, à parts égales si aucune n'est connue. Sans contenu, il devient une perte. Un prix inconnu le reste pour les cartes.
- Une version de l'app qui ne connaît pas `openings` conserve la table dans le fichier partagé.

## Le scanner

1. `core/print.ts` isole les caractères du décor : sur les cartes illustrées, le numéro est noir cerclé de blanc. Trois encres sont essayées (`halo`, `dark`, `light`) à plusieurs seuils.
2. `Ballot` (`core/scan.ts`) fait voter les lectures : il en faut deux identiques, avec un total qui existe dans le catalogue.
3. `judge` croise le numéro et le nom, et dit si la carte est sûre ou « à vérifier ». Une carte à vérifier n'entre pas dans le stock sans confirmation.

Mesure du 26 décembre 2026, sur 360 images de cartes réelles rendues penchées, floues et décalées : 292 identifiées d'office, aucune à tort. AR 55/58, ex 53/58. Avant de changer un seuil, refaire cette mesure sur des cartes tirées au hasard.

## Protection des données

- **Saisi et automatique ne partagent jamais une ligne.** Les prix notés (`valuations`) et les liens (`links`) ont leurs tables ; `core/valuation.ts` choisit le prix à afficher. Une actualisation ne peut pas effacer une saisie.
- **`absorb` compare avec l'état présent, sans attente au milieu.** Une modification faite pendant une synchronisation est gardée.
- **Restaurer n'est pas fusionner.** `core/restore.ts` redate les lignes de la sauvegarde ; sinon une suppression, plus récente, l'emporterait.
- **Copies automatiques** (magasin `backups`) : une par jour sur 7 jours, plus une avant chaque conversion, import ou restauration.
- **Fichier partagé `cardex-v2.json`.** L'ancien `cardex.json` est lu, jamais écrit : il reste l'état d'avant la version 2. Un fichier d'un format plus récent est refusé en lecture comme en écriture.
- **Ventes impossibles** : `shortfall` (`core/portfolio.ts`) les refuse à la saisie et les signale si deux appareils en créent une en fusionnant.

## D'où viennent les chiffres

- `ledger` (`core/portfolio.ts`) déroule les mouvements d'une fiche ; prix moyen, ventes, bilan par année et courbe investie en découlent tous.
- **Résultat global** = valeur estimée + ventes encaissées − dépenses totales. **Résultat sur une période** = le même calcul, moins sa valeur au début de la période (`core/timeline.ts`).
- La courbe de valeur est recalculée depuis l'historique des cotes ; les photos quotidiennes (`snapshots`) n'indiquent plus que les jours suivis. Avant sa première cote, une fiche vaut son prix payé.
- **Valeur notée et marché cohabitent** : la valeur notée compte dans le stock, la cote automatique (`market`) nourrit les alertes et les variations (`signal` dans `core/valuation.ts`).
- **Prix payé inconnu** (`priceUnknown`) : la pièce compte dans la valeur, jamais dans l'investi ni dans le gain. À la vente, pièces à prix connu et inconnu partent au prorata. Un achat à 0 € sans cette marque est un cadeau.
- `sameSeries` (`core/quotes.ts`) empêche de prendre un changement de source, de produit ou de précision pour une hausse.
- `cardQuote` lit la cote impression par impression. Une cote non exacte porte `approx` et sa raison `approxWhy`.

### Revenir à la version d'avant (format 1)

Annuler le commit de `main` ne suffit pas : l'ancien code ne sait pas ouvrir la base version 4 de l'appareil. Il faut, sur chaque appareil, effacer les données du site puis reconfigurer la synchronisation : l'ancien code repart alors de `cardex.json`, resté dans l'état d'avant le passage. Ce qui a été saisi depuis n'y est pas, donc télécharger d'abord une sauvegarde.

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
| Nouvelle donnée enregistrée | une interface et une ligne dans `TABLES` (`core/types.ts`), puis augmenter `DB_VERSION` dans `data/db.ts` |
| Changer la forme d'une donnée existante | augmenter `VERSION` (`core/types.ts`) et écrire la conversion dans `migrate` (`core/schema.ts`), avec son test |
| Nouvelle source de cote | `pickQuote` et `fetchQuotes` dans `core` ; prix par langue dans `core/langprice.ts` |
| Réglage commun à tous les appareils | une ligne dans la table `prefs`, comme `basis` |
| Autre source de photos d'items | `tools/build-photos.ts` et `rankProducts` dans `core/items.ts` |
| Nouveau type d'alerte | `AlertKind` dans `core/types.ts`, puis `check` et `describeRule` dans `core/alerts.ts` |
| Autre stockage partagé | un `RemoteStore` avec `pull` et `push`, à côté de `data/sync/github.ts` |
| Rafraîchir le catalogue embarqué | cloner tcgdex/cards-database puis `npm run catalogue -- <dossier>` |

Les écrans n'écrivent pas dans la base pour les achats, ventes et cotes : ils passent par `data/actions.ts`. Après une modification : `npm run check && npm test`.

## Idées pour la suite

Suivi des boosters ouverts (coût contre valeur tirée), échanges, objectifs de budget mensuel, rangement par classeur et par boîte, cotes des cartes gradées, partage d'une liste de recherche en lecture seule.
