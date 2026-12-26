import type { ComponentType } from 'react'
import type { LucideIcon } from '../ui/icons.ts'
import type { Asset } from '../core/types.ts'

/**
 * Contrat d'un module. Un dossier dans src/features dont index.tsx exporte par défaut un FeatureModule
 * est détecté tout seul : navigation, page, widgets d'accueil, panneaux de fiche et réglages.
 */
export interface FeatureModule {
  /** Sert d'adresse : #id ou #id-parametre. */
  id: string
  label: string
  icon: LucideIcon
  order: number
  /** main : barre du bas sur téléphone. more : en haut sur téléphone. side : menu de l'ordinateur seulement. Tous sont dans ce menu. */
  nav: 'main' | 'more' | 'side'
  Page: ComponentType<{ param?: string }>
  /** Pastille de la navigation (hook React). */
  useBadge?: () => number
  widgets?: { id: string; order: number; Component: ComponentType }[]
  assetPanels?: { id: string; order: number; Component: ComponentType<{ asset: Asset }> }[]
  settings?: { id: string; order: number; title: string; Component: ComponentType }[]
  /** Appelé une fois au démarrage. */
  start?: () => void
}
