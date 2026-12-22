import { settings, useSettings } from '../data/settings.ts'

export interface ThemeInfo { id: string; name: string; description: string; swatches: [string, string, string]; bar: { light: string; dark: string } }
/** Un style = un dossier dans src/themes avec index.ts (fiche) et style.css (jetons). Détection automatique. */
const files = import.meta.glob<{ default: ThemeInfo & { order: number } }>('../themes/*/index.ts', { eager: true })
export const themes = Object.values(files).map((f) => f.default).sort((a, b) => a.order - b.order)

export function applyTheme() {
  const { style, mode } = settings(), root = document.documentElement
  const theme = themes.find((t) => t.id === style) ?? themes[0]
  root.dataset.style = theme.id
  root.dataset.mode = mode
  const dark = mode === 'dark' || (mode === 'auto' && (root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches))
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? theme.bar.dark : theme.bar.light)
}
/** En mode auto, suit le téléphone ou l'ordinateur en direct. */
export function watchSystemTheme() { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme) }
export const useTheme = () => { useSettings(); return themes.find((t) => t.id === settings().style) ?? themes[0] }
