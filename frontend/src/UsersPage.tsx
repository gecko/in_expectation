import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api, errorMessage, type User } from './api'

export function UsersPage({ user, onUserChange, onSignedOut }: {
  user: User; onUserChange: (user: User) => void; onSignedOut: () => void
}) {
  const [users, setUsers] = useState<User[]>([])
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [admin, setAdmin] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [resetId, setResetId] = useState<number | null>(null)
  const [newPassword, setNewPassword] = useState('')
  const [editId, setEditId] = useState<number | null>(null)
  const [editName, setEditName] = useState('')
  const [editAdmin, setEditAdmin] = useState(false)
  const refresh = useCallback(async () => { setUsers(await api<User[]>('/api/users')) }, [])
  useEffect(() => {
    let active = true
    void api<User[]>('/api/users').then((items) => { if (active) setUsers(items) })
      .catch((e: unknown) => { if (active) setError(errorMessage(e)) })
    return () => { active = false }
  }, [])
  async function create(event: FormEvent) {
    event.preventDefault(); setError(''); setNotice('')
    try {
      await api('/api/users', { method: 'POST', body: JSON.stringify({ username, password, is_admin: admin }) })
      setUsername(''); setPassword(''); setAdmin(false); await refresh(); setNotice('User created.')
    } catch (e) { setError(errorMessage(e)) }
  }
  async function reset(event: FormEvent) {
    event.preventDefault(); setError(''); setNotice('')
    try {
      await api(`/api/users/${resetId}/password`, { method: 'PUT', body: JSON.stringify({ password: newPassword }) })
      if (resetId === user.id) { onSignedOut(); return }
      setResetId(null); setNewPassword(''); setNotice('Password changed. Existing sessions were signed out.')
    } catch (e) { setError(errorMessage(e)) }
  }
  async function edit(event: FormEvent) {
    event.preventDefault(); setError(''); setNotice('')
    try {
      const updated = await api<User>(`/api/users/${editId}`, {
        method: 'PUT', body: JSON.stringify({ username: editName, is_admin: editAdmin }),
      })
      setEditId(null); await refresh()
      if (updated.id === user.id) onUserChange(updated)
      setNotice('User updated.')
    } catch (e) { setError(errorMessage(e)) }
  }
  async function remove(item: User) {
    if (!window.confirm(`Delete user "${item.username}"?`)) return
    try {
      await api(`/api/users/${item.id}`, { method: 'DELETE' })
      await refresh(); setNotice('User deleted.')
    } catch (e) { setError(errorMessage(e)) }
  }
  return <main className="page-content"><span className="eyebrow">ADMINISTRATION</span><h1>Users</h1>
    <p className="muted">Manage access to this workspace. Passwords must be at least 5 characters.</p>
    {error && <div role="alert" className="error">{error}</div>}{notice && <div className="notice">{notice}</div>}
    <div className="admin-grid"><section className="panel"><h2>Existing users</h2>
      {users.map((item) => <div className="user-row" key={item.id}><div><strong>{item.username}</strong><small>{item.is_admin ? 'Administrator' : 'User'}{user.id === item.id ? ' · You' : ''}</small></div>
        <div className="inline"><Button variant="outline" size="sm" onClick={() => {
          setEditId(item.id); setEditName(item.username); setEditAdmin(item.is_admin)
        }}>Edit</Button><Button variant="outline" size="sm" onClick={() => setResetId(item.id)}>Set password</Button>
          {item.id !== user.id && <Button variant="outline" size="sm" onClick={() => void remove(item)}>Delete</Button>}</div></div>)}
      {editId !== null && <form onSubmit={edit} className="stack-form"><label>Username
        <Input value={editName} onChange={(e) => setEditName(e.target.value)} required /></label>
        <label className="checkbox"><input type="checkbox" checked={editAdmin} onChange={(e) => setEditAdmin(e.target.checked)} /> Administrator</label>
        <div className="inline"><Button type="submit">Save user</Button><Button type="button" variant="outline" onClick={() => setEditId(null)}>Cancel</Button></div>
      </form>}
      {resetId !== null && <form onSubmit={reset} className="stack-form"><label>New password
        <Input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} minLength={5} required /></label>
        <div className="inline"><Button type="submit">Update password</Button><Button type="button" variant="outline" onClick={() => setResetId(null)}>Cancel</Button></div>
      </form>}
    </section><section className="panel"><h2>Add user</h2><form onSubmit={create} className="stack-form">
      <label>Username<Input value={username} onChange={(e) => setUsername(e.target.value)} required /></label>
      <label>Temporary password<Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={5} required /></label>
      <label className="checkbox"><input type="checkbox" checked={admin} onChange={(e) => setAdmin(e.target.checked)} /> Administrator</label>
      <Button type="submit">Create user</Button>
    </form></section></div>
  </main>
}

