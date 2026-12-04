import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import {
  addEdge, Background, Controls, ReactFlow, useEdgesState, useNodesState,
  type Connection, type Edge,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { Activity, ArrowLeft, Copy, Download, LogOut, Play, Plus, Save, Settings2, Undo2, Upload, Users, Workflow as WorkflowIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api, type Simulation, type User, type Workflow } from './api'
import { compileGraph, createNode, exampleGraph, groups, isAnnotationKind, labels, type CalcData, type CalcNode, type Kind, type ProjectGraph } from './graph'
import { NodeCard } from './NodeCard'
import { Results } from './Results'
import { parseWorkflowFile, serializeWorkflowFile, workflowFilename } from './workflowFile'
import './App.css'

const nodeTypes = { calc: NodeCard }
type Page = 'editor' | 'workflows' | 'users'
type Parent = { graph: ProjectGraph; loopId: string; label: string }

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'An unexpected error occurred'
}

function Login({ onLogin }: { onLogin: (user: User) => void }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setError('')
    try {
      onLogin(await api<User>('/api/login', { method: 'POST', body: JSON.stringify({ username, password }) }))
    } catch (e) { setError(message(e)) } finally { setBusy(false) }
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

function Inspector({ node, readOnly, onChange, onOpen, onAddState }: {
  node: CalcNode | undefined; readOnly: boolean; onChange: (data: CalcData) => void
  onOpen: () => void; onAddState: () => void
}) {
  if (!node) return <div className="inspector-empty"><Settings2 size={21} /><strong>Nothing selected</strong><p>Select a node to configure its settings.</p></div>
  const { data } = node
  const set = (key: string, value: unknown) => onChange({ ...data, params: { ...data.params, [key]: value } })
  const numericFields: Partial<Record<Kind, [string, string][]>> = {
    constant: [['value', 'Value']], uniform: [['min', 'Minimum'], ['max', 'Maximum']],
    normal: [['mean', 'Mean'], ['std', 'Standard deviation']],
    exponential: [['mean', 'Mean']], histogram: [['min', 'Minimum'], ['max', 'Maximum']],
    loop: [['steps', 'Number of steps']],
  }
  return <div className="inspector-content">
    <span className="eyebrow">NODE SETTINGS</span><h2>{labels[data.kind]}</h2>
    <label>Label<Input disabled={readOnly} value={data.label} onChange={(e) => onChange({ ...data, label: e.target.value })} /></label>
    {(numericFields[data.kind] ?? []).map(([key, title]) =>
      <label key={key}>{title}<Input disabled={readOnly} type="number" step={key === 'steps' ? 1 : 'any'}
        value={String(data.params[key] ?? '')} onChange={(e) => set(key, e.target.value === '' ? '' : Number(e.target.value))} /></label>)}
    {data.kind === 'histogram' && <div className="weights">
      <span>Bin weights</span>
      <div className="weights-preview" aria-label="Custom distribution preview">
        {(data.params.weights as number[]).map((value, i, all) =>
          <div key={i} style={{ height: `${Math.max(0, value) / Math.max(...all, 1) * 100}%` }} />)}
      </div>
      {(data.params.weights as number[]).map((value, i) => <label key={i}>{i + 1}
        <Input disabled={readOnly} aria-label={`Bin ${i + 1} weight`} type="number" min="0" step="any" value={value}
          onChange={(e) => set('weights', (data.params.weights as number[]).map((v, j) => i === j ? Number(e.target.value) : v))} />
      </label>)}
      <small>Equal-width bins between minimum and maximum.</small>
    </div>}
    {data.kind === 'frame' && <small>This background rectangle visually groups nearby nodes. Add a Comment annotation for Markdown notes.</small>}
    {data.kind === 'comment' && <label>Markdown
      <textarea rows={9} disabled={readOnly} value={String(data.params.markdown ?? '')}
        onChange={(e) => set('markdown', e.target.value)} />
      <small>Markdown is rendered on the canvas. Raw HTML is not supported.</small>
    </label>}
    {data.kind === 'if' && <small>Outputs the then value when condition is nonzero; otherwise it outputs the else value.</small>}
    {(data.kind === 'state' || data.kind === 'loop_value') && <label>State name
      <Input disabled={readOnly} value={String(data.params.name ?? '')} onChange={(e) => set('name', e.target.value)} />
    </label>}
    {data.kind === 'iteration' && <small>The current loop step, starting at 1. Available only inside a time loop.</small>}
    {data.kind === 'loop' && <>
      <label>Default output state<select disabled={readOnly} value={String(data.params.result ?? '')}
        onChange={(e) => set('result', e.target.value)}>
        {data.states?.map((state) => <option key={state.name} value={state.name}>{state.name}</option>)}
      </select></label>
      <div className="state-list"><span>Loop states</span>{data.states?.map((state) => <div key={state.name}>{state.name}</div>)}</div>
      <Button variant="outline" type="button" title="Open the graph that is evaluated once per time step."
        onClick={onOpen}>Open step graph</Button>
      {!readOnly && <Button variant="outline" type="button"
        title="Add a named state: connect its starting value outside the loop, then define how it changes each step."
        onClick={onAddState}>Add state</Button>}
      <p className="muted">Connect initial values here. Inside the step graph, each state output defines its next value.</p>
    </>}
    <p className="muted">Connect the ports on the canvas to build your model.</p>
  </div>
}

function UsersPage({ user, onUserChange, onSignedOut }: {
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
      .catch((e: unknown) => { if (active) setError(message(e)) })
    return () => { active = false }
  }, [])
  async function create(event: FormEvent) {
    event.preventDefault(); setError(''); setNotice('')
    try {
      await api('/api/users', { method: 'POST', body: JSON.stringify({ username, password, is_admin: admin }) })
      setUsername(''); setPassword(''); setAdmin(false); await refresh(); setNotice('User created.')
    } catch (e) { setError(message(e)) }
  }
  async function reset(event: FormEvent) {
    event.preventDefault(); setError(''); setNotice('')
    try {
      await api(`/api/users/${resetId}/password`, { method: 'PUT', body: JSON.stringify({ password: newPassword }) })
      if (resetId === user.id) { onSignedOut(); return }
      setResetId(null); setNewPassword(''); setNotice('Password changed. Existing sessions were signed out.')
    } catch (e) { setError(message(e)) }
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
    } catch (e) { setError(message(e)) }
  }
  async function remove(item: User) {
    if (!window.confirm(`Delete user "${item.username}"?`)) return
    try {
      await api(`/api/users/${item.id}`, { method: 'DELETE' })
      await refresh(); setNotice('User deleted.')
    } catch (e) { setError(message(e)) }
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

function Workspace({ user, onLogout, onUserChange }: { user: User; onLogout: () => void; onUserChange: (user: User) => void }) {
  const initial = exampleGraph()
  const [nodes, setNodes, onNodesChange] = useNodesState<CalcNode>(initial.nodes)
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(initial.edges)
  const [parents, setParents] = useState<Parent[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [page, setPage] = useState<Page>('editor')
  const [workflow, setWorkflow] = useState<Workflow | null>(null)
  const [workflows, setWorkflows] = useState<Workflow[]>([])
  const [name, setName] = useState('Untitled workflow')
  const [shared, setShared] = useState(false)
  const [samples, setSamples] = useState(1000)
  const [bins, setBins] = useState(40)
  const [seed, setSeed] = useState('')
  const [result, setResult] = useState<Simulation | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const revision = useRef(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [deleted, setDeleted] = useState<ProjectGraph | null>(null)
  const workflowFileInput = useRef<HTMLInputElement>(null)
  const selected = nodes.find((node) => node.id === selectedId)
  const readOnly = workflow !== null && !workflow.editable
  const inside = parents.length > 0
  const canvasNodes = readOnly
    ? nodes.map((node) => node.data.kind === 'comment'
      ? { ...node, data: { ...node.data, readOnly: true } }
      : node)
    : nodes

  const showError = (e: unknown) => setError(message(e))
  const markDirty = useCallback(() => { revision.current++; setDirty(true); setDeleted(null) }, [])
  const refresh = useCallback(async () => { setWorkflows(await api<Workflow[]>('/api/workflows')) }, [])
  useEffect(() => {
    let active = true
    void api<Workflow[]>('/api/workflows').then((items) => { if (active) setWorkflows(items) })
      .catch((e: unknown) => { if (active) setError(message(e)) })
    return () => { active = false }
  }, [])
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  function loadGraph(graph: ProjectGraph) { setNodes(graph.nodes); setEdges(graph.edges); setSelectedId(null); setDeleted(null) }
  function newWorkflow() {
    if (saving) return
    if (dirty && !window.confirm('Discard unsaved changes?')) return
    revision.current++
    loadGraph(exampleGraph()); setWorkflow(null); setName('Untitled workflow'); setShared(false)
    setResult(null); setParents([]); setPage('editor'); setError(''); setNotice(''); setDirty(false)
  }
  function openWorkflow(item: Workflow) {
    if (saving) return
    if (dirty && !window.confirm('Discard unsaved changes?')) return
    revision.current++
    loadGraph(item.graph); setWorkflow(item); setName(item.name); setShared(item.shared)
    setResult(null); setParents([]); setPage('editor'); setError(''); setNotice(''); setDirty(false)
  }
  function updateSelected(data: CalcData) {
    setNodes((all) => all.map((node) => node.id === selectedId ? { ...node, data } : node))
    setResult(null); markDirty()
  }
  function openLoop() {
    if (!selected?.data.body) return
    setParents((all) => [...all, { graph: { nodes, edges }, loopId: selected.id, label: selected.data.label }])
    loadGraph(selected.data.body); setResult(null)
  }
  function leaveLoop() {
    const parent = parents[parents.length - 1]
    if (!parent) return
    const updated = parent.graph.nodes.map((node) => node.id === parent.loopId
      ? { ...node, data: { ...node.data, body: { nodes, edges } } } : node)
    setParents((all) => all.slice(0, -1))
    loadGraph({ nodes: updated, edges: parent.graph.edges })
    setSelectedId(parent.loopId)
  }
  function addState() {
    if (!selected?.data.body || !selected.data.states) return
    let index = selected.data.states.length + 1
    while (selected.data.states.some((s) => s.name === `state${index}`)) index++
    const name = `state${index}`
    const state = createNode('state', { x: 100, y: 160 + index * 120 })
    state.data.params.name = name
    const output = createNode('output', { x: 380, y: 160 + index * 120 })
    output.data.label = `Next ${name}`
    updateSelected({ ...selected.data, states: [...selected.data.states, { name, output: output.id }],
      body: { nodes: [...selected.data.body.nodes, state, output], edges: [...selected.data.body.edges, {
        id: crypto.randomUUID(), source: state.id, target: output.id, targetHandle: 'value',
      }] } })
  }
  function addNode(kind: Kind) {
    const position = kind === 'comment' || kind === 'frame'
      ? { x: kind === 'comment' ? 420 : 340, y: kind === 'comment' ? 300 : 100 }
      : { x: 140 + (nodes.length % 4) * 55, y: 100 + (nodes.length % 5) * 70 }
    const node = createNode(kind, position)
    setNodes((all) => [...all, node]); setSelectedId(node.id); setResult(null); markDirty()
  }
  function undoDelete() {
    if (!deleted) return
    setNodes((current) => [...current, ...deleted.nodes.map((node) => ({ ...node, selected: false }))])
    setEdges((current) => [...current, ...deleted.edges.map((edge) => ({ ...edge, selected: false }))])
    setSelectedId(null); setResult(null); markDirty()
  }
  const onConnect = useCallback((connection: Connection) => {
    setEdges((current) => addEdge(connection, current.filter((e) =>
      !(e.target === connection.target && e.targetHandle === connection.targetHandle))))
    setResult(null); markDirty()
  }, [setEdges, markDirty])
  async function save(copy = false) {
    setError(''); setNotice(''); setSaving(true)
    const savedRevision = revision.current
    try {
      const payload = { name: copy ? `${name} copy` : name, shared: copy ? false : shared, graph: { nodes, edges } }
      const existing = workflow && workflow.editable && !copy
      const saved = await api<Workflow>(existing ? `/api/workflows/${workflow.id}` : '/api/workflows', {
        method: existing ? 'PUT' : 'POST', body: JSON.stringify(payload),
      })
      setWorkflow(saved)
      if (revision.current === savedRevision) {
        setName(saved.name); setShared(saved.shared); setDirty(false)
      }
      await refresh()
      setNotice(revision.current === savedRevision ? 'Workflow saved.' : 'Saved snapshot; newer changes remain unsaved.')
    } catch (e) { showError(e) } finally { setSaving(false) }
  }
  function exportWorkflow(item: Workflow) {
    try {
      const blob = new Blob([serializeWorkflowFile(item)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = workflowFilename(item.name)
      anchor.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e) { showError(e) }
  }
  async function importWorkflow(file: File) {
    setError(''); setNotice('')
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('Workflow files must be 10 MB or smaller.')
      const imported = parseWorkflowFile(await file.text())
      const created = await api<Workflow>('/api/workflows', {
        method: 'POST',
        body: JSON.stringify({ name: imported.name, shared: false, graph: imported.graph }),
      })
      setWorkflows((current) => [created, ...current.filter((item) => item.id !== created.id)])
      setNotice(`Imported "${created.name}" as a private workflow.`)
    } catch (e) { showError(e) }
  }
  async function remove(item: Workflow) {
    if (saving) return
    if (!window.confirm(`Delete "${item.name}"?`)) return
    if (workflow?.id === item.id && dirty && !window.confirm('Discard unsaved changes to this workflow?')) return
    try {
      await api(`/api/workflows/${item.id}`, { method: 'DELETE' }); await refresh()
      if (workflow?.id === item.id) {
        revision.current++
        loadGraph(exampleGraph()); setWorkflow(null); setName('Untitled workflow'); setShared(false)
        setResult(null); setParents([]); setPage('editor'); setDirty(false)
      }
    }
    catch (e) { showError(e) }
  }
  async function run() {
    setBusy(true); setError(''); setNotice('')
    const runRevision = revision.current
    try {
      const output = await api<Simulation>('/api/simulate', { method: 'POST', body: JSON.stringify({
        graph: compileGraph({ nodes, edges }), samples, bins, seed: seed === '' ? null : Number(seed),
      }) })
      if (revision.current !== runRevision) {
        setNotice('The model changed while the simulation was running. Run it again to see current results.')
        return
      }
      setResult(output); setSeed(String(output.seed))
      window.setTimeout(() => document.getElementById('results')?.scrollIntoView({ behavior: 'smooth' }), 50)
    } catch (e) {
      if (revision.current !== runRevision) {
        setNotice('The model changed while the simulation was running. Run it again to see current results.')
      } else {
        setResult(null); showError(e)
      }
    } finally { setBusy(false) }
  }
  async function logout() {
    if (saving) return
    if (dirty && !window.confirm('Discard unsaved changes and sign out?')) return
    try { await api('/api/logout', { method: 'POST' }); onLogout() } catch (e) { showError(e) }
  }

  return <div className="app-shell">
    <header className="app-header"><div className="brand"><span className="brand-mark"><Activity size={19} /></span><span>in expectation</span></div>
      <nav><button className={page === 'editor' ? 'active' : ''} onClick={() => setPage('editor')}><WorkflowIcon size={16} /> Editor</button>
        <button className={page === 'workflows' ? 'active' : ''} onClick={() => { void refresh().catch(showError); setPage('workflows') }}>Workflows</button>
        {user.is_admin && <button className={page === 'users' ? 'active' : ''} onClick={() => setPage('users')}><Users size={16} /> Users</button>}</nav>
      <div className="header-account"><span>{user.username}</span><button aria-label="Sign out" onClick={() => void logout()}><LogOut size={17} /></button></div>
    </header>
    {error && <div role="alert" className="global-error">{error}<button onClick={() => setError('')}>Dismiss</button></div>}
    {notice && <div role="status" className="global-notice">{notice}<button onClick={() => setNotice('')}>Dismiss</button></div>}
    {page === 'users' && user.is_admin && <UsersPage user={user} onUserChange={(updated) => {
      onUserChange(updated)
      if (!updated.is_admin) setPage('editor')
    }} onSignedOut={onLogout} />}
    {page === 'workflows' && <main className="page-content"><div className="section-heading">
      <div><span className="eyebrow">YOUR LIBRARY</span><h1>Workflows</h1><p className="muted">Your models and workflows shared with you.</p></div>
      <div className="inline">
        <input ref={workflowFileInput} type="file" accept=".json,application/json" hidden onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void importWorkflow(file)
        }} />
        <Button variant="outline" onClick={() => workflowFileInput.current?.click()}><Upload size={16} /> Import workflow</Button>
        <Button onClick={newWorkflow}><Plus size={16} /> New workflow</Button>
      </div></div>
      <div className="workflow-list">{workflows.length === 0 && <p className="muted">No saved workflows yet.</p>}
        {workflows.map((item) => <article className="workflow-row" key={item.id}>
          <div><strong>{item.name}</strong><small>{item.editable ? 'Owned by you' : 'Shared with you'}{item.shared && item.editable ? ' · Shared' : ''}</small></div>
          <div className="inline"><Button variant="outline" size="sm" onClick={() => openWorkflow(item)}>Open</Button>
            <Button variant="outline" size="sm" onClick={() => exportWorkflow(item)}><Download size={14} /> Export</Button>
            {item.editable && <Button variant="outline" size="sm" onClick={() => void remove(item)}>Delete</Button>}</div>
        </article>)}</div>
    </main>}
    {page === 'editor' && <>
      <div className="editor-toolbar"><div className="workflow-title">
        <span className="eyebrow">{inside ? 'STEP GRAPH' : 'WORKFLOW EDITOR'}</span>
        {inside ? <strong>{parents.map((p) => p.label).join(' / ')}</strong> :
          <input aria-label="Workflow name" value={name} disabled={readOnly} onChange={(e) => { setName(e.target.value); markDirty() }} />}
        {dirty && <span className="unsaved">Unsaved changes</span>}
      </div>
        <div className="toolbar-actions">
          {!readOnly && <Button variant="outline" disabled={!deleted} onClick={undoDelete}><Undo2 size={16} /> Undo delete</Button>}
          {inside ? <Button variant="outline" onClick={leaveLoop}><ArrowLeft size={16} /> Back to parent</Button> : <>
            <label className="checkbox"><input type="checkbox" checked={shared} disabled={readOnly} onChange={(e) => { setShared(e.target.checked); markDirty() }} /> Shared</label>
            <Button variant="outline" disabled={saving} onClick={() => void save(true)}><Copy size={16} /> Make a copy</Button>
            {!readOnly && <Button variant="outline" disabled={saving} onClick={() => void save()}><Save size={16} /> Save</Button>}
          </>}
        </div></div>
      {readOnly && <div className="readonly-banner">Shared workflow · View and run only. Make a copy to edit.</div>}
      <div className="editor-layout">
        <aside className="palette"><div className="aside-heading"><span className="eyebrow">BUILD YOUR MODEL</span><h2>Nodes</h2><p>Choose a node to add it to the canvas.</p></div>
          {groups.map((group) => <div className="palette-group" key={group.title}><span>{group.title}</span>
            {group.kinds.filter((kind) => kind !== 'state' || inside).map((kind) => <button key={kind} disabled={readOnly} onClick={() => addNode(kind)}>
              <span className="palette-icon">+</span>{labels[kind]}</button>)}</div>)}
        </aside>
        <div className="canvas" onContextMenu={(event) => event.preventDefault()}>
          <ReactFlow nodes={canvasNodes} edges={edges} onNodesChange={readOnly ? undefined : (changes) => {
            onNodesChange(changes)
            if (changes.getByType('remove').length) setResult(null)
            const resizedAnnotations = changes.getByType('dimensions').filter((change) =>
              change.resizing === false && nodes.some((node) => node.id === change.id && isAnnotationKind(node.data.kind)))
            if (resizedAnnotations.length) {
              setNodes((all) => all.map((node) => {
                const resize = resizedAnnotations.find((change) => change.id === node.id)
                if (!resize?.dimensions || !isAnnotationKind(node.data.kind)) return node
                return { ...node, style: { ...node.style, ...resize.dimensions } }
              }))
              setResult(null)
            }
            if (changes.getByType('remove').length || changes.getByType('position').length || resizedAnnotations.length) markDirty()
          }}
            onEdgesChange={readOnly ? undefined : (changes) => {
              onEdgesChange(changes)
              if (changes.getByType('remove').length) { setResult(null); markDirty() }
            }} onConnect={readOnly ? undefined : onConnect}
            onDelete={readOnly ? undefined : (removed) => setDeleted(removed)}
            onNodeClick={(_, node) => setSelectedId(node.id)} onPaneClick={() => setSelectedId(null)}
            nodesDraggable={!readOnly} nodesConnectable={!readOnly} elementsSelectable
            panOnDrag={[0, 1]}
            nodeTypes={nodeTypes} fitView deleteKeyCode={readOnly ? null : ['Backspace', 'Delete']}>
            <Background gap={24} color="#dce6e5" /><Controls />
          </ReactFlow>
          <div className="canvas-hint">Drag to move · Shift + drag to select · Connect ports to build your model</div>
        </div>
        <aside className="inspector"><Inspector node={selected} readOnly={readOnly} onChange={updateSelected} onOpen={openLoop} onAddState={addState} /></aside>
      </div>
      {!inside && <div className="run-bar"><div><strong>Run simulation</strong><small>Explore possible outcomes of this model.</small></div>
        <label>Samples<Input aria-label="Samples" type="number" min="1" max="1000000" value={samples} onChange={(e) => setSamples(Number(e.target.value))} /></label>
        <label>Bins<Input aria-label="Bins" type="number" min="2" max="200" value={bins} onChange={(e) => setBins(Number(e.target.value))} /></label>
        <label>Seed<Input aria-label="Seed" type="number" min="0" placeholder="Random" value={seed} onChange={(e) => setSeed(e.target.value)} /></label>
        <Button disabled={busy} onClick={() => void run()}><Play size={16} /> {busy ? 'Running…' : 'Run simulation'}</Button>
      </div>}
      {result && !inside && <div id="results"><Results key={result.seed} result={result} nodes={nodes} /></div>}
    </>}
  </div>
}

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const checkSession = useCallback(() => {
    fetch('/api/me').then(async (response) => {
      if (response.ok) setUser(await response.json() as User)
      else if (response.status !== 401) throw new Error(`Session check failed (${response.status})`)
    }).catch((error: unknown) => setLoadError(message(error))).finally(() => setLoading(false))
  }, [])
  useEffect(() => { checkSession() }, [checkSession])
  if (loading) return <div className="loading">Loading workspace…</div>
  if (loadError) return <div className="loading"><div role="alert" className="error">{loadError}</div>
    <Button onClick={() => { setLoadError(''); setLoading(true); checkSession() }}>Retry</Button></div>
  return user ? <Workspace user={user} onLogout={() => setUser(null)} onUserChange={setUser} /> : <Login onLogin={setUser} />
}
