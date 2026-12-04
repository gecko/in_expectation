import { useState, type FormEvent } from 'react'
import { Activity } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api, errorMessage, type User } from './api'

export function Login({ onLogin }: { onLogin: (user: User) => void }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setError('')
    try {
      onLogin(await api<User>('/api/login', { method: 'POST', body: JSON.stringify({ username, password }) }))
    } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }
  return <main className="login-page">
    <div className="login-brand"><span className="brand-mark"><Activity size={21} /></span> in expectation</div>
    <div className="login-card">
      <span className="eyebrow">A WORKSPACE FOR UNCERTAINTY</span>
      <h1>Think in possibilities.</h1>
      <p>Build models, explore outcomes, and make uncertainty a little more understandable.</p>
      <form onSubmit={submit}>
        <label>Username<Input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required /></label>
        <label>Password<Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></label>
        {error && <div role="alert" className="error">{error}</div>}
        <Button type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</Button>
      </form>
    </div>
    <div className="login-footer">MODEL THE UNKNOWN · EXPLORE THE POSSIBLE</div>
  </main>
}

