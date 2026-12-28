import { A } from '@solidjs/router'
import { Check, CircleCheckBig, ListChecks, Mail } from 'lucide-solid'
import { createMemo, createSignal, For, Show } from 'solid-js'
import { createStore } from 'solid-js/store'
import { api, useQuery } from '../lib/api'
import type { Report } from '../lib/shapes'
import { setContext, setTitle } from '../lib/ui'
import { ago, attempt, Btn, day, Empty, Field, Load, SkelRows, toast } from '../ui/kit'

/** Where the item itself can be corrected. */
const desk = (about: string) => (about.startsWith('case-') ? `/author/cases/${about.slice(5)}` : /^(plate|text|lesson|labels)-/.test(about) ? `/review/${about}` : '')
/** What people wrote about a mistake. Administrators also see questions about an account. */
export default function Reports() {
  setTitle('Reports'); setContext({ kind: 'page', title: 'Reports' })
  const q = useQuery(() => api.reports.list()), [say, setSay] = createStore<Record<string, string>>({}), [busy, setBusy] = createSignal('')
  const wait = createMemo(() => (q.data() ?? []).filter((r) => !r.done)), done = createMemo(() => (q.data() ?? []).filter((r) => r.done))
  const close = async (r: Report) => { if (busy()) return; setBusy(r.id); const t = r.member ? (say[r.id] ?? '').trim() : ''; if (await attempt(() => api.reports.close(r.id, t), false)) { toast(t ? `Closed. ${r.by} gets your answer.` : 'Closed.'); q.retry() } setBusy('') }
  const Said = (p: { r: Report }) => <><div class="row wrap between"><h3><Show when={p.r.about !== 'help'} fallback="A question"><A class="link" href={p.r.href}>{p.r.title}</A></Show></h3><time class="small faint num" dateTime={new Date(p.r.at).toISOString()} title={day(p.r.at)}>{ago(p.r.at)}</time></div><p class="rep-t">{p.r.text}</p><p class="small muted">{p.r.by}{p.r.mail ? `, ${p.r.mail}` : ''}</p></>
  return <main class="page"><div class="wrap mid">
    <header class="head"><h1>Reports</h1><Btn href="/review">Back to the queue</Btn><p>Mistakes that people found, newest first. Correct the item, then close the report. Your answer reaches the person as a notification.</p></header>
    <Load q={q} what="The reports" skeleton={<SkelRows n={4} h={96} />} empty={(d) => !d.length && <Empty icon={() => <CircleCheckBig />} title="No reports" body="When somebody reports a mistake, it shows up here." />}>{() => <div class="col gap8">
      <section class="col gap5"><h2>Open <span class="num faint">{wait().length}</span></h2><For each={wait()} fallback={<p class="muted">Every report is closed.</p>}>{(r) => <article class="set rep-r"><Said r={r} />
        <Show when={r.member}><Field id={`ra-${r.id}`} label="Your answer" hint="You can leave this empty."><textarea id={`ra-${r.id}`} class="input" rows={2} maxLength={1000} value={say[r.id] ?? ''} onInput={(e) => setSay(r.id, e.currentTarget.value)} /></Field></Show>
        <div class="row wrap"><Show when={desk(r.about)}>{(h) => <Btn sm href={h()}><ListChecks />Open the item</Btn>}</Show><Show when={r.mail}><a class="btn sm" href={`mailto:${r.mail}`}><span class="lbl"><Mail />Answer by email</span></a></Show><Btn sm kind="primary" busy={busy() === r.id} onClick={() => void close(r)}><Check />{r.member && say[r.id]?.trim() ? 'Answer and close' : 'Close'}</Btn></div></article>}</For></section>
      <Show when={done().length}><section class="col gap5"><h2>Closed <span class="num faint">{done().length}</span></h2><For each={done()}>{(r) => <article class="set rep-r"><Said r={r} /><p class="note good"><Check /><span>{r.answer || 'Closed without an answer.'}{r.closer ? ` (${r.closer})` : ''}</span></p></article>}</For></section></Show></div>}</Load>
  </div></main>
}
