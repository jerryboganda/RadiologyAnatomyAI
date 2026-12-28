import { A } from '@solidjs/router'
import { Index, Show } from 'solid-js'
import { db } from '../lib/db'
import { Btn } from './kit'
import { Logo } from './shell'

/** Pages a visitor can read before signing in carry their own way home. */
export const PublicHead = () => <Show when={!db.signedIn}><div class="pub-h"><A href="/welcome" class="wel-l" aria-label="Strata, home"><Logo /><b>Strata</b></A><nav class="row"><Btn href="/signin">Sign in</Btn></nav></div></Show>

/** A number whose digits roll to their new value. */
export const Roll = (p: { text: string }) => <span class="roll"><span class="vh">{p.text}</span><span class="roll-i" aria-hidden="true"><Index each={[...p.text]}>{(c) => <Show when={/\d/.test(c())} fallback={<span>{c()}</span>}><span class="roll-d"><span class="roll-w">{c()}</span><span class="roll-c" style={{ '--d': c() }}>{'0\n1\n2\n3\n4\n5\n6\n7\n8\n9'}</span></span></Show>}</Index></span></span>
