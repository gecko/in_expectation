import { useRef, useState } from 'react'
import { Background, Controls, ReactFlow } from '@xyflow/react'
import { Activity, ArrowLeft, ClipboardPaste, Copy, Download, LogOut, Moon, Play, Plus, Save, Sun, Undo2, Upload, Users, Workflow as WorkflowIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api, errorMessage, type User, type Workflow } from './api'
import { exampleGraph, groups, labels } from './graph'
import { Inspector } from './Inspector'
import { NodeCard } from './NodeCard'
import { Results } from './Results'
import { UsersPage } from './UsersPage'
import { useSimulation } from './useSimulation'
import { useGraphEditor } from './useGraphEditor'
import { useWorkflowLibrary } from './useWorkflowLibrary'

const nodeTypes = { calc: NodeCard }
type Page = 'editor' | 'workflows' | 'users'

export function Workspace({ user, onLogout, onUserChange, dark, onToggleTheme }: {
  user: User; onLogout: () => void; onUserChange: (user: User) => void; dark: boolean; onToggleTheme: () => void
}) {
  const [page, setPage] = useState<Page>('editor')
  const [workflow, setWorkflow] = useState<Workflow | null>(null)
  const [name, setName] = useState('Untitled workflow')
  const [shared, setShared] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const { workflows, refresh, importWorkflow, exportWorkflow, deleteWorkflow } = useWorkflowLibrary(setError, setNotice)
  const { samples, setSamples, bins, setBins, seed, setSeed, result, clearResult, busy, run } =
    useSimulation(setError, setNotice)
  const readOnly = workflow !== null && !workflow.editable
  const {
    nodes, onNodesChange, edges, onEdgesChange, parents, selected, setSelectedId,
    inside, hasSelection, canvasNodes, dirty, getRevision, deleted, setDeleted, clipboard,
    markDirty, markSaved, resetGraph, updateSelected, changeInputCount, openLoop, leaveLoop, addState, renameState,
    addNode, undoDelete, copyNodes, pasteNodes, onConnect,
  } = useGraphEditor({ readOnly, active: page === 'editor', clearResult, setError, setNotice })
  const workflowFileInput = useRef<HTMLInputElement>(null)
  const showError = (e: unknown) => setError(errorMessage(e))
  function newWorkflow() {
    if (saving) return
    if (dirty && !window.confirm('Discard unsaved changes?')) return
    resetGraph(exampleGraph()); setWorkflow(null); setName('Untitled workflow'); setShared(false)
    setPage('editor'); setError(''); setNotice('')
  }
  function openWorkflow(item: Workflow) {
    if (saving) return
    if (dirty && !window.confirm('Discard unsaved changes?')) return
    resetGraph(item.graph); setWorkflow(item); setName(item.name); setShared(item.shared)
    setPage('editor'); setError(''); setNotice('')
  }
  async function save(copy = false) {
    setError(''); setNotice(''); setSaving(true)
    const savedRevision = getRevision()
    try {
      const payload = { name: copy ? `${name} copy` : name, shared: copy ? false : shared, graph: { nodes, edges } }
      const existing = workflow && workflow.editable && !copy
      const saved = await api<Workflow>(existing ? `/api/workflows/${workflow.id}` : '/api/workflows', {
        method: existing ? 'PUT' : 'POST', body: JSON.stringify(payload),
      })
      setWorkflow(saved)
      if (markSaved(savedRevision)) {
        setName(saved.name); setShared(saved.shared)
      }
      await refresh()
      setNotice(getRevision() === savedRevision ? 'Workflow saved.' : 'Saved snapshot; newer changes remain unsaved.')
    } catch (e) { showError(e) } finally { setSaving(false) }
  }
  async function remove(item: Workflow) {
    if (saving) return
    if (!window.confirm(`Delete "${item.name}"?`)) return
    if (workflow?.id === item.id && dirty && !window.confirm('Discard unsaved changes to this workflow?')) return
    try {
      await deleteWorkflow(item.id)
      if (workflow?.id === item.id) {
        resetGraph(exampleGraph()); setWorkflow(null); setName('Untitled workflow'); setShared(false)
        setPage('editor')
      }
    }
    catch (e) { showError(e) }
  }
  async function logout() {
    if (saving) return
    if (dirty && !window.confirm('Discard unsaved changes and sign out?')) return
    try { await api('/api/logout', { method: 'POST' }); onLogout() } catch (e) { showError(e) }
  }

  return <div className="app-shell">
    <div className="sticky-navigation">
    <header className="app-header"><div className="brand"><span className="brand-mark"><Activity size={19} /></span><span>in expectation</span></div>
      <nav><button className={page === 'editor' ? 'active' : ''} onClick={() => setPage('editor')}><WorkflowIcon size={16} /> Editor</button>
        <button className={page === 'workflows' ? 'active' : ''} onClick={() => { void refresh().catch(showError); setPage('workflows') }}>Workflows</button>
        {user.is_admin && <button className={page === 'users' ? 'active' : ''} onClick={() => setPage('users')}><Users size={16} /> Users</button>}</nav>
      <div className="header-account"><button className="theme-toggle" onClick={onToggleTheme}
        aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'} title={dark ? 'Switch to light theme' : 'Switch to dark theme'}>
        {dark ? <Sun size={17} /> : <Moon size={17} />}
      </button><span>{user.username}</span><button aria-label="Sign out" onClick={() => void logout()}><LogOut size={17} /></button></div>
    </header>
    {page === 'editor' && <div className="editor-toolbar"><div className="workflow-title">
      <span className="eyebrow">{inside ? 'STEP GRAPH' : 'WORKFLOW EDITOR'}</span>
      {inside ? <strong>{parents.map((p) => p.label).join(' / ')}</strong> :
        <input aria-label="Workflow name" value={name} disabled={readOnly} onChange={(e) => { setName(e.target.value); markDirty() }} />}
      {dirty && <span className="unsaved">Unsaved changes</span>}
    </div>
      <div className="toolbar-actions">
        {!readOnly && <Button variant="outline" disabled={!deleted} onClick={undoDelete}><Undo2 size={16} /> <span>Undo <strong>one single</strong> delete</span></Button>}
        {inside ? <Button variant="outline" onClick={leaveLoop}><ArrowLeft size={16} /> Back to parent</Button> : <>
          <label className="checkbox"><input type="checkbox" checked={shared} disabled={readOnly} onChange={(e) => { setShared(e.target.checked); markDirty() }} /> Shared</label>
          <Button variant="outline" disabled={saving} onClick={() => void save(true)}><Copy size={16} /> Make a workflow copy</Button>
          {!readOnly && <Button variant="outline" disabled={saving} onClick={() => void save()}><Save size={16} /> Save</Button>}
        </>}
      </div></div>}
    {error && <div role="alert" className="global-error">{error}<button onClick={() => setError('')}>Dismiss</button></div>}
    {notice && <div role="status" className="global-notice">{notice}<button onClick={() => setNotice('')}>Dismiss</button></div>}
    </div>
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
      {readOnly && <div className="readonly-banner">Shared workflow · View and run only. Make a workflow copy to edit.</div>}
      <div className="editor-layout">
        <aside className="palette"><div className="aside-heading"><span className="eyebrow">BUILD YOUR MODEL</span><h2>Nodes</h2><p>Choose a node to add it to the canvas.</p></div>
          {groups.map((group) => <div className="palette-group" key={group.title}><span>{group.title}</span>
            {group.kinds.filter((kind) => kind !== 'state' || inside).map((kind) => <button key={kind} disabled={readOnly} onClick={() => addNode(kind)}>
              <span className="palette-icon">+</span>{labels[kind]}</button>)}</div>)}
        </aside>
        <div className="canvas" onContextMenu={(event) => event.preventDefault()}>
          <ReactFlow nodes={canvasNodes} edges={edges} onNodesChange={onNodesChange}
            onEdgesChange={readOnly ? undefined : onEdgesChange} onConnect={readOnly ? undefined : onConnect}
            onDelete={readOnly ? undefined : (removed) => setDeleted(removed)}
            onNodeClick={(_, node) => setSelectedId(node.id)} onPaneClick={() => setSelectedId(null)}
            onNodeDoubleClick={(event, node) => {
              if (node.data.kind === 'loop') { event.stopPropagation(); openLoop(node) }
            }}
            nodesDraggable={!readOnly} nodesConnectable={!readOnly} elementsSelectable
            panOnDrag={[0, 1]} multiSelectionKeyCode="Shift"
            nodeTypes={nodeTypes} forceColorMode={dark ? 'dark' : 'light'} fitView deleteKeyCode={readOnly ? null : ['Backspace', 'Delete']}>
            <Background gap={24} color={dark ? '#3a506b' : '#b2c8d6'} /><Controls />
          </ReactFlow>
          <div className="canvas-clipboard">
            <Button variant="outline" size="sm" disabled={!hasSelection} onClick={copyNodes} title="Copy selected nodes (Ctrl+C)"><Copy size={14} /> Copy nodes</Button>
            <Button variant="outline" size="sm" disabled={!clipboard || readOnly} onClick={pasteNodes} title="Paste nodes (Ctrl+V)"><ClipboardPaste size={14} /> Paste nodes</Button>
          </div>
          <div className="canvas-hint">Drag to move · Shift + drag to select · Connect ports to build your model</div>
        </div>
        <aside className="inspector"><Inspector node={selected} readOnly={readOnly} onChange={updateSelected} onInputCountChange={changeInputCount} onOpen={() => openLoop(selected)} onAddState={addState} onRenameState={renameState} /></aside>
      </div>
      {!inside && <div className="run-bar"><div><strong>Run simulation</strong><small>Explore possible outcomes of this model.</small></div>
        <label>Samples<Input aria-label="Samples" type="number" min="1" max="1000000" value={samples} onChange={(e) => setSamples(Number(e.target.value))} /></label>
        <label>Bins<Input aria-label="Bins" type="number" min="2" max="200" value={bins} onChange={(e) => setBins(Number(e.target.value))} /></label>
        <label>Seed<Input aria-label="Seed" type="number" min="0" placeholder="Random" value={seed} onChange={(e) => setSeed(e.target.value)} /></label>
        <Button disabled={busy} onClick={() => void run({ nodes, edges }, getRevision)}><Play size={16} /> {busy ? 'Running…' : 'Run simulation'}</Button>
      </div>}
      {result && !inside && <div id="results"><Results key={result.seed} result={result} nodes={nodes} /></div>}
    </>}
  </div>
}

