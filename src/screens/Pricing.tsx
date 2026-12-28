import { useSearchParams } from '@solidjs/router'
import { Check, Minus } from 'lucide-solid'
import { createSignal, For, Match, Show, Switch } from 'solid-js'
import { api } from '../lib/api'
import { COMPARE, type Cycle, longDate, perMonth, PRICE, saving } from '../lib/billing'
import { db } from '../lib/db'
import { SCANS, thumb } from '../lib/scans'
import { open, setContext, setTitle } from '../lib/ui'
import { Btn, Dialog, Field, Glide } from '../ui/kit'
import { PublicHead, Roll } from '../ui/public'

const Cell = (p: { v: string | boolean }) => <Show when={typeof p.v === 'boolean'} fallback={<>{p.v}</>}><Show when={p.v} fallback={<><Minus class="no" /><span class="vh">Not included</span></>}><Check class="yes" /><span class="vh">Included</span></Show></Show>
export default function Pricing() {
  setTitle('Pricing'); setContext({ kind: 'page', title: 'Pricing' })
  const [q, setQ] = useSearchParams<{ plan?: string }>(), cyc = (): Cycle => (q.plan === 'month' ? 'month' : 'year')
  const pro = () => db.signedIn && db.plan.tier === 'Pro', locked = SCANS.filter((s) => s.pro)
  const [ask, setAsk] = createSignal(false), [mail, setMail] = createSignal(''), [size, setSize] = createSignal(''), [err, setErr] = createSignal<{ mail?: string; size?: string; all?: string }>({}), [busy, setBusy] = createSignal(false), [sent, setSent] = createSignal(false)
  const send = async (e?: Event) => {
    e?.preventDefault(); if (busy()) return
    const x: { mail?: string; size?: string } = {}; if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(mail().trim())) x.mail = 'Enter a work address we can answer.'; if (!(+size() >= 5 && +size() <= 5000)) x.size = 'A number from 5 to 5,000.'
    setErr(x); if (x.mail || x.size) { document.getElementById(x.mail ? 'cp-m' : 'cp-s')?.focus(); return }
    setBusy(true); try { await api.ping('campus'); setSent(true) } catch (k) { setErr({ all: (k as Error).message }) } finally { setBusy(false) }
  }
  return <main class="page"><div class="wrap mid price"><PublicHead />
    <section class="price-h">
      <div class="col gap5"><h1>The whole body is free. Pro opens the harder scans.</h1>
        <Show when={!pro()} fallback={<div class="col gap4"><p class="lead muted">{db.plan.renews ? `You are on Pro, paid by the ${db.plan.cycle}. ${db.plan.cancelled ? 'It ends' : 'It renews'} on ${longDate(db.plan.renews)}.` : 'You are on Pro. Nothing is charged for it.'}</p><div class="row"><Btn kind="primary" href="/account/plan">Manage your plan</Btn></div></div>}>
          <div class="col gap3"><Glide label="Pay by" value={cyc()} onChange={(v) => setQ({ plan: v }, { replace: true })} items={[{ value: 'month', label: 'Monthly' }, { value: 'year', label: `Yearly, ${saving}% less` }]} /><p class="price-n"><Roll text={`$${perMonth(cyc())}`} /><span class="muted">a month<br />{cyc() === 'year' ? `$${PRICE.year} once a year` : 'cancel any month'}</span></p></div>
          <div class="row wrap"><Btn kind="primary" href={db.signedIn ? `/checkout?plan=${cyc()}` : `/signin?new=1&next=${encodeURIComponent(`/checkout?plan=${cyc()}`)}`}>Get Pro</Btn><Show when={!db.signedIn}><Btn href="/signin?new=1">Start free</Btn></Show></div></Show>
        <p class="small muted">Stop whenever you like. Pro items lock again, and everything you made stays yours.</p></div>
      <ul class="price-s" aria-label="Studies that come with Pro"><For each={locked}>{(s) => <li><button type="button" onClick={(e) => open(db.signedIn ? `/scans/${s.id}` : '/signin?new=1', e.currentTarget.querySelector('img'))}><img src={thumb(s.id)} alt="" loading="lazy" /><span>{s.title}</span></button></li>}</For></ul>
    </section>
    <section><h2 class="shelf">What each plan includes</h2><div class="panel tbl-wrap"><table class="tbl price-t"><thead><tr><th scope="col"><span class="vh">Feature</span></th><th scope="col">Free</th><th scope="col">Pro</th></tr></thead><tbody><For each={COMPARE}>{(c) => <tr><th scope="row">{c.what}</th><td><Cell v={c.free} /></td><td class="pro"><Cell v={c.pro} /></td></tr>}</For></tbody></table></div></section>
    <Show when={__PREVIEW__}><section class="price-c"><div class="col gap1 grow"><h2>Teaching a course?</h2><p class="muted">Classes, assignments and results, with Pro for every student. Priced by the size of the class.</p></div><Btn onClick={() => { setSent(false); setErr({}); setAsk(true) }}>Ask about campus</Btn></section></Show>
    <Show when={__PREVIEW__}><p class="tiny faint">Prices are placeholders until you set them.</p></Show><Show when={!__PREVIEW__}><p class="small muted">Pro is not on sale yet. These prices may still change.</p></Show>
    <Dialog open={ask()} onClose={() => setAsk(false)} title="Strata for a course" footer={<Switch><Match when={sent()}><Btn kind="primary" onClick={() => setAsk(false)}>Done</Btn></Match><Match when={true}><Btn onClick={() => setAsk(false)}>Cancel</Btn><Btn kind="primary" busy={busy()} onClick={send}>Send</Btn></Match></Switch>}>
      <Show when={!sent()} fallback={<p role="status">Your request for {size()} students is noted. This prototype does not send it to anyone.</p>}>
        <form class="col gap4" onSubmit={send} noValidate><Field id="cp-m" label="Work email" error={err().mail}><input id="cp-m" class="input" type="email" autocomplete="email" value={mail()} aria-invalid={!!err().mail} onInput={(e) => { setMail(e.currentTarget.value); setErr((x) => ({ ...x, mail: undefined })) }} /></Field>
          <Field id="cp-s" label="Students in the course" error={err().size}><input id="cp-s" class="input" inputmode="numeric" value={size()} aria-invalid={!!err().size} onInput={(e) => { setSize(e.currentTarget.value.replace(/\D/g, '')); setErr((x) => ({ ...x, size: undefined })) }} /></Field>
          <Show when={err().all}><p class="note bad" role="alert">{err().all}</p></Show><button type="submit" hidden /></form></Show>
    </Dialog>
  </div></main>
}
