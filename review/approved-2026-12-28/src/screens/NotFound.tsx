import { Compass } from 'lucide-solid'
import { db } from '../lib/db'
import { HOME, setPalette, setTitle } from '../lib/ui'
import { Btn, Empty } from '../ui/kit'
export default () => { setTitle('Not found'); return <main class="page"><div class="wrap narrow"><h1 class="vh">Not found</h1><Empty icon={() => <Compass />} title="This page is not here" body="The address may be old or mistyped. Search finds every structure, scan and lesson."><div class="row"><Btn kind="primary" href={db.signedIn ? HOME[db.role] : '/welcome'}>Go home</Btn>{db.signedIn && <Btn onClick={() => setPalette(true)}>Search</Btn>}</div></Empty></div></main> }
