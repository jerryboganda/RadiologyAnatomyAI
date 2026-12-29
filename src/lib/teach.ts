/** Sums and links the teaching screens share. */
import type { Region } from './body'
import { type Assignment, type Klass, REGION_IDS, type Student } from './db'
import { modeOf } from './exams'
import { addDays, daysUntil, iso } from './plan'

const DAY = 86_400_000
export const mean = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0)
export const avg = (s: Student) => mean(REGION_IDS.map((r) => s.mastery[r]))
export const invited = (s: Student) => s.last === 0
export const quietFor = (s: Student, now = Date.now()) => Math.floor((now - s.last) / DAY)
export const finished = (a: Assignment, k: Klass) => k.students.filter((s) => a.results[s.id]).length
export const scores = (a: Assignment) => Object.values(a.results).filter((x) => !!x).map((x) => x!.score)
export const median = (l: number[]) => { const s = [...l].sort((a, b) => a - b), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2]! : (s[n / 2 - 1]! + s[n / 2]!) / 2) : 0 }
export const regionMean = (k: Klass, r: Region) => mean(k.students.filter((s) => !invited(s)).map((s) => s.mastery[r]))
export const weakest = (k: Klass) => [...REGION_IDS].sort((a, b) => regionMean(k, a) - regionMean(k, b))
/** Quiet for more than ten days, or well below the class. */
export const behind = (s: Student, k: Klass, now = Date.now()) => !invited(s) && (quietFor(s, now) > 10 || avg(s) < mean(k.students.filter((x) => !invited(x)).map(avg)) - 0.18)
export const dueText = (a: Assignment, now = new Date()) => { const n = daysUntil(a.due, now); return a.status === 'closed' ? 'Closed' : n < 0 ? `${-n} ${n === -1 ? 'day' : 'days'} late` : n === 0 ? 'Due today' : n === 1 ? 'Due tomorrow' : `Due in ${n} days` }
export const hrefOf = (a: Pick<Assignment, 'mode' | 'regions' | 'count' | 'ref'>) => a.mode === 'exam' ? `/practice/exams?mode=${a.ref}` : a.mode === 'case' ? `/cases/${a.ref}` : `/practice/run?${a.mode === 'scan' ? `mode=scan&scan=${a.ref ?? 'thorax'}&n=${a.count}` : a.mode === 'plate' ? `mode=plate&plate=${a.ref ?? '119-1'}` : a.mode === 'mixed' ? `mode=mixed&region=${a.regions.join()}&n=${a.count}` : `region=${a.regions.join()}&n=${a.count}`}`
/** The same session, but the score goes back to the class. */
export const taskHref = (k: string, a: Assignment) => (a.mode === 'exam' ? `/practice/exams?task=${k}.${a.id}` : a.mode === 'case' ? hrefOf(a) : `${hrefOf(a)}&task=${k}.${a.id}`)
export const MODE = { '3d': '3D body', scan: 'Scan', plate: 'Dissection plate', mixed: 'Mixed', exam: 'Practice exam', case: 'Case' } as Record<string, string>
/** What the work is, in a few words. */
export const whatOf = (a: Pick<Assignment, 'mode' | 'count' | 'ref'>, where = '') => { const m = modeOf(a.ref ?? ''); return a.mode === 'case' ? 'One case' : a.mode === 'exam' ? `${m.t}, ${a.count} ${m.unit[a.count === 1 ? 0 : 1]}` : `${MODE[a.mode]}${where}, ${a.count} questions` }

/** A code people can read out loud: no letters or digits that look alike. */
export const joinCode = (r: () => number) => { const L = 'BCDFGHJKMNPQRTVWX', D = '23456789', p = (s: string) => s[Math.floor(r() * s.length)]!; return `${p(L)}${p(L)}${p(L)}-${p(D)}${p(D)}${p(D)}` }
export type Invite = { ok: { name: string; email: string }[]; bad: string[]; twice: string[]; already: string[] }
/** Reads a pasted list: one address per line, or "Name <address>", commas and semicolons welcome. */
export function readInvites(text: string, have: string[]): Invite {
  const o: Invite = { ok: [], bad: [], twice: [], already: [] }, seen = new Set<string>(), old = new Set(have.map((x) => x.toLowerCase()))
  for (const raw of text.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean)) {
    const m = raw.match(/^(.*?)<?([^\s<>@]+@[^\s<>@]+\.[a-z]{2,})>?$/i), mail = m?.[2]?.toLowerCase()
    if (!mail) { o.bad.push(raw); continue }
    if (old.has(mail)) { o.already.push(mail); continue } if (seen.has(mail)) { o.twice.push(mail); continue }
    seen.add(mail); const named = m![1]!.replace(/["']/g, '').trim(); o.ok.push({ email: mail, name: named || mail.split('@')[0]!.split(/[._-]+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') })
  }
  return o
}
const cell = (v: string | number) => { const s = String(v), t = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s; return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t }
export const csv = (rows: (string | number)[][]) => rows.map((r) => r.map(cell).join(',')).join('\r\n')
export function download(name: string, text: string, type = 'text/csv') { const u = URL.createObjectURL(new Blob(['\ufeff', text], { type: `${type};charset=utf-8` })), a = document.createElement('a'); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 2000) }
export const inDays = (n: number) => iso(addDays(new Date(), n))
