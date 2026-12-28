import { ScanLine } from 'lucide-solid'
import { setContext, setTitle } from '../lib/ui'
import { Btn, Empty } from '../ui/kit'

/** Switched off by the owner on 2026-12-29, until an AI model is chosen to read the images. Nothing links here; old bookmarks still land on something. */
export default function MyScans() {
  setTitle('My scans'); setContext({ kind: 'page', title: 'My scans' })
  return <main class="page"><div class="wrap narrow"><h1 class="vh">My scans</h1><Empty icon={() => <ScanLine />} title="Your own scans are not available yet" body="Strata does not take scans at the moment. Every study in the library is ready to open."><Btn kind="primary" href="/scans">Open the scan library</Btn></Empty></div></main>
}
