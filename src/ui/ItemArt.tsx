import { useEffect, useState } from 'react'
import { guessSet, logoUrls, type SetInfo } from '../data/catalog/index.ts'

/** Emballage dessiné selon le type d'item, avec le logo officiel de son extension quand il est connu. */
const PALETTE = [['#e8412f', '#a82416'], ['#2f7fc4', '#1c5488'], ['#7a5bd0', '#4f3799'], ['#1f9a77', '#116450'], ['#d9731a', '#9a4c08'], ['#c23f86', '#872459']]
const K = '#1f1a3d'

function Shape({ type, a, b }: { type: string; a: string; b: string }) {
  const s = { stroke: K, strokeWidth: 1.6, strokeLinejoin: 'round' as const }
  const pack = (x: number, y: number, w: number, h: number, r = 0) => <g key={x + '-' + r} transform={`rotate(${r} ${x + w / 2} ${y + h / 2})`}><rect x={x} y={y} width={w} height={h} rx="1" fill={a} {...s} /><path d={`M${x} ${y + h * 0.09}h${w}M${x} ${y + h * 0.91}h${w}`} {...s} strokeWidth="1" /><path d={`M${x + w * 0.2} ${y + h * 0.14}L${x + w * 0.42} ${y + h * 0.14}L${x + w * 0.22} ${y + h * 0.5}Z`} fill="#fff" opacity=".35" /></g>
  if (type === 'Booster') return pack(12, 8, 39, 72)
  if (type === 'Tripack' || type === 'Blister') return <><rect x="6" y="5" width="51" height="78" rx="3" fill="#fff" {...s} /><rect x="26" y="9" width="11" height="4" rx="2" fill={K} /><g>{type === 'Tripack' ? [pack(9, 18, 20, 34, -7), pack(34, 18, 20, 34, 7), pack(21, 17, 21, 36)] : pack(20, 17, 23, 36)}</g><rect x="6" y="56" width="51" height="27" rx="3" fill={b} {...s} /></>
  if (type === 'Tin') return <><rect x="7" y="22" width="49" height="54" rx="9" fill={b} {...s} /><rect x="5" y="14" width="53" height="15" rx="7" fill={a} {...s} /><path d="M12 19h20" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity=".6" /></>
  if (type === 'Display') return <><path d="M9 33L15 9H48L54 33Z" fill={b} {...s} />{[13, 22, 31, 40].map((x) => <rect key={x} x={x} y="24" width="10" height="16" fill={a} {...s} strokeWidth="1.2" />)}<rect x="5" y="35" width="53" height="42" rx="1.5" fill={a} {...s} /><path d="M5 68H58V75.5a1.5 1.5 0 0 1-1.5 1.5H6.5A1.5 1.5 0 0 1 5 75.500Z" fill={b} {...s} /></>
  if (type === 'ETB') return <><path d="M7 20L14 11H56V69L50 77Z" fill={b} {...s} /><rect x="7" y="20" width="43" height="57" rx="1" fill={a} {...s} /><path d="M7 34H50" {...s} /><circle cx="28.500" cy="34" r="5" fill="#fff" {...s} /></>
  if (type === 'Coffret') return <><rect x="4" y="14" width="55" height="62" rx="2" fill={a} {...s} /><rect x="9" y="19" width="45" height="26" rx="2" fill="#dcecf5" {...s} strokeWidth="1.2" />{[13, 25, 37].map((x) => <rect key={x} x={x} y="23" width="11" height="18" rx="1" fill={b} {...s} strokeWidth="1" />)}</>
  return <><path d="M5 28L31.500 15L58 28V66L31.500 79L5 66Z" fill={a} {...s} /><path d="M5 28L31.500 41L58 28M31.500 41V79" fill="none" {...s} /></>
}

export function ItemArt({ name, type = 'Autre' }: { name: string; type?: string }) {
  const [set, setSet] = useState<SetInfo>(), [i, setI] = useState(0)
  useEffect(() => { let on = true; setI(0); void guessSet(name).then((s) => { if (on) setSet(s) }); return () => { on = false } }, [name])
  let h = 0
  for (const c of set?.id ?? name) h = (h * 31 + c.charCodeAt(0)) % 9973
  const [a, b] = PALETTE[h % PALETTE.length], logos = set ? logoUrls(set) : []
  return <div className="cardimg itemart" role="img" aria-label={name}><svg viewBox="0 0 63 88" aria-hidden><Shape type={type} a={a} b={b} /></svg>
    {logos[i] ? <img src={logos[i]} alt="" loading="lazy" onError={() => setI(i + 1)} /> : set && <span aria-hidden>{set.name}</span>}</div>
}
