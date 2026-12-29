import { Flag } from 'lucide-solid'
import { createSignal, Show } from 'solid-js'
import { api, type ApiError, guest } from '../lib/api'
import { db } from '../lib/db'
import { Btn, Dialog, Field, toast } from './kit'

type About = { id: string; title: string }
const [about, setAbout] = createSignal<About>(), [open, setOpen] = createSignal(false)
/** `id` is the item, such as `case-cxr-001`, or `help` for a question. */
export const report = (id: string, title: string) => { setAbout({ id, title }); setOpen(true) }
/** What this screen is called, for a mistake that belongs to the whole screen. */
export const here = () => document.title.split(' | ')[0]!
export const ReportLink = (p: { id: string; title?: string }) => <Show when={!__PREVIEW__}><button type="button" class="link small rep" onClick={() => report(p.id, p.title ?? here())}><Flag />Report a mistake</button></Show>

/** One dialog for every screen. What was typed stays until it has been sent. */
export function ReportDialog() {
  const [text, setText] = createSignal(''), [mail, setMail] = createSignal(''), [busy, setBusy] = createSignal(false), [err, setErr] = createSignal<{ text?: string; mail?: string }>({})
  const help = () => about()?.id === 'help', out = () => guest() || !db.signedIn
  const send = async (e?: Event) => {
    e?.preventDefault(); if (busy()) return
    const x: { text?: string; mail?: string } = {}; if (text().trim().length < 5) x.text = help() ? 'Write your question first.' : 'Say what is wrong, in a sentence or two.'; if (out() && (help() || mail().trim()) && !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(mail().trim())) x.mail = mail() ? 'This address is missing something, such as the part after @.' : 'Enter an address we can answer to.'
    setErr(x); if (x.text || x.mail) { document.getElementById(x.text ? 'rp-t' : 'rp-m')?.focus(); return }
    setBusy(true); try { await api.reports.send({ about: about()!.id, title: about()!.title, href: location.pathname, text: text().trim(), ...(out() && mail().trim() ? { mail: mail().trim() } : {}) }); setOpen(false); setText(''); toast(help() ? 'Your message is with us.' : 'Thank you. Somebody will look at it.') } catch (k) { const f = (k as ApiError).field; setErr({ [f === 'mail' ? 'mail' : 'text']: (k as Error).message }) } finally { setBusy(false) }
  }
  return <Dialog open={open()} onClose={() => setOpen(false)} title={help() ? 'Write to us' : 'Report a mistake'} footer={<><Btn onClick={() => setOpen(false)}>Cancel</Btn><Btn kind="primary" busy={busy()} onClick={send}>Send</Btn></>}><form class="col gap4" onSubmit={send} noValidate>
    <Show when={!help()}><p class="muted">{about()?.title}</p></Show>
    <Field id="rp-t" label={help() ? 'Your question or problem' : 'What is wrong?'} error={err().text} hint={`${help() ? '' : 'Say what you see and what it should be. '}Never write about a real patient.`}><textarea id="rp-t" class="input" rows={5} maxLength={2000} value={text()} aria-invalid={!!err().text} onInput={(e) => { setText(e.currentTarget.value); setErr({}) }} /></Field>
    <Show when={out()} fallback={<p class="small muted">The answer comes as a notification in Strata.</p>}><Field id="rp-m" label={help() ? 'Your email address' : 'Your email address, if you want an answer'} error={err().mail}><input id="rp-m" class="input" type="email" inputmode="email" autocomplete="email" value={mail()} aria-invalid={!!err().mail} onInput={(e) => { setMail(e.currentTarget.value); setErr({}) }} /></Field></Show>
    <button type="submit" hidden /></form></Dialog>
}
