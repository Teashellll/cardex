import type { FeatureModule } from './module.ts'

const files = import.meta.glob<{ default: FeatureModule }>('../features/*/index.tsx', { eager: true })
let list: FeatureModule[] | undefined

/** Tous les modules installés, triés. Fonction et non constante : les modules peuvent eux-mêmes lire le registre. */
export const modules = () => (list ??= Object.values(files).map((f) => f.default).sort((a, b) => a.order - b.order))

const sorted = <T extends { order: number }>(l: T[]) => l.sort((a, b) => a.order - b.order)
export const widgets = () => sorted(modules().flatMap((m) => m.widgets ?? []))
export const assetPanels = () => sorted(modules().flatMap((m) => m.assetPanels ?? []))
export const settingsSections = () => sorted(modules().flatMap((m) => m.settings ?? []))
