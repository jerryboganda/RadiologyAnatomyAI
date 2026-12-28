/** Simulated downloads. They keep running when you leave the page, pause when the connection goes, and pick up where they stopped. */
import { createStore } from 'solid-js/store'
import { toast } from '../ui/kit'
import { scenario } from './api'
import { db, write } from './db'
import { SCANS } from './scans'

export type Pack = { id: string; title: string; note: string; mb: number; pro?: boolean }
export const PACKS: Pack[] = [
  { id: 'body', title: 'The 3D body', note: 'Every structure, with names and descriptions', mb: 17 },
  { id: 'plates', title: 'Dissection plates', note: '24 plates, including the depth pictures', mb: 9, pro: true },
  ...SCANS.map((s) => ({ id: `scan-${s.id}`, title: s.title, note: `${s.count} labelled structures`, mb: s.mb, pro: true })),
]
export const [running, setRunning] = createStore<Record<string, boolean>>({})
const timers = new Map<string, number>()
export function pause(id: string) { clearInterval(timers.get(id)); timers.delete(id); setRunning(id, false) }
export function fetchPack(p: Pack) {
  if (timers.has(p.id) || db.offline[p.id] === 'saved') return
  if (scenario.net === 'offline') { toast('You are offline. The download starts when you are back.', { bad: true, act: 'Try again', on: () => fetchPack(p) }); return }
  if (typeof db.offline[p.id] !== 'number') write((d) => { d.offline[p.id] = 0 })
  setRunning(p.id, true)
  timers.set(p.id, window.setInterval(() => {
    const at = db.offline[p.id]; if (typeof at !== 'number') { pause(p.id); return }
    if (scenario.net === 'offline') { pause(p.id); toast(`${p.title} paused at ${Math.round(at * 100)}%. You are offline.`, { bad: true, act: 'Resume', on: () => fetchPack(p) }); return }
    const v = at + ((scenario.net === 'slow' ? 1.2 : 9) * 0.14) / p.mb
    write((d) => { d.offline[p.id] = v >= 1 ? 'saved' : v })
    if (v >= 1) pause(p.id)
  }, 140))
}
export const drop = (id: string) => { pause(id); write((d) => { delete d.offline[id] }) }
export const used = () => PACKS.reduce((t, p) => { const v = db.offline[p.id]; return t + (v === 'saved' ? p.mb : typeof v === 'number' ? v * p.mb : 0) }, 0)
