import { A } from '@solidjs/router'
import { createEffect, on, onCleanup, onMount, Show } from 'solid-js'
import { atlas } from '../engine/atlas'
import { bodyReady, PEEL_MAX } from '../lib/body'
import { api } from '../lib/api'
import { closed } from '../lib/live'
import { run } from '../lib/motion'
import { isDark, isReduced, setSettings } from '../lib/settings'
import { go, setTitle } from '../lib/ui'
import { av, change, engine, progress, quiet, setView, useStage } from '../lib/view'
import { Btn, IconBtn } from '../ui/kit'
import { Logo } from '../ui/shell'
import { Strata } from '../ui/strata'
import { Moon, Sun } from 'lucide-solid'

/** Seconds from the skin to the skeleton. */
const INTRO = 12

export default function Welcome() {
  setTitle(''); useStage('full')
  onMount(() => {
    // the body opens itself once, slowly, until somebody takes hold of it
    let halt: (() => void) | undefined, held = false; const stop = () => { held = true; halt?.() }
    createEffect(on(bodyReady, (r) => { if (!r) return; setView({ peel: 0, systems: { genital: false } }); const a = atlas(), s = innerWidth < 900; a.onPick = a.onHover = a.onFrame = undefined; a.setInsets(s ? { l: 0, r: 40, t: 50, b: innerHeight * 0.46 } : { l: innerWidth * 0.42, r: 90, t: 20, b: 20 }); a.frame([], { pad: 1.12 }); if (held) return; if (isReduced()) { change((v) => { v.peel = 2 }, 'intro'); return } a.setSpin(0.16); let s0 = 0; halt = run((dt) => { s0 += dt; const k = Math.min(1, s0 / INTRO); quiet((v) => { v.peel = PEEL_MAX * k * k * (3 - 2 * k) }); return k < 1 }) }))
    for (const e of ['pointerdown', 'keydown']) addEventListener(e, stop, { once: true, capture: true })
    onCleanup(() => { stop(); for (const e of ['pointerdown', 'keydown']) removeEventListener(e, stop, true) })
  })
  const guest = () => { api.account.guest(); go('/atlas') }
  return <main class="page over wel">
    <header class="wel-h pass"><A href="/welcome" class="wel-l" aria-label="Strata"><Logo /><b>Strata</b></A><nav class="row"><Btn kind="plain" href="/pricing">Pricing</Btn><IconBtn label={isDark() ? 'Use light look' : 'Use dark look'} onClick={() => setSettings('theme', isDark() ? 'light' : 'dark')}>{isDark() ? <Sun /> : <Moon />}</IconBtn><Btn href="/signin">Sign in</Btn></nav></header>
    <section class="wel-c"><h1>Peel the body, then find it on a scan</h1><p>Every structure in 3D, the same structure on real CT and MRI, and a tutor that can point at both.</p><Show when={!closed()} fallback={<><p>Strata is open to invited people only for now.</p><div class="row wrap"><Btn kind="primary" href="/signin?new=1">I have an invitation</Btn></div></>}><div class="row wrap"><Btn kind="primary" href="/signin?new=1">Create a free account</Btn><Btn onClick={guest}>Look around first</Btn></div></Show></section>
    <Show when={engine() === 'loading' || engine() === 'idle'}><div class="load-body glass" role="status"><span>Loading the body</span><span class="meter" style={{ '--p': progress().done / progress().total }}><i /></span></div></Show>
    <Show when={engine() === 'failed'}><div class="load-body panel" role="status"><span>The 3D body cannot be drawn on this device. Scans, plates and lessons still work.</span></div></Show>
    <div class="depth"><Strata /></div>
    <footer class="wel-f small muted pass"><A class="link" href="/credits">Sources and licences</A><Show when={!__PREVIEW__}><A class="link" href="/terms">Terms</A><A class="link" href="/privacy">Privacy</A></Show><span>For learning, not for diagnosis.</span></footer>
    <p class="vh" aria-live="polite">{av.peel > 6 ? 'Skeleton shown' : ''}</p>
  </main>
}
