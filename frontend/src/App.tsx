import { useCallback, useEffect, useState } from 'react'
import '@xyflow/react/dist/style.css'
import { Button } from '@/components/ui/button'
import { errorMessage, type User } from './api'
import { Login } from './Login'
import { Workspace } from './Workspace'
import './App.css'

export default function App() {
  const [dark, setDark] = useState(() => localStorage.getItem('in-expectation-theme') === 'dark')
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    localStorage.setItem('in-expectation-theme', dark ? 'dark' : 'light')
  }, [dark])
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const checkSession = useCallback(() => {
    fetch('/api/me').then(async (response) => {
      if (response.ok) setUser(await response.json() as User)
      else if (response.status !== 401) throw new Error(`Session check failed (${response.status})`)
    }).catch((error: unknown) => setLoadError(errorMessage(error))).finally(() => setLoading(false))
  }, [])
  useEffect(() => { checkSession() }, [checkSession])
  if (loading) return <div className="loading">Loading workspace…</div>
  if (loadError) return <div className="loading"><div role="alert" className="error">{loadError}</div>
    <Button onClick={() => { setLoadError(''); setLoading(true); checkSession() }}>Retry</Button></div>
  return user ? <Workspace user={user} onLogout={() => setUser(null)} onUserChange={setUser}
    dark={dark} onToggleTheme={() => setDark((value) => !value)} /> : <Login onLogin={setUser} />
}
