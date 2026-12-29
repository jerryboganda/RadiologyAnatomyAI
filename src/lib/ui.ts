/** Overlay state and navigation helpers shared by the shell, the tutor and the screens. */
import { useIsRouting, useNavigate } from '@solidjs/router'
import { createSignal } from 'solid-js'
import type { Role } from './db'
import { frame, morph } from './motion'

export const [palette, setPalette] = createSignal(false)
export const [tutorOpen, setTutorOpen] = createSignal(false)
export const [voiceOpen, setVoiceOpen] = createSignal(false)
/** What the learner is looking at, so the tutor can answer "what is this?". */
export const [context, setContext] = createSignal<{ kind: 'atlas' | 'scan' | 'plate' | 'physio' | 'case' | 'page'; title: string; ref?: string; detail?: string }>({ kind: 'page', title: 'Strata' })
/** Question handed to the tutor by a button elsewhere. */
export const [asked, setAsked] = createSignal<{ text: string; n: number }>()
/** True while the tutor asks "what is this?", so no label gives the answer away. */
export const [secret, setSecret] = createSignal(false)
/** True while somebody sits an exam: menus, search and the tutor stay away until it is handed in. */
export const [sitting, setSitting] = createSignal(false)
let n = 0
export const askTutor = (text: string) => { setTutorOpen(true); setAsked({ text, n: ++n }) }

let nav: ReturnType<typeof useNavigate> | undefined, routing: () => boolean = () => false
/** Called once inside the router so code outside components can navigate. */
export function bindRouter() { nav = useNavigate(); routing = useIsRouting() }
export const go = (href: string, o?: { replace?: boolean }) => nav?.(href, o)
const kept = new Map<string, number>()
export const keepScroll = () => kept.set(location.pathname, scrollY)
export const restoreScroll = () => { const y = kept.get(location.pathname); if (y) scrollTo(0, y) }
/** Open a page so the pressed picture grows into it. */
export function open(href: string, el?: HTMLElement | null) {
  keepScroll()
  return morph(async () => { nav?.(href); const t = performance.now(); do await frame(); while (routing() && performance.now() - t < 900); await frame() }, el)
}
export const HOME: Record<Role, string> = { learner: '/', reviewer: '/review', educator: '/teach', admin: '/admin' }
export const setTitle = (t: string) => { document.title = t ? `${t} | Strata` : 'Strata' }
