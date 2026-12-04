import type { Edge, Node } from '@xyflow/react'

export type Kind =
  | 'constant' | 'uniform' | 'normal' | 'exponential' | 'histogram'
  | 'add' | 'subtract' | 'multiply' | 'divide' | 'power'
  | 'lt' | 'lte' | 'gt' | 'gte' | 'eq' | 'and' | 'or' | 'not' | 'if'
  | 'output' | 'state' | 'loop' | 'loop_value' | 'iteration' | 'comment' | 'frame'

export type StateDefinition = { name: string; output: string }
export const nodeColors = ['teal', 'blue', 'purple', 'rose', 'orange', 'yellow'] as const
export type NodeColor = typeof nodeColors[number]
export type CalcData = {
  kind: Kind
  label: string
  params: Record<string, unknown>
  color?: NodeColor
  body?: ProjectGraph
  states?: StateDefinition[]
  readOnly?: boolean
}
export type CalcNode = Node<CalcData, 'calc'>
export type ProjectGraph = { nodes: CalcNode[]; edges: Edge[] }

export const labels: Record<Kind, string> = {
  constant: 'Constant', uniform: 'Uniform', normal: 'Normal',
  exponential: 'Exponential', histogram: 'Custom distribution',
  add: 'Add', subtract: 'Subtract', multiply: 'Multiply', divide: 'Divide',
  power: 'Power', lt: 'Less than', lte: 'Less or equal', gt: 'Greater than',
  gte: 'Greater or equal', eq: 'Equal', and: 'And', or: 'Or', not: 'Not',
  if: 'If / then / else', output: 'Output', state: 'Loop state',
  loop: 'Time loop', loop_value: 'Loop state result', iteration: 'Iteration number',
  comment: 'Comment', frame: 'Rectangle',
}

export const groups: { title: string; kinds: Kind[] }[] = [
  { title: 'INPUTS', kinds: ['constant', 'uniform', 'normal', 'exponential', 'histogram'] },
  { title: 'OPERATIONS', kinds: ['add', 'subtract', 'multiply', 'divide', 'power'] },
  { title: 'LOGIC', kinds: ['lt', 'lte', 'gt', 'gte', 'eq', 'and', 'or', 'not', 'if'] },
  { title: 'FLOW', kinds: ['loop', 'loop_value', 'state', 'iteration', 'output'] },
  { title: 'ANNOTATIONS', kinds: ['frame', 'comment'] },
]

export function isAnnotationKind(kind: Kind): boolean {
  return kind === 'comment' || kind === 'frame'
}

export function validInputCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 2 && value <= 10
}

export function ports(node: CalcNode): string[] {
  const kind = node.data.kind
  if (isAnnotationKind(kind)) return []
  if (kind === 'add' || kind === 'multiply') {
    const count = node.data.params.inputCount === undefined ? 2 : node.data.params.inputCount
    if (!validInputCount(count)) throw new Error(`Invalid input count on ${node.data.label}: expected an integer from 2 to 10`)
    return Array.from({ length: count }, (_, index) => String.fromCharCode(97 + index))
  }
  if (['subtract', 'divide', 'power', 'lt', 'lte', 'gt', 'gte', 'eq', 'and', 'or'].includes(kind)) return ['a', 'b']
  if (kind === 'if') return ['condition', 'then', 'else']
  if (kind === 'not' || kind === 'output') return ['value']
  if (kind === 'loop') return (node.data.states ?? []).map((s) => s.name)
  if (kind === 'loop_value') return ['loop']
  return []
}

export function createNode(kind: Kind, position = { x: 120, y: 120 }): CalcNode {
  const id = crypto.randomUUID()
  const params: Partial<Record<Kind, Record<string, unknown>>> = {
    constant: { value: 1 }, uniform: { min: 0, max: 1 },
    normal: { mean: 0, std: 1 }, exponential: { mean: 1 },
    histogram: { min: 0, max: 1, weights: [1, 1, 1, 1, 1] },
    state: { name: 'value' }, loop_value: { name: 'value' },
    loop: { steps: 10, result: 'value' },
    comment: { markdown: 'Write a note in **Markdown**.' },
  }
  const node: CalcNode = {
    id, type: 'calc', position,
    ...(kind === 'comment' ? { style: { width: 320, height: 190 } } : {}),
    ...(kind === 'frame' ? { style: { width: 460, height: 300 }, zIndex: -1 } : {}),
    data: { kind, label: labels[kind], params: params[kind] ?? {} },
  }
  if (kind === 'loop') {
    const state = createNode('state', { x: 100, y: 160 })
    const output = createNode('output', { x: 380, y: 160 })
    output.data.label = 'Next value'
    node.data.states = [{ name: 'value', output: output.id }]
    node.data.body = { nodes: [state, output], edges: [{
      id: crypto.randomUUID(), source: state.id, target: output.id, targetHandle: 'value',
    }] }
  }
  return node
}

export function exampleGraph(): ProjectGraph {
  const input = createNode('uniform', { x: 80, y: 140 })
  input.data.label = 'Uncertain input'
  input.data.params = { min: 1, max: 3 }
  const scale = createNode('constant', { x: 80, y: 300 })
  scale.data.label = 'Multiplier'
  scale.data.params = { value: 10 }
  const multiply = createNode('multiply', { x: 390, y: 180 })
  const output = createNode('output', { x: 700, y: 180 })
  output.data.label = 'Result'
  return { nodes: [input, scale, multiply, output], edges: [
    { id: crypto.randomUUID(), source: input.id, target: multiply.id, targetHandle: 'a' },
    { id: crypto.randomUUID(), source: scale.id, target: multiply.id, targetHandle: 'b' },
    { id: crypto.randomUUID(), source: multiply.id, target: output.id, targetHandle: 'value' },
  ] }
}

export function copySelectedGraph(graph: ProjectGraph): ProjectGraph {
  const nodes = graph.nodes.filter((node) => node.selected)
  const ids = new Set(nodes.map((node) => node.id))
  return structuredClone({
    nodes,
    edges: graph.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target)),
  })
}

export function duplicateGraph(graph: ProjectGraph, offset = 0): ProjectGraph {
  function clone(source: ProjectGraph, positionOffset: number, selectNodes: boolean): {
    graph: ProjectGraph; ids: Map<string, string>
  } {
    const ids = new Map(source.nodes.map((node) => [node.id, crypto.randomUUID()]))
    const nodes = source.nodes.map((original) => {
      const node = structuredClone(original)
      const id = ids.get(node.id)
      if (!id) throw new Error(`Missing copied node: ${node.id}`)
      node.id = id
      node.selected = selectNodes
      node.dragging = false
      node.position = { x: node.position.x + positionOffset, y: node.position.y + positionOffset }
      if (node.data.kind === 'loop' && node.data.body) {
        const body = clone(node.data.body, 0, false)
        node.data.body = body.graph
        if (node.data.states) {
          node.data.states = node.data.states.map((state) => {
            let output = body.ids.get(state.output)
            if (!output) {
              output = crypto.randomUUID()
              body.ids.set(state.output, output)
            }
            return { ...state, output }
          })
        }
      }
      return node
    })
    const edges = source.edges.map((edge) => {
      const sourceId = ids.get(edge.source)
      const targetId = ids.get(edge.target)
      if (!sourceId || !targetId) throw new Error(`Invalid copied connection: ${edge.id}`)
      return { ...structuredClone(edge), id: crypto.randomUUID(), source: sourceId, target: targetId, selected: false }
    })
    return { graph: { nodes, edges }, ids }
  }
  return clone(graph, offset, true).graph
}

export function compileGraph(graph: ProjectGraph): { nodes: unknown[] } {
  return {
    nodes: graph.nodes.filter((node) => !isAnnotationKind(node.data.kind)).map((node) => {
      const inputs: Record<string, string> = {}
      for (const edge of graph.edges.filter((e) => e.target === node.id)) {
        if (!edge.targetHandle) throw new Error(`Missing input port on ${node.data.label}`)
        if (inputs[edge.targetHandle]) throw new Error(`Input ${edge.targetHandle} has multiple connections`)
        inputs[edge.targetHandle] = edge.source
      }
      const data: Record<string, unknown> = { ...node.data.params, _label: node.data.label }
      if (node.data.kind === 'loop') {
        if (!node.data.body || !node.data.states) throw new Error('Loop has no body or states')
        data.body = compileGraph(node.data.body)
        data.states = node.data.states
      }
      return { id: node.id, type: node.data.kind, data, inputs }
    }),
  }
}
