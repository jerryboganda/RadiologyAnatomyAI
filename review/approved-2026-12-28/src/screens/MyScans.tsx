import { A } from '@solidjs/router'
import { Check, FileWarning, RotateCw, ShieldCheck, Trash2, Upload as Up } from 'lucide-solid'
import { createSignal, For, Match, onCleanup, Show, Switch as Sw } from 'solid-js'
import { api, scenario, setScenario, useQuery } from '../lib/api'
import { db, newId, type Upload, write } from '../lib/db'
import { SCANS, thumb } from '../lib/scans'
import { setContext, setTitle } from '../lib/ui'
import { ago, attempt, Btn, Dialog, Empty, IconBtn, Load, SkelRows, toast } from '../ui/kit'
import { isPro } from '../ui/pro'

const STEPS: [Upload['status'], string, string][] = [['uploading', 'Uploading', 'Encrypted on the way'], ['cleaning', 'Removing personal details', 'Name, date of birth and hospital number are stripped from every file'], ['segmenting', 'Outlining structures', 'A segmentation model labels organs, vessels and bones']]
const mb = (n: number) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(0.1, n / 1e6).toFixed(1)} MB`)
const timers = new Map<string, number>()
/** Simulated pipeline. It never opens the chosen file: only its name and size are used, and a sample study stands in for the result. */
function start(id: string) {
  const fail = !!scenario.failNext || scenario.net === 'offline'
  let i = 0, p = 0
  const set = (f: (u: Upload) => void) => write((d) => { const u = d.uploads.find((x) => x.id === id); if (u) f(u) })
  set((u) => { u.status = 'uploading'; u.progress = 0; u.error = undefined })
  clearInterval(timers.get(id))
  const stop = () => { clearInterval(timers.get(id)); timers.delete(id) }
  timers.set(id, window.setInterval(() => {
    if (!db.uploads.some((x) => x.id === id)) { stop(); return }
    p += 0.04 + Math.random() * 0.05
    if (fail && i === (scenario.net === 'offline' ? 0 : 2) && p > 0.55) { stop(); if (scenario.net !== 'offline') setScenario('failNext', ''); set((u) => { u.status = 'failed'; u.error = scenario.net === 'offline' ? 'The connection dropped during the upload.' : 'The outlining step stopped halfway. Your file is still here, so nothing needs to be uploaded again.' }); return }
    if (p >= 1) { i++; p = 0; if (i > 2) { stop(); set((u) => { u.status = 'ready'; u.progress = 1 }); write((d) => { d.notices.unshift({ id: newId('no'), at: Date.now(), title: 'Your scan is ready', body: 'Outlined and ready to open.', href: `/my-scans/${id}`, read: false }) }); return } }
    set((u) => { u.status = STEPS[i]![0]; u.progress = p })
  }, 130))
}
export default function MyScans() {
  setTitle('My scans'); setContext({ kind: 'page', title: 'My scans' })
  const [over, setOver] = createSignal(false), [err, setErr] = createSignal(''), [ok, setOk] = createSignal(false), [del, setDel] = createSignal<Upload>()
  const q = useQuery(() => api.read('uploads', (d) => d.uploads, [] as Upload[]))
  let inp!: HTMLInputElement
  const add = (name: string, size: number, scan?: string) => {
    if (!ok()) { setErr('Confirm that you may use this scan before adding it.'); return }
    if (!scan && !/\.(dcm|zip|nii|nii\.gz|gz)$/i.test(name)) { setErr(`"${name}" is not a scan file. Use DICOM (.dcm or .zip) or NIfTI (.nii, .nii.gz).`); return }
    if (size > 2e9) { setErr('This file is larger than 2 GB. Export one series instead of the whole study.'); return }
    if (!isPro() && db.uploads.length >= 1) { setErr('The free plan includes one scan. Delete the one you have, or move to Pro for more.'); return }
    setErr(''); const id = newId('u')
    write((d) => { d.uploads.unshift({ id, name, size, at: Date.now(), status: 'uploading', progress: 0, scan: scan ?? ['thorax', 'abdomen', 'pelvis'][d.uploads.length % 3]! }) }); start(id)
  }
  const files = (l: FileList | null | undefined) => { const f = l?.[0]; if (f) add(f.name, f.size) }
  const remove = async () => { const u = del()!; if (await attempt(() => api.commit('upload', (d) => { d.uploads = d.uploads.filter((x) => x.id !== u.id) }), false)) { setDel(undefined); toast('Scan deleted') } }
  onCleanup(() => setErr(''))
  return <main class="page"><div class="wrap mid">
    <header class="head"><h1>My scans</h1><p>Open your own CT or MRI, have it outlined, and compare it with the atlas. For learning only: Strata does not diagnose.</p></header>
    <div class="up-grid">
      <section class="drop" classList={{ over: over() }} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); files(e.dataTransfer?.files) }} aria-labelledby="dz">
        <Up /><h2 id="dz">Drop a scan here</h2><p class="muted small">DICOM or NIfTI, up to 2 GB</p>
        <input ref={inp} type="file" class="vh" tabIndex={-1} aria-label="Scan file" accept=".dcm,.zip,.nii,.gz" onChange={(e) => { files(e.currentTarget.files); e.currentTarget.value = '' }} />
        <div class="row wrap mid-j"><Btn kind="primary" onClick={() => (ok() ? inp.click() : setErr('Confirm that you may use this scan before adding it.'))}>Choose a file</Btn><Btn onClick={() => add('Sample chest study.zip', 214e6, 'thorax')}>Try a sample</Btn></div>
        <label class="check small"><input type="checkbox" checked={ok()} onChange={(e) => { setOk(e.currentTarget.checked); setErr('') }} /><span>This is my own scan, or I have permission to use it for study.</span></label>
        <Show when={err()}><p class="err" role="alert"><FileWarning />{err()}</p></Show>
      </section>
      <p class="note warn"><ShieldCheck /><span><b>Simulated in this preview.</b> Your file is never opened or sent. Only its name and size appear in the list, and the result is one of our sample studies.</span></p>
    </div>
    <section class="col gap3" style={{ 'margin-top': '32px' }}><h2>Your studies</h2>
      <Load q={q} what="Your scans" skeleton={<SkelRows n={2} h={84} />} empty={() => !db.uploads.length && <Empty icon={() => <Up />} title="Nothing here yet" body="Scans you add stay private to you and can be deleted at any time." />}>{() => <ul class="col gap3"><For each={db.uploads}>{(u) => <li class="panel up-row">
        <Show when={u.status === 'ready'} fallback={<div class="up-ph" />}><A href={`/my-scans/${u.id}`}><img src={thumb(u.scan, SCANS.find((s) => s.id === u.scan)?.best)} alt="" class="up-ph" /></A></Show>
        <div class="grow col gap1"><b class="trunc">{u.name}</b><span class="small muted num">{mb(u.size)}, added {ago(u.at)}</span>
          <Sw><Match when={u.status === 'failed'}><p class="err" role="alert"><FileWarning />{u.error}</p></Match><Match when={u.status !== 'ready'}><ol class="up-steps" aria-live="polite"><For each={STEPS}>{([, l, d], i) => { const at = () => STEPS.findIndex((s) => s[0] === u.status); return <li classList={{ on: at() === i(), done: at() > i() }} data-tip={d}><span class="up-l"><Show when={at() > i()}><Check /></Show>{l}</span><span class="meter" style={{ '--p': at() > i() ? 1 : at() === i() ? u.progress : 0, '--mc': 'var(--accent-line)' }}><i /></span></li> }}</For></ol></Match></Sw></div>
        <Show when={u.status === 'ready'}><Btn sm kind="primary" href={`/my-scans/${u.id}`}>Open</Btn></Show><Show when={u.status === 'failed'}><Btn sm onClick={() => start(u.id)}><RotateCw />Try again</Btn></Show><IconBtn label={`Delete ${u.name}`} onClick={() => setDel({ ...u })}><Trash2 /></IconBtn>
      </li>}</For></ul>}</Load></section>
    <Dialog open={!!del()} onClose={() => setDel(undefined)} title="Delete this scan?" footer={<><Btn onClick={() => setDel(undefined)}>Keep it</Btn><Btn kind="danger" onClick={remove}>Delete scan</Btn></>}><p>"{del()?.name}" and its outlines are removed for good. Cards you made from it stay.</p></Dialog>
  </div></main>
}
