import { Navigate, Route, Router, useLocation } from '@solidjs/router'
import { lazy, type ParentProps, Show } from 'solid-js'
import { db, type Role } from './lib/db'
import { HOME } from './lib/ui'
import { Shell } from './ui/shell'

const Welcome = lazy(() => import('./screens/Welcome')), SignIn = lazy(() => import('./screens/SignIn')), Start = lazy(() => import('./screens/Start'))
const Today = lazy(() => import('./screens/Today')), Plan = lazy(() => import('./screens/Plan')), Atlas = lazy(() => import('./screens/Atlas'))
const Scans = lazy(() => import('./screens/Scans')), ScanView = lazy(() => import('./screens/ScanView')), MyScans = lazy(() => import('./screens/MyScans'))
const Learn = lazy(() => import('./screens/Learn')), Plates = lazy(() => import('./screens/Plates')), PlateView = lazy(() => import('./screens/PlateView'))
const Library = lazy(() => import('./screens/Library')), Structure = lazy(() => import('./screens/Structure')), Guides = lazy(() => import('./screens/Guides')), Guide = lazy(() => import('./screens/Guide')), Physiology = lazy(() => import('./screens/Physiology')), Lesson = lazy(() => import('./screens/Lesson'))
const Cases = lazy(() => import('./screens/Cases')), CaseView = lazy(() => import('./screens/CaseView')), Voxel = lazy(() => import('./screens/Voxel'))
const Practice = lazy(() => import('./screens/Practice')), Run = lazy(() => import('./screens/Run')), Cards = lazy(() => import('./screens/Cards')), Build = lazy(() => import('./screens/Build')), Results = lazy(() => import('./screens/Results')), Mistakes = lazy(() => import('./screens/Mistakes')), Exams = lazy(() => import('./screens/Exams')), Exam = lazy(() => import('./screens/Exam')), StudyRecord = lazy(() => import('./screens/Record'))
const Account = lazy(() => import('./screens/Account')), Pricing = lazy(() => import('./screens/Pricing')), Checkout = lazy(() => import('./screens/Checkout')), Credits = lazy(() => import('./screens/Credits'))
const Review = lazy(() => import('./screens/Review')), ReviewItem = lazy(() => import('./screens/ReviewItem')), Author = lazy(() => import('./screens/Author')), AuthorCase = lazy(() => import('./screens/AuthorCase'))
const Teach = lazy(() => import('./screens/Teach')), Klass = lazy(() => import('./screens/Klass')), Assign = lazy(() => import('./screens/Assign')), Assignment = lazy(() => import('./screens/Assignment'))
const Admin = lazy(() => import('./screens/Admin')), NotFound = lazy(() => import('./screens/NotFound')), Legal = lazy(() => import('./screens/Legal')), Reports = lazy(() => import('./screens/Reports'))

/** Signed-out visitors keep the address they asked for and return to it after signing in. */
function Gate(p: ParentProps) {
  const l = useLocation()
  return <Show when={db.signedIn} fallback={<Navigate href={l.pathname === '/' ? '/welcome' : `/signin?next=${encodeURIComponent(l.pathname + l.search)}`} />}>
    <Show when={db.onboarded || l.pathname === '/start'} fallback={<Navigate href="/start" />}>{p.children}</Show>
  </Show>
}
const Only = (role: Role) => (p: ParentProps) => <Show when={db.role === role || db.role === 'admin'} fallback={<Navigate href={HOME[db.role]} />}>{p.children}</Show>

export const App = () => (
  <Router root={Shell} preload>
    <Route path="/welcome" component={Welcome} /><Route path="/signin" component={SignIn} /><Route path="/pricing" component={Pricing} /><Route path="/credits" component={Credits} /><Route path="/terms" component={Legal} /><Route path="/privacy" component={Legal} />
    <Route component={Gate}>
      <Route path="/start" component={Start} />
      <Route path="/" component={() => <Show when={db.role === 'learner'} fallback={<Navigate href={HOME[db.role]} />}><Today /></Show>} />
      <Route path="/plan" component={Plan} /><Route path="/atlas" component={Atlas} />
      <Route path="/scans" component={Scans} /><Route path="/scans/:id" component={ScanView} /><Route path="/my-scans" component={MyScans} />
      <Route path="/learn" component={Learn} /><Route path="/plates" component={Plates} /><Route path="/plates/:id" component={PlateView} /><Route path="/library" component={Library} /><Route path="/library/:slug" component={Structure} /><Route path="/guides" component={Guides} /><Route path="/guides/:id" component={Guide} />
      <Route path="/physiology" component={Physiology} /><Route path="/physiology/:id" component={Lesson} /><Route path="/cases" component={Cases} /><Route path="/cases/:id" component={CaseView} /><Route path="/voxel" component={Voxel} />
      <Route path="/practice" component={Practice} /><Route path="/practice/run" component={Run} /><Route path="/practice/cards" component={Cards} /><Route path="/practice/build" component={Build} /><Route path="/practice/results/:id" component={Results} /><Route path="/practice/mistakes" component={Mistakes} /><Route path="/practice/exams" component={Exams} /><Route path="/practice/exams/:id" component={Exam} /><Route path="/practice/record" component={StudyRecord} />
      <Route path="/account/:tab?" component={Account} /><Route path="/checkout" component={Checkout} />
      <Route component={Only('reviewer')}><Route path="/review" component={Review} /><Route path="/review/published" component={Review} /><Route path="/review/reports" component={Reports} /><Route path="/review/:id" component={ReviewItem} /><Route path="/author" component={Author} /><Route path="/author/cases/:id" component={AuthorCase} /></Route>
      <Route component={Only('educator')}><Route path="/teach" component={Teach} /><Route path="/teach/:id" component={Klass} /><Route path="/teach/:id/new" component={Assign} /><Route path="/teach/:id/a/:aid" component={Assignment} /></Route>
      <Route component={Only('admin')}><Route path="/admin/:tab?" component={Admin} /></Route>
    </Route>
    <Route path="*" component={NotFound} />
  </Router>
)
