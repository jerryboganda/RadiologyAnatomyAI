import { A, useSearchParams } from '@solidjs/router'
import { ChevronLeft, CreditCard, Landmark, Lock, ShieldCheck } from 'lucide-solid'
import { createMemo, createSignal, For, onMount, Show } from 'solid-js'
import { createStore } from 'solid-js/store'
import { api, ApiError } from '../lib/api'
import { brand, type CardForm, checkCard, type Cycle, digits, expiry, group, longDate, money, nextDate, perMonth, PRICE, saving, TEST_CARDS } from '../lib/billing'
import { db, newId } from '../lib/db'
import { iso } from '../lib/plan'
import { SCANS, thumb } from '../lib/scans'
import { open, setContext, setTitle } from '../lib/ui'
import { Btn, Dialog, Empty, Field, Glide } from '../ui/kit'
import { Roll } from '../ui/public'

/** Until a payment company is chosen, the real app takes no card details at all. */
function Soon() {
  setTitle('Pro'); setContext({ kind: 'page', title: 'Pro' })
  return <main class="page"><div class="wrap narrow"><h1 class="vh">Pro</h1><Empty icon={() => <CreditCard />} title="Pro is not on sale yet" body="Nothing to pay for now. The whole body, every plate and case, quizzes, cards and your plan are free and stay that way."><Btn kind="primary" href="/atlas">Open the atlas</Btn><Btn href="/scans">See the free scans</Btn></Empty></div></main>
}
export default __PREVIEW__ ? Checkout : Soon
function Checkout() {
  setTitle('Checkout'); setContext({ kind: 'page', title: 'Checkout' })
  const [q, setQ] = useSearchParams<{ plan?: string; done?: string }>(), cyc = (): Cycle => (q.plan === 'month' ? 'month' : 'year')
  const [f, set] = createStore<CardForm>({ name: db.me.name, num: '', exp: '', cvc: '' }), [err, setErr] = createSignal<Partial<Record<keyof CardForm, string>>>({}), [fail, setFail] = createSignal(''), [busy, setBusy] = createSignal(false), [bank, setBank] = createSignal(false)
  const has = createMemo(() => db.plan.tier === 'Pro' && !db.plan.cancelled)
  let top!: HTMLHeadingElement
  const put = (k: keyof CardForm, v: string) => { set(k, v); setErr((e) => ({ ...e, [k]: undefined })); setFail('') }
  const total = () => PRICE[cyc()], when = () => nextDate(cyc())
  /** Moves the caret with the digits when spaces are added while typing in the middle. */
  const typed = (e: InputEvent & { currentTarget: HTMLInputElement }, k: 'num' | 'exp', fmt: (s: string) => string) => { const el = e.currentTarget, raw = digits(el.value), v = fmt(el.value); let n = digits(el.value.slice(0, el.selectionStart ?? el.value.length)).length + Math.max(0, digits(v).length - raw.length), i = 0; while (i < v.length && n > 0) { if (/\d/.test(v[i]!)) n--; i++ } if (!/\d/.test(v.slice(i))) i = v.length; el.value = v; el.setSelectionRange(i, i); put(k, v) }
  const charge = async () => {
    setBusy(true); setFail('')
    try {
      const last = digits(f.num).slice(-4), c = cyc(), at = Date.now()
      await api.commit('pay', (d) => { if (d.plan.tier === 'Pro' && !d.plan.cancelled) return; d.plan.tier = 'Pro'; d.plan.cycle = c; d.plan.cancelled = false; d.plan.renews = iso(nextDate(c)); d.plan.card = `${brand(f.num)} ending ${last}`; d.plan.invoices.unshift({ id: newId('inv'), at, amount: money(PRICE[c]), status: 'Paid' }) })
      setBank(false); set({ num: '', exp: '', cvc: '' }); setQ({ done: '1' }, { replace: true }); scrollTo(0, 0); queueMicrotask(() => top?.focus())
    } catch (e) { setBank(false); setFail(`${(e as Error).message.replace('Your changes are still here.', 'You have not been charged, and the form is as you left it.').replace('Nothing was lost;', 'You have not been charged;')}`) } finally { setBusy(false) }
  }
  const pay = async (ev: Event) => {
    ev.preventDefault(); if (busy()) return
    const e = checkCard(f); setErr(e); const k = (['num', 'exp', 'cvc', 'name'] as const).find((x) => e[x]); if (k) { document.getElementById(`co-${k}`)?.focus(); return }
    const t = TEST_CARDS.find((x) => x.num === digits(f.num))!.then
    if (t === 'ok') return charge()
    setBusy(true); setFail('')
    try { await api.ping('pay'); if (t === 'declined') throw new ApiError('The bank declined this card. You have not been charged. Try another card.', 'declined'); setBank(true) } catch (x) { setFail((x as Error).message); if ((x as ApiError).code === 'declined') document.getElementById('co-num')?.focus() } finally { setBusy(false) }
  }
  const fill = (n: string) => { const y = (new Date().getFullYear() + 3) % 100; set({ num: group(n), exp: `09 / ${y}`, cvc: '123', name: f.name || db.me.name }); setErr({}); setFail('') }
  onMount(() => { if (q.done && !has()) setQ({ done: undefined }, { replace: true }) })
  return <main class="page"><div class="wrap mid"><Show when={!has()} fallback={<section class="paid">
    <div class="col gap4"><h1 ref={top} tabIndex={-1}>{q.done ? 'Pro is on' : 'You already have Pro'}</h1><p class="lead muted">{q.done ? `The receipt for ${db.plan.invoices[0]?.amount} is under Plan and billing. ` : ''}It renews on {longDate(db.plan.renews!)}, and you can stop it at any time.</p><div class="row wrap"><Btn kind="primary" href="/scans">Open the scans</Btn><Btn href="/account/plan">Plan and billing</Btn></div></div>
    <ul class="price-s"><For each={SCANS.filter((s) => s.pro)}>{(s) => <li><button type="button" onClick={(e) => open(`/scans/${s.id}`, e.currentTarget.querySelector('img'))}><img src={thumb(s.id)} alt="" /><span>{s.title}</span></button></li>}</For></ul></section>}>
    <header class="head"><div class="row grow"><A href={`/pricing?plan=${cyc()}`} class="icon-btn" aria-label="Back to pricing" style={{ 'margin-left': '-8px' }}><ChevronLeft /></A><h1>Get Pro</h1></div></header>
    <div class="co"><form class="col gap5" onSubmit={pay} noValidate>
      <div class="note"><ShieldCheck /><div class="col gap3"><span>This is a simulated payment. Nothing is charged, sent or stored. Pick a test card to see what happens.</span><div class="chips" style={{ 'margin-top': 0 }}><For each={TEST_CARDS}>{(t) => <button type="button" class="chip" aria-pressed={digits(f.num) === t.num} onClick={() => fill(t.num)}>{t.label}</button>}</For></div></div></div>
      <Field id="co-num" label="Card number" error={err().num}><div class="row" style={{ position: 'relative' }}><input id="co-num" class="input num" inputmode="numeric" autocomplete="off" placeholder="4242 4242 4242 4242" value={f.num} aria-invalid={!!err().num} aria-describedby={err().num ? 'co-num-e' : undefined} style={{ 'padding-right': '120px' }} onInput={(e) => typed(e, 'num', group)} /><span class="in-end small muted co-b">{brand(f.num) || <CreditCard />}</span></div></Field>
      <div class="co-2"><Field id="co-exp" label="Expires" error={err().exp}><input id="co-exp" class="input num" inputmode="numeric" autocomplete="off" placeholder="MM / YY" value={f.exp} aria-invalid={!!err().exp} aria-describedby={err().exp ? 'co-exp-e' : undefined} onInput={(e) => typed(e, 'exp', expiry)} /></Field>
        <Field id="co-cvc" label="Security code" error={err().cvc}><input id="co-cvc" class="input num" inputmode="numeric" autocomplete="off" placeholder="123" maxlength="4" value={f.cvc} aria-invalid={!!err().cvc} aria-describedby={err().cvc ? 'co-cvc-e' : undefined} onInput={(e) => { const v = digits(e.currentTarget.value); e.currentTarget.value = v; put('cvc', v) }} /></Field></div>
      <Field id="co-name" label="Name on card" error={err().name}><input id="co-name" class="input" autocomplete="off" value={f.name} aria-invalid={!!err().name} aria-describedby={err().name ? 'co-name-e' : undefined} onInput={(e) => put('name', e.currentTarget.value)} /></Field>
      <Show when={fail()}><p class="note bad" role="alert">{fail()}</p></Show>
      <Btn kind="primary" type="submit" wide busy={busy()} class="co-p"><Lock />Pay {money(total())}</Btn></form>
      <aside class="panel co-s" aria-label="Your order"><h2>Strata Pro</h2><Glide soft block label="Pay by" value={cyc()} onChange={(v) => setQ({ plan: v }, { replace: true })} items={[{ value: 'month', label: 'Monthly' }, { value: 'year', label: 'Yearly' }]} />
        <p class="price-n"><Roll text={`$${total()}`} /><span class="muted">{cyc() === 'year' ? <>today, which is<br />${perMonth('year')} a month</> : <>today, then<br />every month</>}</span></p>
        <hr class="rule" /><ul class="col gap3 small"><li>All {SCANS.length} studies and every lesson</li><li>Everything saved for offline</li></ul><hr class="rule" />
        <p class="small muted">Renews on {longDate(when())}. {cyc() === 'month' ? `Paying yearly costs ${saving}% less.` : 'We remind you a week before.'} Cancel in two clicks under Plan and billing.</p></aside></div>
    <Dialog open={bank()} onClose={() => { setBank(false); setFail('The bank check was cancelled. You have not been charged.') }} title="Your bank wants to check it is you" footer={<><Btn onClick={() => { setBank(false); setFail('You turned the payment down at your bank. You have not been charged.') }}>Turn down</Btn><Btn kind="primary" busy={busy()} onClick={charge}>Approve {money(total())}</Btn></>}>
      <div class="row gap4 top"><Landmark class="co-l" /><p>In the finished product this step opens your bank's own page. Here you can approve or turn down the payment to see both outcomes.</p></div></Dialog>
  </Show></div></main>
}
