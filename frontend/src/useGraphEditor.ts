import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { addEdge, NodeChangeset, useEdgesState, useNodesState, type Connection, type Edge, type OnEdgesChange, type OnNodesChange } from '@xyflow/react'
import { errorMessage } from './api'
import { copySelectedGraph, createNode, duplicateGraph, exampleGraph, isAnnotationKind, ports, type CalcData, type CalcNode, type Kind, type ProjectGraph } from './graph'

type Parent = { graph: ProjectGraph; loopId: string; label: string }

export function useGraphEditor({ readOnly, active, clearResult, setError, setNotice }: {
  readOnly: boolean; active: boolean; clearResult: () => void
  setError: Dispatch<SetStateAction<string>>; setNotice: Dispatch<SetStateAction<string>>
}) {
  const initial = exampleGraph()
  const [nodes, setNodes, applyNodeChanges] = useNodesState<CalcNode>(initial.nodes)
  const [edges, setEdges, applyEdgeChanges] = useEdgesState<Edge>(initial.edges)
  const [parents, setParents] = useState<Parent[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const revision = useRef(0)
  const [deleted, setDeleted] = useState<ProjectGraph | null>(null)
  const [clipboard, setClipboard] = useState<ProjectGraph | null>(null)
  const pasteCount = useRef(0)
  const selected = nodes.find((node) => node.id === selectedId)
  const inside = parents.length > 0
  const hasSelection = nodes.some((node) => node.selected)
  const canvasNodes = readOnly
    ? nodes.map((node) => node.data.kind === 'comment'
      ? { ...node, data: { ...node.data, readOnly: true } }
      : node)
    : nodes

  const markDirty = useCallback(() => { revision.current++; setDirty(true); setDeleted(null) }, [])
  const getRevision = useCallback(() => revision.current, [])
  function markSaved(savedRevision: number): boolean {
    if (revision.current !== savedRevision) return false
    setDirty(false)
    return true
  }
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  function loadGraph(graph: ProjectGraph) { setNodes(graph.nodes); setEdges(graph.edges); setSelectedId(null); setDeleted(null) }
  function updateSelected(data: CalcData) {
    setNodes((all) => all.map((node) => node.id === selectedId ? { ...node, data } : node))
    clearResult(); markDirty()
  }
  function changeInputCount(count: number) {
    if (!selected) return
    const updated = { ...selected, data: { ...selected.data, params: { ...selected.data.params, inputCount: count } } }
    const remaining = new Set(ports(updated))
    const removed = edges.filter((edge) => edge.target === selected.id && edge.targetHandle && !remaining.has(edge.targetHandle))
    if (removed.length && !window.confirm(`Remove ${removed.length} connection(s) from the removed inputs?`)) return
    if (removed.length) {
      const removedIds = new Set(removed.map((edge) => edge.id))
      setEdges((current) => current.filter((edge) => !removedIds.has(edge.id)))
    }
    updateSelected(updated.data)
  }
  function openLoop(node: CalcNode | undefined) {
    if (node?.data.kind !== 'loop' || !node.data.body) return
    setParents((all) => [...all, { graph: { nodes, edges }, loopId: node.id, label: node.data.label }])
    loadGraph(node.data.body); clearResult()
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
  function renameState(index: number, draft: string): string | undefined {
    if (!selected?.data.states) return 'Select a time loop.'
    const name = draft.trim()
    const state = selected.data.states[index]
    if (!state) return 'State no longer exists.'
    if (!name) return 'State name cannot be empty.'
    if (selected.data.states.some((item, i) => i !== index && item.name === name)) return 'State names must be unique.'
    if (name === state.name) return
    setEdges((current) => current.map((edge) =>
      edge.target === selected.id && edge.targetHandle === state.name ? { ...edge, targetHandle: name } : edge))
    updateSelected({
      ...selected.data,
      states: selected.data.states.map((item, i) => i === index ? { ...item, name } : item),
      params: selected.data.params.result === state.name ? { ...selected.data.params, result: name } : selected.data.params,
    })
  }
  function addNode(kind: Kind) {
    const position = kind === 'comment' || kind === 'frame'
      ? { x: kind === 'comment' ? 420 : 340, y: kind === 'comment' ? 300 : 100 }
      : { x: 140 + (nodes.length % 4) * 55, y: 100 + (nodes.length % 5) * 70 }
    const node = createNode(kind, position)
    setNodes((all) => [...all, node]); setSelectedId(node.id); clearResult(); markDirty()
  }
  function undoDelete() {
    if (!deleted) return
    setNodes((current) => [...current, ...deleted.nodes.map((node) => ({ ...node, selected: false }))])
    setEdges((current) => [...current, ...deleted.edges.map((edge) => ({ ...edge, selected: false }))])
    setSelectedId(null); clearResult(); markDirty()
  }
  const copyNodes = useCallback(() => {
    const copy = copySelectedGraph({ nodes, edges })
    if (copy.nodes.length === 0) return
    setClipboard(copy); pasteCount.current = 0
    setNotice(`Copied ${copy.nodes.length} node(s).`)
  }, [nodes, edges, setNotice])
  const pasteNodes = useCallback(() => {
    if (!clipboard || readOnly) return
    try {
      const pasted = duplicateGraph(clipboard, 40 * (pasteCount.current + 1))
      pasteCount.current++
      setNodes((current) => [...current.map((node) => ({ ...node, selected: false })), ...pasted.nodes])
      setEdges((current) => [...current.map((edge) => ({ ...edge, selected: false })), ...pasted.edges])
      setSelectedId(pasted.nodes.length === 1 ? pasted.nodes[0].id : null)
      clearResult(); markDirty(); setNotice(`Pasted ${pasted.nodes.length} node(s).`)
    } catch (e) { setError(errorMessage(e)) }
  }, [clipboard, readOnly, setNodes, setEdges, clearResult, markDirty, setNotice, setError])
  useEffect(() => {
    if (!active) return
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return
      const target = event.target
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return
      if (window.getSelection()?.toString()) return
      if (event.key.toLowerCase() === 'c' && hasSelection) {
        event.preventDefault(); copyNodes()
      } else if (event.key.toLowerCase() === 'v' && clipboard && !readOnly) {
        event.preventDefault(); pasteNodes()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active, clipboard, hasSelection, readOnly, copyNodes, pasteNodes])
  const onConnect = useCallback((connection: Connection) => {
    setEdges((current) => addEdge(connection, current.filter((e) =>
      !(e.target === connection.target && e.targetHandle === connection.targetHandle))))
    clearResult(); markDirty()
  }, [setEdges, clearResult, markDirty])
  const onNodesChange: OnNodesChange<CalcNode> = (changes) => {
    if (readOnly) {
      applyNodeChanges(new NodeChangeset([...changes.getByType('select'), ...changes.getByType('dimensions')]))
      return
    }
    applyNodeChanges(changes)
    if (changes.getByType('remove').length) clearResult()
    const resizedAnnotations = changes.getByType('dimensions').filter((change) =>
      change.resizing === false && nodes.some((node) => node.id === change.id && isAnnotationKind(node.data.kind)))
    if (resizedAnnotations.length) {
      setNodes((all) => all.map((node) => {
        const resize = resizedAnnotations.find((change) => change.id === node.id)
        if (!resize?.dimensions || !isAnnotationKind(node.data.kind)) return node
        return { ...node, style: { ...node.style, ...resize.dimensions } }
      }))
      clearResult()
    }
    if (changes.getByType('remove').length || changes.getByType('position').length || resizedAnnotations.length) markDirty()
  }
  const onEdgesChange: OnEdgesChange<Edge> = (changes) => {
    applyEdgeChanges(changes)
    if (changes.getByType('remove').length) { clearResult(); markDirty() }
  }
  function resetGraph(graph: ProjectGraph) {
    revision.current++
    loadGraph(graph); setParents([]); clearResult(); setDirty(false)
  }
  return {
    nodes, onNodesChange, edges, onEdgesChange, parents, selected, setSelectedId,
    inside, hasSelection, canvasNodes, dirty, getRevision, deleted, setDeleted, clipboard,
    markDirty, markSaved, resetGraph, updateSelected, changeInputCount, openLoop, leaveLoop, addState, renameState,
    addNode, undoDelete, copyNodes, pasteNodes, onConnect,
  }
}
