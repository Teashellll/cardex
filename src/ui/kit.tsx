import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { TrendingDown, TrendingUp, X, type LucideIcon } from './icons.ts'
import { ErrorBoundary } from './ErrorBoundary.tsx'
import { parseAmount, percent, signedMoney } from '../core/format.ts'

/** Briques d'interface. Aucune couleur ici : tout vient des jetons du style actif. */
const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(' ')

export function Button({ kind = 'plain', icon: Icon, children, className, busy, ...p }: { kind?: 'primary' | 'plain' | 'ghost' | 'danger'; icon?: LucideIcon; busy?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...p} disabled={p.disabled || busy} className={cx('btn', `btn-${kind}`, !children && 'btn-icon', className)}>{Icon && <Icon size={18} aria-hidden className={busy ? 'spin' : undefined} />}{children}</button>
}

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, string][]; label: string }) {
  return <div className="seg" role="group" aria-label={label}>{options.map(([v, l]) => <button type="button" key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{l}</button>)}</div>
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId()
  return <div className="field"><label htmlFor={id}>{label}</label>{children(id)}{hint && <small>{hint}</small>}</div>
}

/** Champ de montant : accepte « 12,50 » comme « 12.5 ». */
export function MoneyInput({ value, onChange, suffix = '€', ...p }: { value: string; onChange: (s: string) => void; suffix?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const bad = value !== '' && parseAmount(value) === undefined
  return <div className="affix"><input {...p} inputMode="decimal" autoComplete="off" value={value} aria-invalid={bad} onChange={(e) => onChange(e.target.value)} /><span aria-hidden>{suffix}</span></div>
}

/** Gain ou perte : signe et icône en plus de la couleur. */
export function Delta({ amount, ratio, size = 15 }: { amount?: number; ratio?: number; size?: number }) {
  const v = amount ?? ratio ?? 0
  if (Math.abs(v) < 0.0005) return <span className="delta">stable</span>
  const Icon = v > 0 ? TrendingUp : TrendingDown
  return <span className={cx('delta', v > 0 ? 'up' : 'down')}><Icon size={size} aria-hidden />{amount != null && signedMoney(amount)}{ratio != null && (amount != null ? ` (${percent(ratio)})` : percent(ratio))}</span>
}

export function Progress({ value, max, label }: { value: number; max: number; label: string }) {
  return <div className="progress" role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={max}><i style={{ width: `${max ? Math.min(100, (value / max) * 100) : 0}%` }} /></div>
}

export function Empty({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children?: ReactNode }) {
  return <div className="empty"><Icon size={34} aria-hidden /><h3>{title}</h3>{children}</div>
}

export function Section({ title, action, children, className }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={cx('section', className)}><header><h2>{title}</h2>{action}</header>{children}</section>
}

/* ---------- Panneaux et messages, ouvrables depuis n'importe quel module ---------- */
interface SheetEntry { key: number; title: string; body: ReactNode; wide?: boolean }
let sheets: SheetEntry[] = [], seq = 0
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())
export function openSheet(title: string, body: ReactNode, o: { wide?: boolean } = {}) { sheets = [...sheets, { key: ++seq, title, body, ...o }]; emit() }
export function closeSheet() { sheets = sheets.slice(0, -1); emit() }
export function closeAllSheets() { sheets = []; emit() }

interface ToastEntry { key: number; text: string; action?: { label: string; run: () => void } }
let toasts: ToastEntry[] = []
export function toast(text: string, action?: ToastEntry['action']) {
  const key = ++seq
  toasts = [{ key, text, action }]; emit()
  setTimeout(() => { toasts = toasts.filter((t) => t.key !== key); emit() }, Math.max(action ? 5000 : 3000, text.length * 60))
}
/** Confirmation intégrée : les dialogues natifs sont bloqués dans certains contextes. */
export function confirmSheet(title: string, text: string, label: string, run: () => void) {
  openSheet(title, <div className="stack"><p>{text}</p><div className="row end"><Button onClick={closeSheet}>Annuler</Button><Button kind="danger" onClick={() => { closeSheet(); run() }}>{label}</Button></div></div>)
}

function SheetView({ s, top }: { s: SheetEntry; top: boolean }) {
  const ref = useRef<HTMLDivElement>(null), id = useId()
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    ref.current?.focus()
    return () => before?.focus?.()
  }, [])
  const trap = (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab') return
    const f = [...ref.current!.querySelectorAll<HTMLElement>('button:not(:disabled),input,select,textarea,a[href],summary')].filter((x) => x.offsetParent)
    const edge = e.shiftKey ? f[0] : f[f.length - 1]
    if (document.activeElement === edge || (e.shiftKey && document.activeElement === ref.current)) { e.preventDefault(); (e.shiftKey ? f[f.length - 1] : f[0])?.focus() }
  }
  return <div className="veil" onMouseDown={(e) => e.target === e.currentTarget && closeSheet()}>
    <div className={cx('sheet', s.wide && 'wide')} role="dialog" aria-modal={top} aria-labelledby={id} tabIndex={-1} ref={ref} onKeyDown={trap}>
      <header><h2 id={id}>{s.title}</h2><Button kind="ghost" icon={X} aria-label="Fermer" onClick={closeSheet} /></header>
      <div className="sheet-body"><ErrorBoundary what="Cette fiche">{s.body}</ErrorBoundary></div>
    </div>
  </div>
}

export function Overlays() {
  const [, tick] = useState(0)
  useEffect(() => { const f = () => tick((n) => n + 1); subs.add(f); return () => { subs.delete(f) } }, [])
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape' && sheets.length) closeSheet() }
    window.addEventListener('keydown', f)
    return () => window.removeEventListener('keydown', f)
  }, [])
  const open = sheets.length > 0
  useEffect(() => { document.documentElement.classList.toggle('locked', open) }, [open])
  return createPortal(<>
    {sheets.map((s, i) => <SheetView key={s.key} s={s} top={i === sheets.length - 1} />)}
    <div className="toasts" role="status" aria-live="polite">{toasts.map((t) => <div key={t.key} className="toast"><span>{t.text}</span>{t.action && <button type="button" onClick={t.action.run}>{t.action.label}</button>}</div>)}</div>
  </>, document.body)
}
