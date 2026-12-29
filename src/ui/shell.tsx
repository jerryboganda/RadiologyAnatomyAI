import { A, useBeforeLeave, useLocation } from '@solidjs/router'
import { Activity, BarChart3, Bell, BookCheck, Boxes, ClipboardList, Compass, CreditCard, FileClock, GraduationCap, Images, LifeBuoy, LogOut, Moon, PersonStanding, ScanLine, Search, Settings2, Sun, Target, UserPlus, UserRound, Users } from 'lucide-solid'
import { createEffect, createMemo, ErrorBoundary, lazy, onCleanup, onMount, type ParentProps, Show, Suspense } from 'solid-js'
import { atlas } from '../engine/atlas'
import { api, guest } from '../lib/api'
import { bodyReady } from '../lib/body'
import { db, write, type Role, myNotices } from '../lib/db'
import { fault } from '../lib/fault'
import { lens, watchFps } from '../lib/glass'
import { isDark, setSettings } from '../lib/settings'
import { bindRouter, go, HOME, palette, setPalette, setTutorOpen, setVoiceOpen, sitting, tutorOpen, voiceOpen } from '../lib/ui'
import { engine, stageHost, startAtlas } from '../lib/view'
import { here, report, ReportDialog } from './report'
import { ago, attempt, Avatar, Btn, Glide, type GlideItem, IconBtn, initials, Menu, Tips, Toasts } from './kit'

const Palette = lazy(() => import('./palette')), Tutor = lazy(() => import('../tutor/Tutor'))
// the import itself sits behind the flag, so a production build contains none of it
const Preview = __PREVIEW__ ? lazy(() => import('./preview')) : () => null, Voice = __PREVIEW__ ? lazy(() => import('../tutor/Voice')) : () => null

type Item = GlideItem & { match: RegExp }
const NAV: Record<Role, Item[]> = {
  learner: [
    { value: 'today', label: 'Today', href: '/', icon: () => <Compass />, match: /^\/(plan)?$/ }, { value: 'atlas', label: 'Atlas', href: '/atlas', icon: () => <PersonStanding />, match: /^\/atlas/ },
    { value: 'scans', label: 'Scans', href: '/scans', icon: () => <ScanLine />, match: /^\/(my-)?scans/ }, { value: 'learn', label: 'Learn', href: '/learn', icon: () => <Activity />, match: /^\/(learn|plates|library|physiology|cases|voxel)/ },
    { value: 'practice', label: 'Practice', href: '/practice', icon: () => <Target />, match: /^\/practice/ },
  ],
  reviewer: [
    { value: 'queue', label: 'Queue', href: '/review', icon: () => <ClipboardList />, match: /^\/review(?!\/published)/ }, { value: 'published', label: 'Published', href: '/review/published', icon: () => <BookCheck />, match: /^\/review\/published/ },
    ...(__PREVIEW__ ? [] : [{ value: 'cases', label: 'Cases', href: '/author', icon: () => <Images />, match: /^\/(author|cases)/ }]),
    { value: 'atlas', label: 'Atlas', href: '/atlas', icon: () => <PersonStanding />, match: /^\/atlas/ }, { value: 'scans', label: 'Scans', href: '/scans', icon: () => <ScanLine />, match: /^\/scans/ },
  ],
  educator: [
    { value: 'teach', label: 'Classes', href: '/teach', icon: () => <GraduationCap />, match: /^\/teach/ }, { value: 'atlas', label: 'Atlas', href: '/atlas', icon: () => <PersonStanding />, match: /^\/atlas/ },
    { value: 'scans', label: 'Scans', href: '/scans', icon: () => <ScanLine />, match: /^\/scans/ }, { value: 'learn', label: 'Library', href: '/learn', icon: () => <Activity />, match: /^\/(learn|plates|library|physiology|cases|voxel)/ },
  ],
  admin: [
    { value: 'overview', label: 'Overview', href: '/admin', icon: () => <BarChart3 />, match: /^\/admin$/ }, { value: 'users', label: 'Users', href: '/admin/users', icon: () => <Users />, match: /^\/admin\/users/ },
    { value: 'content', label: 'Content', href: '/admin/content', icon: () => <Boxes />, match: /^\/(admin\/content|review|author)/ }, { value: 'billing', label: 'Billing', href: '/admin/billing', icon: () => <CreditCard />, match: /^\/admin\/billing/ },
    { value: 'log', label: 'Audit log', href: '/admin/log', icon: () => <FileClock />, match: /^\/admin\/log/ },
  ],
}

export const Logo = () => <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M3 21.5 16 28l13-6.5-3.6-1.8L16 24.4l-9.4-4.7z" fill="var(--tissue-bone)" stroke="var(--ink-3)" stroke-width=".6" /><path d="M3 15.8 16 22.3l13-6.5-3.6-1.8L16 18.7 6.6 14z" fill="var(--tissue-muscle)" /><path d="M16 3.6 3 10.1l13 6.5 13-6.5z" fill="var(--accent)" /></svg>

/** The body lives behind the pages. It is created on first use and kept, so coming back is instant. */
function Stage() {
  let host!: HTMLDivElement
  createEffect(() => { if (stageHost() === 'off') return; void startAtlas(); if (bodyReady() && engine() !== 'failed') { const a = atlas(); if (!host.contains(a.canvas)) a.attach(host) } })
  onMount(() => { const t = setInterval(() => { if (stageHost() !== 'off' && engine() === 'ready') { const f = atlas().fps; if (f) watchFps(f) } }, 100); onCleanup(() => clearInterval(t)) })
  return <div ref={host} class="stage" classList={{ on: stageHost() !== 'off', [`as-${stageHost()}`]: true }} />
}

function Dock() {
  const l = useLocation()
  let el!: HTMLElement
  onMount(() => onCleanup(lens(el)))
  const items = () => NAV[db.role], on = createMemo(() => items().find((i) => i.match.test(l.pathname))?.value ?? '')
  return <nav ref={el} class="dock glass" aria-label="Main">
    <A href={HOME[db.role]} class="logo" aria-label="Strata, home"><Logo /></A>
    <Glide nav vertical={innerWidth > 899} items={items()} value={on()} label="Main" radius={19} class={innerWidth > 899 ? '' : 'block'} />
  </nav>
}

function Bar() {
  let a!: HTMLButtonElement, b!: HTMLDivElement
  onMount(() => { const x = lens(a), y = lens(b); onCleanup(() => { x(); y() }) })
  const unread = () => myNotices().filter((n) => !n.read).length
  return <header class="bar">
    <button ref={a} type="button" class="finder glass" onClick={() => setPalette(true)}><Search /><span class="trunc">Search structures, scans and lessons</span><span class="kbd">/</span></button>
    <div ref={b} class="bar-r glass">
      <IconBtn label="Ask the tutor" keys="T" aria-expanded={tutorOpen()} class="orb-b" onClick={() => setTutorOpen(!tutorOpen())}><span class="orb" /></IconBtn>
      <Menu label="Notifications" trigger={(t) => <IconBtn {...t} label={unread() ? `Notifications, ${unread()} unread` : 'Notifications'}><Bell /><Show when={unread()}><span class="badge num" aria-hidden="true">{unread()}</span></Show></IconBtn>} items={() => [
        ...myNotices().slice(0, 6).map((n) => ({ label: `${n.title}, ${ago(n.at)}`, checked: undefined, icon: () => <Bell style={{ color: n.read ? 'var(--ink-3)' : 'var(--accent-text)' }} />, on: () => { write((d) => { d.notices.find((x) => x.id === n.id)!.read = true }); go(n.href) } })),
        ...(myNotices().length ? ['line' as const, { label: 'Mark all as read', disabled: !unread(), on: () => write((d) => { for (const n of myNotices(d)) n.read = true }) }] : []), { label: 'Notification settings', icon: () => <Settings2 />, href: '/account/notifications' },
      ]} />
      <Menu label="Account" trigger={(t) => <button type="button" {...t} class="icon-btn" aria-label={`Account, ${db.me.name} (${initials(db.me.name)})`}><Avatar name={db.me.name} size={30} color={db.me.avatar} /></button>} items={() => [
        ...(guest() ? [{ label: 'Create a free account', icon: () => <UserPlus />, href: '/signin?new=1' }] : []), { label: 'Profile', icon: () => <UserRound />, href: '/account/profile' }, ...(db.role === 'learner' && !guest() ? [{ label: 'Plan and billing', icon: () => <CreditCard />, href: '/account/plan' }] : []), { label: 'Settings', icon: () => <Settings2 />, href: '/account/settings' }, ...(__PREVIEW__ ? [] : [{ label: 'Write to us', icon: () => <LifeBuoy />, on: () => report('help', here()) }]), 'line',
        { label: isDark() ? 'Use light look' : 'Use dark look', icon: () => (isDark() ? <Sun /> : <Moon />), on: () => setSettings('theme', isDark() ? 'light' : 'dark') }, 'line',
        { label: guest() ? 'Leave' : 'Sign out', icon: () => <LogOut />, on: () => void attempt(() => api.account.signOut()).then((ok) => ok && go('/welcome')) },
      ]} />
    </div>
  </header>
}

function Keys() {
  onMount(() => {
    const f = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement, typing = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable
      if (sitting()) return
      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing)) { e.preventDefault(); if (db.signedIn) setPalette(true); return }
      if (typing || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]') || !db.signedIn) return
      if (e.key === 't' || e.key === 'T') setTutorOpen(!tutorOpen()); else if (e.key === 'Escape' && tutorOpen()) setTutorOpen(false); else if (__PREVIEW__ && (e.key === 'v' || e.key === 'V')) setVoiceOpen(!voiceOpen())
    }
    addEventListener('keydown', f); onCleanup(() => removeEventListener('keydown', f))
  })
  return null
}

function Crash(p: { error: Error; reset: () => void }) {
  onMount(() => fault(p.error))
  return <main class="page"><div class="wrap narrow"><div class="state" role="alert"><h1>This screen stopped working</h1><p class="muted">{p.error.message}</p><div class="row"><Btn kind="primary" onClick={p.reset}>Try again</Btn><Btn onClick={() => { go(HOME[db.role]); p.reset() }}>Go home</Btn></div></div></div></main>
}

export function Shell(p: ParentProps) {
  bindRouter()
  const l = useLocation()
  const bare = createMemo(() => !db.signedIn || /^\/(welcome|signin|start)/.test(l.pathname))
  const quiet = createMemo(() => sitting() || (/^\/practice\/(run|cards)/.test(l.pathname) && !l.search.includes('all=1')))
  let main: HTMLDivElement | undefined
  useBeforeLeave(() => { setPalette(false) })
  createEffect((was: string | undefined) => { const now = l.pathname; if (was && was !== now) { scrollTo(0, 0); queueMicrotask(() => { if (!document.activeElement || document.activeElement === document.body) main?.focus({ preventScroll: true }) }) } return now })
  return <div class="app" classList={{ bare: bare(), quiet: quiet(), tutoring: tutorOpen() && !bare() && matchMedia('(min-width: 1180px)').matches }}>
    <Stage />
    <Show when={!bare()}><a class="skip btn" href="#main" onClick={(e) => { e.preventDefault(); main?.focus() }}>Skip to content</a><Dock /><Bar /></Show>
    <div id="main" ref={main} tabIndex={-1} class="outlet">
      <ErrorBoundary fallback={(e, reset) => <Crash error={e as Error} reset={reset} />}><Suspense fallback={<main class="page"><div class="wrap" aria-busy="true"><div class="skel" style={{ height: '34px', width: '220px', margin: '16px 0 24px' }} /><div class="skel" style={{ height: '320px' }} /></div></main>}>{p.children}</Suspense></ErrorBoundary>
    </div>
    <Suspense><Show when={palette()}><Palette /></Show></Suspense>
    <Suspense><Show when={db.signedIn && !bare()}><Tutor /></Show></Suspense>
    <Suspense><Show when={__PREVIEW__ && voiceOpen()}><Voice /></Show></Suspense>
    <Suspense><Preview /></Suspense>
    <Show when={!__PREVIEW__}><ReportDialog /></Show><Toasts /><Tips /><Keys />
  </div>
}
