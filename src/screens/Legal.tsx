import { A, useLocation } from '@solidjs/router'
import { Info } from 'lucide-solid'
import { createEffect, For, type JSX } from 'solid-js'
import { setContext, setTitle } from '../lib/ui'
import { PublicHead } from '../ui/public'
import { report } from '../ui/report'

const Write = (p: { t: string }) => <button type="button" class="link" onClick={() => report('help', 'Terms and privacy')}>{p.t}</button>
type Part = [string, () => JSX.Element]
const TERMS: Part[] = [
  ['For learning only', () => <p>Strata teaches anatomy and radiology. It is not a medical device. Never use it to diagnose or treat a person, and never let it replace a doctor's report, your department's rules or your teacher.</p>],
  ['Who wrote it', () => <><p>AI wrote most of the texts, cases, answers and landmarks. A second AI has reviewed the cases. No radiologist has checked them, unless the item itself names one. Every item says who checked it.</p><p>There will be mistakes. When you see one, use "Report a mistake" under the item.</p></>],
  ['No promise about exams', () => <p>Strata has no link with any university, hospital or exam board. It is not accredited, and its results are not a certificate. We do not promise that you will pass an exam.</p>],
  ['Your account', () => <p>One account is for one person. Keep your password to yourself. While Strata is open to invited people only, please do not pass your invitation code on.</p>],
  ['What you write', () => <p>Your notes and answers belong to you. Never write anything here that can point to a real patient, such as a name, a date of birth or a hospital number.</p>],
  ['Using the pictures', () => <p>The scans, films and photographs belong to the people who shared them. Each has its own licence, and most ask you to name the author. You find them under <A class="link" href="/credits">Sources and licences</A>. Please do not copy Strata with scripts.</p>],
  ['Cost', () => <p>Strata is free now, and it takes no payments. If paid plans come, you will see the price before you decide.</p>],
  ['Ending it', () => <p>You can delete your account at any time under Account, Profile. We may close an account that harms other people or the service.</p>],
  ['Still open', () => <p>A lawyer has to add the name and address of the owner, the law that applies, the limits of our liability and the lowest age for an account.</p>],
]
const PRIVACY: Part[] = [
  ['Who is responsible', () => <p>The name and address of the owner will stand here before Strata opens to everybody. Until then, <Write t="write to us" /> and we answer you.</p>],
  ['What we keep', () => <ul><li>Your name, email address, level and goal.</li><li>Your password in a form that nobody can read, not even us.</li><li>Your plan, cards, notes, results and answers, with your practice exams.</li><li>The classes you join, and what you write to us.</li><li>The last time you were here.</li></ul>],
  ['Why', () => <p>To run your account, choose what you practise next and keep the service safe. There are no adverts and no trackers. We do not sell your data.</p>],
  ['Who can see it', () => <ul><li>You see all of it.</li><li>The teacher of a class you join sees your name, address, progress by region, last active day and the results of set work.</li><li>Administrators see your name, address, plan, role and last visit, and what you write to us.</li><li>Reviewers see the mistakes you report, with your name.</li><li>Cloudflare carries the traffic between you and Strata, and a hosting company runs our server.</li></ul>],
  ['On your device', () => <p>One cookie keeps you signed in for 30 days after your last visit. Your browser also stores your settings and work that is still on its way to the server. If you look around without an account, your work stays in your browser, except the cases you open. The server marks those under a random number.</p>],
  ['How long', () => <ul><li>Your account stays until you delete it. Then it goes at once, and it leaves our backups within 14 days.</li><li>Cases opened without an account go after 14 days.</li><li>Practice exams that you never finish go after 60 days, unless they have a clock. Those are marked when the time is over.</li><li>Notifications go after 120 days.</li><li>What you report stays for one year after we close it. If you delete your account, your name is taken off.</li><li>The server's technical logs hold internet addresses for up to 11 weeks.</li></ul>],
  ['Your choices', () => <p>Under Account, Profile you can correct your details, download your data and delete your account. For anything else, <Write t="write to us" />. You may also complain to the data protection authority in your country.</p>],
  ['Still open', () => <p>A lawyer has to add the legal grounds, the countries where data is kept and the rules for people under age.</p>],
]
/** Drafts in plain words. They say what Strata does today; a lawyer still has to check them. */
export default function Legal() {
  const l = useLocation(), terms = () => l.pathname === '/terms', title = () => (terms() ? 'Terms of use' : 'Privacy')
  createEffect(() => { setTitle(title()); setContext({ kind: 'page', title: title() }) })
  return <main class="page"><div class="wrap narrow cred legal"><PublicHead />
    <header class="head"><h1>{title()}</h1><p>{terms() ? 'What you can expect from Strata, and what we expect from you.' : 'What Strata knows about you, and what you can do about it.'}</p></header>
    <p class="note warn"><Info /><span>This is a draft of 29 December 2026. It needs a lawyer.</span></p>
    <For each={terms() ? TERMS : PRIVACY}>{([t, C]) => <section class="col gap3"><h2 class="shelf">{t}</h2><C /></section>}</For>
    <p class="small muted"><A class="link" href={terms() ? '/privacy' : '/terms'}>{terms() ? 'Privacy' : 'Terms of use'}</A></p>
  </div></main>
}
