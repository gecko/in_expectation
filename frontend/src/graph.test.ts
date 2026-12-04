import { describe, expect, it } from 'vitest'
import { compileGraph, createNode, exampleGraph, ports } from './graph'
import { NodeGlyph } from './NodeGlyph'

describe('workflow compilation', () => {
  it('connects each named input to the source node', () => {
    const graph = exampleGraph()
    const compiled = compileGraph(graph) as { nodes: { id: string; type: string; inputs: Record<string, string> }[] }
    const multiply = compiled.nodes.find((node) => node.type === 'multiply')
    expect(multiply?.inputs.a).toBe(graph.nodes[0].id)
    expect(multiply?.inputs.b).toBe(graph.nodes[1].id)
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
