import { A, useParams } from '@solidjs/router'
import { Bell, Box, Check, CircleUserRound, CreditCard, Download, FileDown, HardDriveDownload, Image, Pause, Play, RotateCcw, ScanLine, SlidersHorizontal, Trash2 } from 'lucide-solid'
import { createEffect, createMemo, createSignal, For, type JSX, Match, on, type ParentProps, Show, Switch as Sw } from 'solid-js'
import { createStore } from 'solid-js/store'
import { api } from '../lib/api'
import { type Cycle, longDate, money, nextDate, perMonth, PRICE, saving } from '../lib/billing'
import { db, type DB, resetDb, write, myNotices } from '../lib/db'
import { drop, fetchPack, type Pack, PACKS, pause, running, used } from '../lib/offline'
import { iso } from '../lib/plan'
import { thumb } from '../lib/scans'
import { isDark, resetSettings, setSettings, settings } from '../lib/settings'
import { go, setContext, setTitle } from '../lib/ui'
import { ago, attempt, Avatar, Btn, day, Dialog, Empty, Field, Glide, IconBtn, Meter, Switch, toast } from '../ui/kit'
import { isPro } from '../ui/pro'

const TABS = { profile: ['Profile', CircleUserRound], plan: ['Plan and billing', CreditCard], offline: ['Offline', HardDriveDownload], settings: ['Settings', SlidersHorizontal], notifications: ['Notifications', Bell] } as const
type Tab = keyof typeof TABS
export default function Account() {
  const par = useParams<{ tab?: string }>(), tabs = createMemo(() => (Object.keys(TABS) as Tab[]).filter((t) => db.role === 'learner' || !/plan|offline/.test(t))), tab = createMemo<Tab>(() => (tabs().includes(par.tab as Tab) ? (par.tab as Tab) : 'profile'))
  setContext({ kind: 'page', title: 'Account' }); createEffect(() => setTitle(TABS[tab()][0]))
  return <main class="page"><div class="wrap narrow acc"><h1 class="vh">Account</h1>
    <div class="acc-t"><Glide nav scroll label="Account sections" value={tab()} items={tabs().map((t) => { const I = TABS[t][1]; return { value: t, label: TABS[t][0], icon: () => <I />, href: `/account/${t}` } })} /></div>
    <Sw><Match when={tab() === 'profile'}><Profile /></Match><Match when={tab() === 'plan'}><Plan /></Match><Match when={tab() === 'offline'}><Offline /></Match><Match when={tab() === 'settings'}><Settings /></Match><Match when={tab() === 'notifications'}><Notifications /></Match></Sw>
  </div></main>
}
const Row = (p: ParentProps<{ label: string; hint?: string }>) => <div class="set-r"><div class="grow"><b>{p.label}</b><Show when={p.hint}><p class="small muted">{p.hint}</p></Show></div>{p.children}</div>
const Sec = (p: ParentProps<{ title: string; body?: string; act?: JSX.Element }>) => <section class="set"><div class="shelf-h"><div class="col gap1"><h2>{p.title}</h2><Show when={p.body}><p class="small muted">{p.body}</p></Show></div>{p.act}</div>{p.children}</section>

const STAGES = ['Medical student', 'Resident or fellow', 'Radiographer', 'Nurse or midwife', 'Physiotherapist', 'Dentistry student', 'Teacher', 'Curious person']
function Profile() {
  const from = () => ({ name: db.me.name, email: db.me.email, stage: db.me.stage, avatar: db.me.avatar }), [f, set] = createStore(from()), [err, setErr] = createSignal<{ name?: string; email?: string }>({}), [busy, setBusy] = createSignal(false), [saved, setSaved] = createSignal(false), [kill, setKill] = createSignal(false), [word, setWord] = createSignal(''), [going, setGoing] = createSignal(false)
  const [pw, setPw] = createStore({ old: '', now: '' }), [pe, setPe] = createSignal<{ old?: string; now?: string; all?: string }>({}), [pb, setPb] = createSignal(false), [pd, setPd] = createSignal(false)
  createEffect(on(() => db.me.name + db.me.email, () => set(from()), { defer: true }))
  const dirty = () => (Object.keys(from()) as (keyof ReturnType<typeof from>)[]).some((k) => f[k] !== db.me[k])
  const put = (k: 'name' | 'email' | 'stage' | 'avatar', v: string) => { set(k, v); setErr((e) => ({ ...e, [k]: undefined })); setSaved(false) }
  const save = async (e: Event) => {
    e.preventDefault(); if (busy() || !dirty()) return
    const x: { name?: string; email?: string } = {}; if (f.name.trim().length < 2) x.name = 'Enter your name.'; if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(f.email.trim())) x.email = 'This address is missing something, such as the part after @.'
    setErr(x); if (x.name || x.email) { document.getElementById(x.name ? 'ac-n' : 'ac-e')?.focus(); return }
    setBusy(true); const v = { ...f, name: f.name.trim(), email: f.email.trim() }; if (await attempt(() => api.commit('profile', (d) => { Object.assign(d.me, v) }), false)) setSaved(true); setBusy(false)
  }
  const change = async (e: Event) => {
    e.preventDefault(); if (pb()) return
    const x: { old?: string; now?: string } = {}; if (!pw.old) x.old = 'Enter the password you use now.'; if (pw.now.length < 10) x.now = pw.now ? `Use at least 10 characters. You have ${pw.now.length}.` : 'Enter a new password.'; else if (pw.now === pw.old) x.now = 'This is the password you already have.'
    setPe(x); if (x.old || x.now) { document.getElementById(x.old ? 'ac-p' : 'ac-q')?.focus(); return }
    setPb(true); try { await api.ping('password'); setPw({ old: '', now: '' }); setPd(true) } catch (k) { setPe({ all: (k as Error).message }) } finally { setPb(false) }
  }
  const save2 = () => { const { me, plan, study, cards, sessions, notes, views, physio, cases, prefs } = db, u = URL.createObjectURL(new Blob([JSON.stringify({ exported: new Date().toISOString(), me, plan, study, cards, sessions, notes, views, physio, cases, prefs }, null, 2)], { type: 'application/json' })), a = document.createElement('a'); a.href = u; a.download = `strata-${iso(new Date())}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); toast('Your data is in your downloads folder.') }
  const remove = async () => { if (word().trim().toLowerCase() !== 'delete' || going()) return; setGoing(true); const ok = await attempt(() => api.ping('delete'), false); setGoing(false); if (!ok) return; setKill(false); resetDb(); go('/welcome'); toast('Your account and everything in it is gone from this browser.') }
  return <>
    <form class="set" onSubmit={save} noValidate>
      <div class="me"><Avatar name={f.name || '?'} size={84} color={f.avatar} /><div class="col gap3"><h2>{f.name || 'Your name'}</h2><div class="sws" role="radiogroup" aria-label="Colour of your initials"><For each={['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)']}>{(c, i) => <button type="button" role="radio" aria-checked={f.avatar === c} aria-label={['Blue', 'Red', 'Green', 'Gold', 'Pink'][i()]} style={{ '--h': c }} onClick={() => put('avatar', c)}><Check /></button>}</For></div></div></div>
      <div class="co-2"><Field id="ac-n" label="Name" error={err().name}><input id="ac-n" class="input" autocomplete="name" value={f.name} aria-invalid={!!err().name} onInput={(e) => put('name', e.currentTarget.value)} /></Field>
        <Field id="ac-e" label="Email" error={err().email}><input id="ac-e" class="input" type="email" autocomplete="email" value={f.email} aria-invalid={!!err().email} onInput={(e) => put('email', e.currentTarget.value)} /></Field></div>
      <Field id="ac-s" label="What you do"><select id="ac-s" class="input" value={f.stage} onChange={(e) => put('stage', e.currentTarget.value)}><For each={STAGES.includes(f.stage) ? STAGES : [f.stage, ...STAGES]}>{(s) => <option value={s}>{s}</option>}</For></select></Field>
      <div class="row"><Btn kind="primary" type="submit" busy={busy()} disabled={!dirty()}>Save</Btn><Show when={dirty()}><Btn kind="plain" onClick={() => { set(from()); setErr({}) }}>Discard</Btn></Show><Show when={saved() && !dirty()}><span class="small good-t" role="status"><Check />Saved</span></Show></div></form>
    <Show when={db.role === 'learner'}><Sec title="Study goals" act={<Btn sm href="/plan">Open the plan</Btn>}><dl class="dl"><dt>Goal</dt><dd>{db.me.goal}</dd><dt>Exam</dt><dd>{longDate(db.study.exam)}</dd><dt>Each day</dt><dd>{db.study.minutes} minutes</dd></dl></Sec></Show>
    <form class="set" onSubmit={change} noValidate><h2>Password</h2><div class="co-2"><Field id="ac-p" label="Password now" error={pe().old}><input id="ac-p" class="input" type="password" autocomplete="current-password" value={pw.old} aria-invalid={!!pe().old} onInput={(e) => { setPw('old', e.currentTarget.value); setPe({}); setPd(false) }} /></Field><Field id="ac-q" label="New password" error={pe().now} hint="At least 10 characters"><input id="ac-q" class="input" type="password" autocomplete="new-password" value={pw.now} aria-invalid={!!pe().now} onInput={(e) => { setPw('now', e.currentTarget.value); setPe({}); setPd(false) }} /></Field></div><Show when={pe().all}><p class="note bad" role="alert">{pe().all}</p></Show><div class="row"><Btn type="submit" busy={pb()}>Change password</Btn><Show when={pd()}><span class="small good-t" role="status"><Check />Changed</span></Show></div></form>
    <Sec title="Your data"><Row label="Take a copy" hint="Your cards, results, notes and plan in one file."><Btn sm onClick={save2}><FileDown />Download</Btn></Row><Row label="Delete the account" hint="Removes everything above. This cannot be undone."><Btn sm kind="danger" onClick={() => { setWord(''); setKill(true) }}>Delete</Btn></Row></Sec>
    <Dialog open={kill()} onClose={() => setKill(false)} title="Delete your account?" footer={<><Btn onClick={() => setKill(false)}>Keep it</Btn><Btn kind="danger" disabled={word().trim().toLowerCase() !== 'delete'} busy={going()} onClick={remove}>Delete for good</Btn></>}><div class="col gap4"><p>{db.cards.length} cards, {db.sessions.length} results, {db.notes.length} {db.notes.length === 1 ? 'note' : 'notes'} and your study plan go with it.</p><Field id="ac-d" label="Type delete to confirm"><input id="ac-d" class="input" autocomplete="off" value={word()} onInput={(e) => setWord(e.currentTarget.value)} onKeyDown={(e) => e.key === 'Enter' && void remove()} /></Field></div></Dialog>
  </>
}

const WHY = ['It costs too much', 'I finished my exam', 'Something is missing', 'I use something else']
function Plan() {
  const p = () => db.plan, pro = () => p().tier === 'Pro', [stop, setStop] = createSignal(false), [why, setWhy] = createSignal(''), [busy, setBusy] = createSignal(''), [bill, setBill] = createSignal<DB['plan']['invoices'][number]>(), [swap, setSwap] = createSignal(false), other = (): Cycle => (p().cycle === 'year' ? 'month' : 'year')
  const act = async (k: string, f: (d: DB) => void) => { setBusy(k); const ok = await attempt(() => api.commit('plan', f), false); setBusy(''); return ok }
  const end = async () => { if (await act('stop', (d) => { d.plan.cancelled = true })) { setStop(false); toast(`Pro stays on until ${longDate(p().renews!)}.`, { act: 'Undo', on: () => void act('back', (d) => { d.plan.cancelled = false }) }) } }
  return <>
    <section class="set plan-c"><Show when={pro()} fallback={<><div class="col gap3 grow"><h2 class="big">You are on the free plan</h2><p class="muted">The whole body, every plate and case, and one of your own scans. Pro adds the last three studies, the last three lessons and everything offline.</p><div class="row wrap"><Btn kind="primary" href="/pricing">See Pro, from ${perMonth('year')} a month</Btn></div></div><img src={thumb('aorta')} alt="" /></>}>
      <div class="col gap3 grow"><h2 class="big">Pro, paid by the {p().cycle}</h2><p class="muted">{p().cancelled ? `Ends on ${longDate(p().renews!)}. After that you are back on the free plan with all your work.` : `${money(PRICE[p().cycle])} on ${longDate(p().renews!)}, from ${p().card}.`}</p>
        <div class="row wrap"><Show when={!p().cancelled} fallback={<Btn kind="primary" busy={busy() === 'back'} onClick={() => void act('back', (d) => { d.plan.cancelled = false })}>Keep Pro</Btn>}><Btn onClick={() => setSwap(true)}>Pay by the {other()} instead</Btn><Btn kind="plain" onClick={() => { setWhy(''); setStop(true) }}>Stop Pro</Btn></Show></div></div></Show></section>
    <Sec title="Receipts"><Show when={p().invoices.length} fallback={<p class="muted small">Receipts collect here once you have paid for something.</p>}><div class="panel tbl-wrap"><table class="tbl"><thead><tr><th>Date</th><th>For</th><th class="r">Amount</th><th>Status</th><th><span class="vh">Open</span></th></tr></thead><tbody><For each={p().invoices}>{(i) => <tr><td class="num">{new Date(i.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</td><td>Strata Pro</td><td class="num r">{i.amount}</td><td><span class={`tag ${i.status === 'Paid' ? 'good' : ''}`}>{i.status}</span></td><td class="r"><Btn sm kind="plain" onClick={() => setBill(i)}>View</Btn></td></tr>}</For></tbody></table></div></Show></Sec>
    <Dialog open={swap()} onClose={() => setSwap(false)} title={`Pay by the ${other()}?`} footer={<><Btn onClick={() => setSwap(false)}>Leave it</Btn><Btn kind="primary" busy={busy() === 'swap'} onClick={async () => { const c = other(); if (await act('swap', (d) => { d.plan.cycle = c })) setSwap(false) }}>Change</Btn></>}><p>From {longDate(p().renews ?? iso(new Date()))} you pay {money(PRICE[other()])} every {other()}. {other() === 'year' ? `That is ${saving}% less over a year.` : `That is $${PRICE.month * 12 - PRICE.year} more over a year.`} Nothing is charged today.</p></Dialog>
    <Dialog open={stop()} onClose={() => setStop(false)} title="Stop Pro?" footer={<><Btn onClick={() => setStop(false)}>Keep Pro</Btn><Btn kind="danger" busy={busy() === 'stop'} onClick={end}>Stop at the end of the {p().cycle}</Btn></>}><div class="col gap4"><p>Pro stays on until {longDate(p().renews ?? iso(new Date()))}. Then three studies, three lessons and offline packs lock. Cards, results and notes stay.</p><fieldset class="col gap3 plain"><legend class="field-l">What made you stop? You can skip this.</legend><For each={WHY}>{(w) => <label class="check"><input type="radio" name="why" checked={why() === w} onChange={() => setWhy(w)} /><span>{w}</span></label>}</For></fieldset></div></Dialog>
    <Dialog open={!!bill()} onClose={() => setBill(undefined)} title="Receipt" footer={<Btn onClick={() => print()}><Download />Print or save</Btn>}><Show when={bill()}>{(i) => <dl class="dl rec"><dt>Number</dt><dd class="num">{i().id.toUpperCase()}</dd><dt>Date</dt><dd>{longDate(new Date(i().at))}</dd><dt>Paid by</dt><dd>{db.me.name}, {db.me.email}</dd><dt>Card</dt><dd>{p().card}</dd><dt>For</dt><dd>Strata Pro, until {longDate(nextDate(i().amount === money(PRICE.year) ? 'year' : 'month', new Date(i().at)))}</dd><dt>Total</dt><dd><b class="num">{i().amount}</b></dd></dl>}</Show><p class="tiny faint" style={{ 'margin-top': '16px' }}>Simulated receipt. No money changed hands.</p></Dialog>
  </>
}

function Offline() {
  const total = PACKS.reduce((t, x) => t + x.mb, 0), icon = (id: string) => (id === 'body' ? <Box /> : id === 'plates' ? <Image /> : <ScanLine />)
  const remove = (p: Pack) => { const was = db.offline[p.id]!; drop(p.id); toast(`${p.title} removed from this device.`, { act: 'Undo', on: () => write((d) => { d.offline[p.id] = was }) }) }
  const open = () => PACKS.filter((p) => !p.pro || isPro()), left = () => open().filter((p) => db.offline[p.id] !== 'saved' && !running[p.id])
  return <>
    <section class="set"><div class="shelf-h"><div class="col gap1"><h2>Study without a connection</h2><p class="small muted">Downloads are simulated here: the bars and sizes are real, the files are not kept.</p></div><Show when={left().length > 1}><Btn sm onClick={() => left().forEach(fetchPack)}><Download />Save all {left().length}</Btn></Show></div>
      <div class="col"><div class="row between small"><span class="num">{used().toFixed(used() < 10 ? 1 : 0)} MB on this device</span><span class="num faint">{total.toFixed(0)} MB in total</span></div><Meter value={used() / total} label="Offline space used" color="var(--accent-line)" /></div>
      <ul class="res-l"><For each={PACKS}>{(p) => { const v = () => db.offline[p.id], shut = () => !!p.pro && !isPro() && v() !== 'saved'
        return <li class="off" classList={{ shut: shut() }}><span class="off-i">{icon(p.id)}</span><span class="grow col" style={{ gap: '3px' }}><b class="trunc">{p.title}</b><Show when={typeof v() === 'number'} fallback={<span class="small muted trunc">{p.note}</span>}><span class="off-m"><Meter value={v() as number} label={p.title} color="var(--accent-line)" /></span></Show></span><span class="num small faint">{p.mb} MB</span>
          <Sw><Match when={shut()}><A href="/pricing" class="link small off-b">Pro</A></Match><Match when={v() === 'saved'}><span class="off-b row"><span class="good-t small"><Check />Saved</span><IconBtn sm label={`Remove ${p.title}`} onClick={() => remove(p)}><Trash2 /></IconBtn></span></Match><Match when={running[p.id]}><span class="off-b row"><span class="num small">{Math.round((v() as number) * 100)}%</span><IconBtn sm label={`Pause ${p.title}`} onClick={() => pause(p.id)}><Pause /></IconBtn></span></Match><Match when={typeof v() === 'number'}><span class="off-b row"><IconBtn sm label={`Resume ${p.title}`} onClick={() => fetchPack(p)}><Play /></IconBtn><IconBtn sm label={`Cancel ${p.title}`} onClick={() => drop(p.id)}><Trash2 /></IconBtn></span></Match><Match when={true}><span class="off-b"><IconBtn sm label={`Save ${p.title} for offline`} onClick={() => fetchPack(p)}><Download /></IconBtn></span></Match></Sw></li> }}</For></ul></section>
  </>
}

const KEYS: [string, string][] = [['/', 'Search everything'], ['T', 'Tutor'], ['V', 'Voice mode'], ['L', 'Layers, or the list of structures on a scan'], ['H', 'Hide the selected structure'], ['I', 'Show it alone'], ['X', 'See through what covers it'], ['0', 'Start again'], ['W', 'Brightness and contrast on a scan'], ['M', 'Measure on a scan'], ['C', 'Colour every structure on a scan'], ['N', 'Names on a scan']]
function Settings() {
  return <>
    <section class="set"><h2>Look</h2>
      <figure class="set-s"><img src={thumb('thorax')} alt="" /><div class="glass set-g"><IconBtn label="Example control" tabIndex={-1}><ScanLine /></IconBtn><IconBtn label="Example control" tabIndex={-1} on><Box /></IconBtn><IconBtn label="Example control" tabIndex={-1}><Image /></IconBtn></div><figcaption class="vh">How floating controls look over a scan</figcaption></figure>
      <Row label="Theme" hint={settings.theme === 'system' ? `Follows your device, ${isDark() ? 'dark' : 'light'} right now.` : undefined}><Glide soft label="Theme" value={settings.theme} onChange={(v) => setSettings('theme', v)} items={[{ value: 'system', label: 'Device' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} /></Row>
      <Row label="Glass" hint="How much you see through floating controls."><Glide soft label="Glass" value={settings.glass} onChange={(v) => setSettings('glass', v)} items={[{ value: 'full', label: 'Clear' }, { value: 'reduced', label: 'Frosted' }, { value: 'solid', label: 'Solid' }]} /></Row>
      <Row label="Turn glass down when 3D gets slow" hint="Keeps the body moving smoothly on older computers."><Switch label="Turn glass down when 3D gets slow" on={settings.autoGlass} onChange={(v) => setSettings('autoGlass', v)} /></Row>
      <Row label="Motion" hint={settings.motion === 'system' ? 'Follows the setting on your device.' : undefined}><Glide soft label="Motion" value={settings.motion} onChange={(v) => setSettings('motion', v)} items={[{ value: 'system', label: 'Device' }, { value: 'full', label: 'Full' }, { value: 'reduced', label: 'Reduced' }]} /></Row></section>
    <section class="set"><h2>3D, names and voice</h2>
      <Row label="3D detail" hint="Automatic lowers the detail only while things move."><Glide soft label="3D detail" value={settings.detail} onChange={(v) => setSettings('detail', v)} items={[{ value: 'auto', label: 'Automatic' }, { value: 'high', label: 'High' }, { value: 'low', label: 'Low' }]} /></Row>
      <Row label="Latin names" hint="Shown under the English name."><Switch label="Latin names" on={settings.latin} onChange={(v) => setSettings('latin', v)} /></Row>
      <Row label="Spoken answers" hint="Voice mode reads the tutor's answers aloud."><Switch label="Spoken answers" on={settings.voice} onChange={(v) => setSettings('voice', v)} /></Row></section>
    <section class="set keys-s"><h2>Keyboard</h2><dl class="keys"><For each={KEYS}>{([k, t]) => <div><dt><span class="kbd">{k}</span></dt><dd>{t}</dd></div>}</For></dl></section>
    <div><Btn sm onClick={() => { const was = { ...settings }; resetSettings(); toast('Settings are back to the start.', { act: 'Undo', on: () => setSettings(was) }) }}><RotateCcw />Reset settings</Btn></div>
  </>
}

function Notifications() {
  const flip = (k: 'reminders' | 'weekly' | 'product', v: boolean) => void attempt(() => api.optimistic('prefs', (d) => { d.prefs[k] = v }, (d) => { d.prefs[k] = !v }))
  const unread = () => myNotices().filter((n) => !n.read)
  return <>
    <section class="set"><h2>What we may send you</h2>
      <Row label="Study reminder" hint={db.prefs.reminders ? `Every study day at ${db.prefs.reminderAt}. Rest days stay quiet.` : 'Off'}><Show when={db.prefs.reminders}><input type="time" class="input num set-time" aria-label="Reminder time" value={db.prefs.reminderAt} onChange={(e) => { const v = e.currentTarget.value, was = db.prefs.reminderAt; if (!v) { e.currentTarget.value = was; return } void attempt(() => api.optimistic('prefs', (d) => { d.prefs.reminderAt = v }, (d) => { d.prefs.reminderAt = was })) }} /></Show><Switch label="Study reminder" on={db.prefs.reminders} onChange={(v) => flip('reminders', v)} /></Row>
      <Row label="Weekly summary" hint="What you covered and what is slipping, on Sunday."><Switch label="Weekly summary" on={db.prefs.weekly} onChange={(v) => flip('weekly', v)} /></Row>
      <Row label="New on Strata" hint="New studies, plates and lessons. A few times a year."><Switch label="New on Strata" on={db.prefs.product} onChange={(v) => flip('product', v)} /></Row></section>
    <Sec title="Recent" act={<Show when={unread().length}><Btn sm kind="plain" onClick={() => { const ids = unread().map((n) => n.id); void attempt(() => api.optimistic('read', (d) => { for (const n of myNotices(d)) n.read = true }, (d) => { for (const n of d.notices) if (ids.includes(n.id)) n.read = false })) }}>Mark all as read</Btn></Show>}>
      <Show when={myNotices().length} fallback={<Empty icon={() => <Bell />} title="Nothing yet" body="Reminders and assignments show up here." />}><ul class="res-l"><For each={myNotices()}>{(n) => <li><A href={n.href} class="lrow ntc" onClick={() => write((d) => { d.notices.find((x) => x.id === n.id)!.read = true })}><span class="grow col" style={{ gap: 0 }}><b classList={{ old: n.read }}>{n.title}</b><span class="small muted">{n.body}</span></span><Show when={!n.read}><span class="tag hot">New</span></Show><time class="small faint num" dateTime={new Date(n.at).toISOString()} title={day(n.at)}>{ago(n.at)}</time></A></li>}</For></ul></Show></Sec>
  </>
}
