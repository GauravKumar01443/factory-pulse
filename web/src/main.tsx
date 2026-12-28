import { Component, StrictMode, useCallback, useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './index.css'
import { API, loadDemo, remote, setToken, snapshot, type Session } from './lib/api'
import { num } from './lib/format'
import type { PlantState } from './lib/plant'
import type { Dataset } from './lib/types'
import { StoreProvider } from './store'
import { MachinePicture } from './ui/iso'
import { cx, Field } from './ui/kit'

const KEY = 'factory-pulse-session'
const stored = (): Session | null => { try { return JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Session | null } catch { return null } }

function Login({ onDone, notice }: { onDone: (s: Session) => void; notice: string }) {
  const [error, setError] = useState(notice), [busy, setBusy] = useState(false)
  return (
    <main className="grid bg-sky h-full place-items-center overflow-y-auto p-4"><div className="w-full max-w-sm"><div aria-hidden className="-mb-3 flex justify-center">{['Hydraulic press', 'Welding robot cell', 'CNC machining centre'].map((k) => <MachinePicture key={k} kind={k} className="size-28" />)}</div><form className="flex w-full max-w-sm flex-col gap-4 rounded-lg border border-line bg-panel p-6" onSubmit={(e) => {
      e.preventDefault()
      const f = new FormData(e.currentTarget)
      setBusy(true)
      remote.login(String(f.get('username')), String(f.get('password'))).then(onDone, (x: Error) => setError(x.message)).finally(() => setBusy(false))
    }}>
      <div><h1 className="text-xl font-semibold">Sign in to Factory Pulse</h1><p className="mt-1 text-mute">Demo environment with simulated plant data.</p></div>
      <label className="font-medium">User name<input id="username" name="username" autoComplete="username" required className={cx(Field, 'mt-1')} /></label>
      <label className="font-medium">Password<input id="password" name="password" type="password" autoComplete="current-password" required className={cx(Field, 'mt-1')} /></label>
      {error && <p role="alert" className="text-crit-ink">{error}</p>}
      <button disabled={busy} className="h-10 rounded-md bg-solid font-medium text-on-solid disabled:opacity-50">{busy ? 'Signing in…' : 'Sign in'}</button>
    </form></div></main>
  )
}

function Root() {
  const [session, setSession] = useState<Session | null>(() => (API ? stored() : null)), [notice, setNotice] = useState('')
  const [data, setData] = useState<{ ds: Dataset; plant?: PlantState } | null>(null), [error, setError] = useState(''), [bytes, setBytes] = useState(0), [attempt, setAttempt] = useState(0)
  const signOut = useCallback(() => { try { sessionStorage.removeItem(KEY) } catch { /* not stored */ } setToken(null); setData(null); setSession(null) }, [])
  useEffect(() => {
    if (API && !session) return
    let live = true
    setError('')
    setToken(session?.token ?? null)
    const load = API ? remote.dataset().then((ds) => ({ ds })) : loadDemo().then((s) => (s ? { ds: s.ds, plant: s.plant } : snapshot(setBytes).then((ds) => ({ ds }))))
    load.then((d) => live && setData(d), (e: Error & { status?: number }) => { if (!live) return; if (e.status === 401) { setNotice(e.message); signOut() } else setError(e.message) })
    return () => { live = false }
  }, [session, signOut, attempt])
  if (API && !session) return <Login notice={notice} onDone={(s) => { try { sessionStorage.setItem(KEY, JSON.stringify(s)) } catch { /* stays signed in until reload */ } setSession(s) }} />
  if (error) return <main className="grid h-full place-items-center p-6 text-center"><div><p className="font-semibold">{error}</p><button className="mt-3 h-9 rounded-md border border-line-strong px-4" onClick={() => setAttempt((n) => n + 1)}>Try again</button></div></main>
  if (!data) return <main className="grid h-full place-items-center"><p role="status">Loading plant data{bytes ? `, ${num(bytes / 1e6, 1)} MB so far` : '…'}</p></main>
  return <StoreProvider first={data.ds} plantState={data.plant} session={session} onSignOut={API ? signOut : null}><App /></StoreProvider>
}

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  override render() { return this.state.failed ? <main className="grid h-full place-items-center p-6 text-center"><div><p className="font-semibold">Something went wrong on this page.</p><button className="mt-3 h-9 rounded-md border border-line-strong px-4" onClick={() => { location.hash = 'overview'; this.setState({ failed: false }) }}>Go to the overview</button></div></main> : this.props.children }
}
createRoot(document.getElementById('root')!).render(<StrictMode><Boundary><Root /></Boundary></StrictMode>)
