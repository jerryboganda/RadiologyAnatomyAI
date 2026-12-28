/** Review-only controls. Loaded only when __PREVIEW__ is true; `npm run build` leaves this file out. */
import { FlaskConical, RotateCcw } from 'lucide-solid'
import { createSignal, For, Show } from 'solid-js'
import { scenario, setScenario, type Net } from '../lib/api'
import { db, resetDb, write, type Role, beRole } from '../lib/db'
import { resetSettings } from '../lib/settings'
import { go, HOME } from '../lib/ui'
import { Btn, Dialog, Glide, Switch } from './kit'

const ROLES: { value: Role; label: string }[] = [{ value: 'learner', label: 'Learner' }, { value: 'reviewer', label: 'Reviewer' }, { value: 'educator', label: 'Educator' }, { value: 'admin', label: 'Admin' }]
const NETS: { value: Net; label: string }[] = [{ value: 'normal', label: 'Normal' }, { value: 'slow', label: 'Slow' }, { value: 'flaky', label: 'Fails half' }, { value: 'offline', label: 'Offline' }]
const JUMP: [string, string][] = [['Welcome', '/welcome'], ['Sign in', '/signin'], ['First-run setup', '/start'], ['Today', '/'], ['Study plan', '/plan'], ['3D atlas', '/atlas'], ['Scan viewer', '/scans/thorax'], ['My scans', '/my-scans'], ['Dissection plate', '/plates/119-1'], ['Structure page', '/library/supraspinatus-muscle'], ['Physiology lesson', '/physiology/action-potential'], ['Case', '/cases/glioma'], ['Voxel lab', '/voxel'], ['Flashcards', '/practice/cards'], ['Quiz builder', '/practice/build'], ['Pricing', '/pricing'], ['Checkout', '/checkout?plan=year'], ['Not found', '/nowhere']]
export default function Preview() {
  const [open, setOpen] = createSignal(false)
  const role = (r: Role) => { write((d) => { beRole(d, r); d.signedIn = d.onboarded = true }); go(HOME[r]) }
  const changed = () => scenario.net !== 'normal' || scenario.empty || !!scenario.failNext
  return <>
    <button type="button" class="preview-pill" onClick={() => setOpen(true)} aria-label="Preview controls"><FlaskConical /><span>{changed() ? 'Test on' : 'Preview'}</span></button>
    <Dialog open={open()} onClose={() => setOpen(false)} title="Preview controls" wide>
      <div class="col gap5">
        <p class="muted">This is a prototype. Accounts, payments, uploads and the tutor are simulated, and everything you change stays in this browser. These controls are not part of the product.</p>
        <section class="col"><h3>View as</h3><Glide block label="Role" items={ROLES} value={db.role} onChange={role} /></section>
        <section class="col"><h3>Connection</h3><Glide block label="Connection" items={NETS} value={scenario.net} onChange={(v) => setScenario('net', v)} /></section>
        <section class="col gap3">
          <div class="row between"><span>Show empty lists</span><Switch label="Show empty lists" on={scenario.empty} onChange={(v) => setScenario('empty', v)} /></div>
          <div class="row between"><span>Make the next save fail</span><Switch label="Make the next save fail" on={!!scenario.failNext} onChange={(v) => setScenario('failNext', v ? '*' : '')} /></div>
        </section>
        <section class="col"><h3>Jump to</h3><div class="chips" style={{ 'margin-top': 0 }}><For each={JUMP}>{([l, h]) => <button type="button" class="chip" onClick={() => { if (!/welcome|signin/.test(h)) write((d) => { d.signedIn = true; if (h !== '/start') d.onboarded = true }); else write((d) => { d.signedIn = false }); setOpen(false); go(h) }}>{l}</button>}</For></div></section>
        <hr class="rule" />
        <div class="row between wrap"><p class="muted small grow">Reset puts every record, setting and plan back to the starting point.</p><Btn onClick={() => { resetDb({ signedIn: false, role: 'learner' }); resetSettings(); setScenario({ net: 'normal', empty: false, failNext: '', version: scenario.version + 1 }); setOpen(false); go('/welcome') }}><RotateCcw />Reset everything</Btn></div>
        <Show when={changed()}><p class="note warn">A test state is on. Set the connection to Normal and switch both options off to leave it.</p></Show>
      </div>
    </Dialog>
  </>
}
