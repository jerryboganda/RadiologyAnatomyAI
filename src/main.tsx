import '@fontsource-variable/hanken-grotesk'
import '@fontsource-variable/geologica'
import '@fontsource-variable/newsreader/standard-italic.css'
import './styles/tokens.css'
import './styles/base.css'
import './styles/shell.css'
import './styles/screens.css'
import './styles/scans.css'
import './styles/learn.css'
import './styles/study.css'
import './styles/practice.css'
import './styles/work.css'
import { render } from 'solid-js/web'
import { createSignal, Show } from 'solid-js'
import { App } from './App'
import { boot } from './lib/live'
import { Failed } from './ui/kit'
import './lib/publish'

/** The real app asks the server who is here before drawing anything; if it cannot, it says so and offers another try. */
function Open() {
  const [up, setUp] = createSignal<boolean>(), go = async () => { setUp(undefined); setUp(await boot()) }
  void go()
  return <><Show when={up()}><App /></Show><Show when={up() === false}><main class="auth"><Failed what="Strata" error={new Error('The server cannot be reached right now.')} retry={() => void go()} /></main></Show></>
}
render(() => (__PREVIEW__ ? <App /> : <Open />), document.getElementById('root')!)
