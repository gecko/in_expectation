import { describe, expect, it } from 'vitest'
import { compileGraph, copySelectedGraph, createNode, duplicateGraph, exampleGraph, ports } from './graph'
import { NodeGlyph } from './NodeGlyph'

describe('workflow compilation', () => {
  it('connects each named input to the source node', () => {
    const graph = exampleGraph()
    const compiled = compileGraph(graph) as { nodes: { id: string; type: string; inputs: Record<string, string> }[] }
    const multiply = compiled.nodes.find((node) => node.type === 'multiply')
    expect(multiply?.inputs.a).toBe(graph.nodes[0].id)
    expect(multiply?.inputs.b).toBe(graph.nodes[1].id)
  })

  it('copies selected nodes and internal connections with independent ids', () => {
    const graph = exampleGraph()
    graph.nodes[0].selected = true
    graph.nodes[2].selected = true
    const selection = copySelectedGraph(graph)
    expect(selection.nodes).toHaveLength(2)
    expect(selection.edges).toHaveLength(1)
    const copy = duplicateGraph(selection, 40)
    expect(copy.nodes.map((node) => node.id)).not.toContain(graph.nodes[0].id)
    expect(copy.nodes[0].position.x).toBe(graph.nodes[0].position.x + 40)
    expect(copy.edges[0]).toMatchObject({ source: copy.nodes[0].id, target: copy.nodes[1].id, targetHandle: 'a' })
    expect(copy.edges[0].id).not.toBe(selection.edges[0].id)
    copy.nodes[0].data.label = 'Changed'
    expect(graph.nodes[0].data.label).toBe('Uncertain input')
  })

  it('copies time-loop bodies and remaps their state output references', () => {
    const loop = createNode('loop')
    const nested = createNode('loop')
    loop.data.body?.nodes.push(nested)
    const copy = duplicateGraph({ nodes: [loop], edges: [] }).nodes[0]
    expect(copy.id).not.toBe(loop.id)
    expect(copy.data.body?.nodes.map((node) => node.id)).not.toContain(loop.data.states?.[0].output)
    expect(copy.data.body?.nodes.some((node) => node.id === copy.data.states?.[0].output)).toBe(true)
    const body = copy.data.body
    expect(body?.edges[0].source).toBe(body?.nodes[0].id)
    expect(body?.edges[0].target).toBe(body?.nodes[1].id)
    const nestedCopy = body?.nodes[2]
    expect(nestedCopy?.id).not.toBe(nested.id)
    expect(nestedCopy?.data.states?.[0].output).not.toBe(nested.data.states?.[0].output)
    expect(nestedCopy?.data.body?.nodes.some((node) => node.id === nestedCopy.data.states?.[0].output)).toBe(true)
    expect(duplicateGraph({ nodes: [loop], edges: [] }).nodes[0].id).not.toBe(copy.id)
    expect(() => compileGraph({ nodes: [copy], edges: [] })).not.toThrow()
  })

  it('copies an incomplete loop without linking its missing state output to the original', () => {
    const loop = createNode('loop')
    loop.data.body = { nodes: [], edges: [] }
    const copy = duplicateGraph({ nodes: [loop], edges: [] }).nodes[0]
    expect(copy.data.states?.[0].output).not.toBe(loop.data.states?.[0].output)
    expect(copy.data.body?.nodes).toHaveLength(0)
  })

  it('preserves legacy ports and compiles configurable inputs', () => {
    const add = createNode('add')
    expect(ports(add)).toEqual(['a', 'b'])
    add.data.params.inputCount = 10
    expect(ports(add)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'])
    const input = createNode('constant')
    const compiled = compileGraph({ nodes: [input, add], edges: [
      { id: 'edge', source: input.id, target: add.id, targetHandle: 'j' },
    ] }) as { nodes: { id: string; data: { inputCount?: number }; inputs: Record<string, string> }[] }
    expect(compiled.nodes.find((node) => node.id === add.id)).toMatchObject({
      data: { inputCount: 10 }, inputs: { j: input.id },
    })
    add.data.params.inputCount = 11
    expect(() => ports(add)).toThrow('Invalid input count')
  })

  it('compiles a loop body with its state definitions', () => {
    const loop = createNode('loop')
    const compiled = compileGraph({ nodes: [loop], edges: [] }) as {
      nodes: { data: { states: { name: string; output: string }[]; body: { nodes: { id: string }[] } } }[]
    }
    const data = compiled.nodes[0].data
    expect(data.states[0].name).toBe('value')
    expect(data.body.nodes.some((node) => node.id === data.states[0].output)).toBe(true)
  })

  it('compiles the iteration number as a no-input node', () => {
    const iteration = createNode('iteration')
    const compiled = compileGraph({ nodes: [iteration], edges: [] }) as {
      nodes: { id: string; type: string; inputs: Record<string, string> }[]
    }
    expect(compiled.nodes).toEqual([{
      id: iteration.id, type: 'iteration', data: { _label: 'Iteration number' }, inputs: {},
    }])
  })

  it('creates resizable annotation nodes without graph connections or simulation output', () => {
    const comment = createNode('comment')
    const frame = createNode('frame')
    expect(ports(comment)).toEqual([])
    expect(comment.style).toEqual({ width: 320, height: 190 })
    expect(comment.data.params.markdown).toBe('Write a note in **Markdown**.')
    expect(ports(frame)).toEqual([])
    expect(frame.style).toEqual({ width: 460, height: 300 })
    expect(frame.zIndex).toBe(-1)
    expect(compileGraph({ nodes: [comment, frame], edges: [] }).nodes).toEqual([])
  })

  it('rejects multiple connections to the same input', () => {
    const graph = exampleGraph()
    graph.edges.push({ ...graph.edges[0], id: 'duplicate' })
    expect(() => compileGraph(graph)).toThrow('multiple connections')
  })

  it('uses distribution curves and operation symbols as node hints', () => {
    const distribution = NodeGlyph({ kind: 'normal' })
    const operation = NodeGlyph({ kind: 'multiply' })
    expect(distribution.type).toBe('svg')
    expect(operation.props.children).toBe('×')
  })
})
