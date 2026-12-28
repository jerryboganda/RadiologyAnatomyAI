import { A, useSearchParams } from '@solidjs/router'
import { Eye, EyeOff, Info } from 'lucide-solid'
import { createSignal, onCleanup, Show } from 'solid-js'
import { api } from '../lib/api'
import type { ApiError } from '../lib/fault'
import { db } from '../lib/db'
import { closed } from '../lib/live'
import { go, HOME, setTitle } from '../lib/ui'
import { Btn, Field, IconBtn } from '../ui/kit'
import { report } from '../ui/report'
import { Logo } from '../ui/shell'

export default function SignIn() {
  const [q, setQ] = useSearchParams<{ new?: string; next?: string; welcome?: string; code?: string }>()
  /** The secret of a link stands behind the #, which browsers never send, so no log holds it. */
  const secret = () => new URLSearchParams(location.hash.slice(1)).get('reset') ?? '', isNew = () => !!q.new; let token = secret()
  const [mode, setMode] = createSignal<'form' | 'reset' | 'sent' | 'fresh'>(token ? 'fresh' : 'form')
  const [name, setName] = createSignal(''), [mail, setMail] = createSignal(''), [pass, setPass] = createSignal(''), [seen, setSeen] = createSignal(false), [busy, setBusy] = createSignal(false), [err, setErr] = createSignal<Record<string, string>>({}), [fail, setFail] = createSignal('')
  /** Only a server that is open to invited people asks for a code. A link with ?code= fills it in. */
  const [code, setCode] = createSignal(q.code ?? ''), [asks, setAsks] = createSignal(!!q.code || closed())
  setTitle('Sign in')
  // a link opened over this same page changes only what is behind the #
  const over = () => { if (!secret()) return; token = secret(); setErr({}); setFail(''); setMode('fresh') }; addEventListener('hashchange', over); onCleanup(() => removeEventListener('hashchange', over))
  const clear = (k: string) => { setErr((e) => ({ ...e, [k]: '' })); setFail('') }
  const check = () => { const e: Record<string, string> = {}; if (mode() === 'form' && isNew() && name().trim().length < 2) e.name = 'Enter your name.'; if (mode() !== 'fresh' && !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(mail().trim())) e.mail = mail() ? 'This address is missing something, such as the part after @.' : 'Enter your email address.'; if (mode() !== 'reset') { if (!pass()) e.pass = 'Enter a password.'; else if ((isNew() || mode() === 'fresh') && pass().length < 10) e.pass = `Use at least 10 characters. You have ${pass().length}.` } setErr(e); const k = Object.keys(e)[0]; if (k) document.getElementById(`si-${k}`)?.focus(); return !k }
  const submit = async (ev: Event) => {
    ev.preventDefault(); if (busy() || !check()) return
    setBusy(true); setFail('')
    try {
      if (mode() === 'reset') { await api.account.forgot(mail().trim()); setMode('sent'); return }
      if (mode() === 'fresh') await api.account.reset(token, pass()); else if (isNew()) await api.account.signUp({ name: name().trim(), mail: mail().trim(), pass: pass(), code: code().trim() || undefined }); else await api.account.signIn({ mail: mail().trim(), pass: pass() })
      setPass(''); const next = q.next?.startsWith('/') && !q.next.startsWith('//') ? q.next : ''; go(isNew() && mode() === 'form' ? `/start${next ? `?next=${encodeURIComponent(next)}` : ''}` : next || HOME[db.role], { replace: true })
    } catch (e) { const f = (e as ApiError).field; if (f === 'code') setAsks(true); if (f && document.getElementById(`si-${f}`)) { setErr({ [f]: (e as Error).message }); document.getElementById(`si-${f}`)!.focus() } else setFail((e as Error).message) } finally { setBusy(false) }
  }
  return <main class="auth">
    <A href="/welcome" class="wel-l" aria-label="Strata, home"><Logo /><b>Strata</b></A>
    <Show when={mode() !== 'sent'} fallback={<div class="auth-c col gap4"><h1>Check your inbox</h1><p class="muted">If {mail()} has an account, a link to set a new password is on its way. It works for one hour.<Show when={__PREVIEW__}> In this prototype no email is sent.</Show></p><Btn onClick={() => { setMode('form'); setQ({ new: undefined }) }}>Back to sign in</Btn></div>}>
      <form class="auth-c col gap4" onSubmit={submit} noValidate>
        <h1>{mode() === 'fresh' ? (q.welcome ? 'Welcome to Strata' : 'Choose a new password') : mode() === 'reset' ? 'Set a new password' : isNew() ? 'Create your account' : 'Welcome back'}</h1>
        <Show when={mode() === 'reset'}><p class="muted">Enter the address you signed up with.</p></Show><Show when={mode() === 'reset' && !__PREVIEW__}><p class="note"><Info /><span>Strata cannot send email yet. <button type="button" class="link" onClick={() => report('help', 'New password')}>Write to us</button> and we send you a link.</span></p></Show><Show when={mode() === 'fresh' && q.welcome}><p class="muted">You were invited. Choose a password and your account is ready.</p></Show>
        <Show when={isNew() && mode() === 'form'}><Field id="si-name" label="Name" error={err().name}><input id="si-name" class="input" autocomplete="name" value={name()} aria-invalid={!!err().name} onInput={(e) => { setName(e.currentTarget.value); clear('name') }} /></Field></Show>
        <Show when={mode() !== 'fresh'}><Field id="si-mail" label="Email" error={err().mail}><input id="si-mail" class="input" type="email" inputmode="email" autocomplete="email" value={mail()} aria-invalid={!!err().mail} onInput={(e) => { setMail(e.currentTarget.value); clear('mail') }} /></Field></Show>
        <Show when={mode() !== 'reset'}><Field id="si-pass" label="Password" error={err().pass} hint={isNew() || mode() === 'fresh' ? 'At least 10 characters. A short sentence works well.' : undefined}><div class="row" style={{ position: 'relative' }}><input id="si-pass" class="input" type={seen() ? 'text' : 'password'} autocomplete={isNew() || mode() === 'fresh' ? 'new-password' : 'current-password'} value={pass()} aria-invalid={!!err().pass} style={{ 'padding-right': '46px' }} onInput={(e) => { setPass(e.currentTarget.value); clear('pass') }} /><span class="in-end"><IconBtn sm label={seen() ? 'Hide password' : 'Show password'} onClick={() => setSeen(!seen())}>{seen() ? <EyeOff /> : <Eye />}</IconBtn></span></div></Field></Show>
        <Show when={isNew() && mode() === 'form' && asks()}><Field id="si-code" label="Invitation code" error={err().code}><input id="si-code" class="input" autocomplete="off" value={code()} aria-invalid={!!err().code} onInput={(e) => { setCode(e.currentTarget.value); clear('code') }} /></Field></Show>
        <Show when={fail()}><p class="note bad" role="alert">{fail()}</p></Show>
        <Btn kind="primary" wide type="submit" busy={busy()}>{mode() === 'fresh' ? 'Save and sign in' : mode() === 'reset' ? 'Send the link' : isNew() ? 'Create account' : 'Sign in'}</Btn>
        <div class="row between wrap small"><button type="button" class="link" onClick={() => { setQ({ new: isNew() ? undefined : '1' }); setMode('form'); setErr({}); setFail('') }}>{isNew() ? 'I already have an account' : 'Create an account'}</button><Show when={!isNew()}><button type="button" class="link" onClick={() => { setMode(mode() === 'reset' ? 'form' : 'reset'); setErr({}); setFail('') }}>{mode() === 'reset' ? 'Back to sign in' : 'I forgot my password'}</button></Show></div>
        <Show when={!__PREVIEW__ && isNew() && mode() === 'form'}><p class="small muted">With an account you agree to the <A class="link" href="/terms">terms</A> and the <A class="link" href="/privacy">privacy notice</A>.</p></Show>
        <Show when={__PREVIEW__}><p class="note small">Prototype: any email and password will do, and neither leaves this browser. Type a password that starts with "wrong" to see a refused sign-in.</p></Show>
      </form></Show>
  </main>
}
