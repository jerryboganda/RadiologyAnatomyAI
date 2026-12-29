import raw from './guides.txt?raw'
import { normal } from '../lib/body'
import type { Cite } from '../lib/checked'

/** Pages to look things up while reading pictures. Our own words; each one names where its facts come from. */
export const KINDS = ['Search order', 'Differential', 'Normal values', 'Report template', 'Scoring system', 'Physics and safety'] as const
export type Kind = (typeof KINDS)[number]
export type Part = { h: string; body: ({ list: string[] } | { rows: string[][] })[] }
export type Guide = { id: string; title: string; kind: Kind; is: string; see: string; parts: Part[]; src: Cite[] }

const link = (s: string) => (/^NBK\d+$/.test(s) ? `https://www.ncbi.nlm.nih.gov/books/${s}/` : s.startsWith('10.') ? `https://doi.org/${s}` : s)
export function parseGuides(text: string): Guide[] {
  return text.replaceAll('\r\n', '\n').split(/^# /m).slice(1).map((b) => {
    const [h, ...rest] = b.trim().split('\n'), [id, title, kind] = h!.split('|').map((x) => x.trim()), g: Guide = { id: id!, title: title!, kind: kind as Kind, is: '', see: '', parts: [], src: [] }
    const last = () => { if (!g.parts.length) g.parts.push({ h: '', body: [] }); return g.parts.at(-1)!.body }
    for (const l of rest) {
      if (l.startsWith('in: ')) g.is = l.slice(4)
      else if (l.startsWith('see: ')) g.see = l.slice(5)
      else if (l.startsWith('src: ')) { const [t, u] = l.slice(5).split(' | '); g.src.push({ text: t!, url: link(u!) }) }
      else if (l.startsWith('## ')) g.parts.push({ h: l.slice(3), body: [] })
      else if (l.startsWith('- ')) { const p = last(), e = p.at(-1); if (e && 'list' in e) e.list.push(l.slice(2)); else p.push({ list: [l.slice(2)] }) }
      else if (l.startsWith('|')) { const r = l.replace(/^\||\|$/g, '').split('|').map((x) => x.trim()), p = last(), e = p.at(-1); if (e && 'rows' in e) e.rows.push(r); else p.push({ rows: [r] }) }
      else if (l.trim()) throw new Error(`${id}: ${l}`)
    }
    return g
  })
}
export const GUIDES = parseGuides(raw)
export const guide = (id: string) => GUIDES.find((g) => g.id === id)
const words = new Map(GUIDES.map((g) => [g.id, normal(JSON.stringify([g.title, g.kind, g.is, g.parts]))]))
/** Titles first, then pages that hold every word somewhere. */
export function findGuides(q: string): Guide[] { const w = normal(q).split(/\s+/).filter(Boolean), at = (g: Guide) => w.every((x) => normal(g.title).includes(x)); return GUIDES.filter((g) => w.every((x) => words.get(g.id)!.includes(x))).sort((a, b) => +at(b) - +at(a)) }
