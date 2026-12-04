import { describe, expect, it } from 'vitest'
import { createNode, exampleGraph } from './graph'
import { parseWorkflowFile, serializeWorkflowFile, workflowFilename } from './workflowFile'

describe('workflow file format', () => {
  it('round-trips a versioned workflow file', () => {
    const workflow = { name: 'Retirement model', graph: exampleGraph() }
    const serialized = serializeWorkflowFile(workflow)
    const file = JSON.parse(serialized)

    expect(file).toMatchObject({
      format: 'in-expectation/workflow',
      version: 1,
      workflow: { name: workflow.name },
    })
    expect(parseWorkflowFile(serialized)).toEqual(workflow)
  })

  it('round-trips nested time-loop graphs', () => {
    const workflow = { name: 'Time model', graph: { nodes: [createNode('loop')], edges: [] } }

    expect(parseWorkflowFile(serializeWorkflowFile(workflow))).toEqual(workflow)
  })

  it('preserves node colors in exported workflows', () => {
    const graph = exampleGraph()
    graph.nodes[0].data.color = 'purple'
    const workflow = { name: 'Colored model', graph }
    expect(parseWorkflowFile(serializeWorkflowFile(workflow)).graph.nodes[0].data.color).toBe('purple')
  })

  it('rejects invalid JSON, unsupported versions, and malformed graphs', () => {
    expect(() => parseWorkflowFile('{')).toThrow('not valid JSON')
    expect(() => parseWorkflowFile(JSON.stringify({
      format: 'in-expectation/workflow', version: 2, workflow: {},
    }))).toThrow('version 2 is not supported')
    expect(() => parseWorkflowFile(JSON.stringify({
      format: 'in-expectation/workflow', version: 1,
      workflow: { name: 'Broken', graph: { nodes: [], edges: [{ id: 'edge', source: 'missing', target: 'missing', targetHandle: 'value' }] } },
    }))).toThrow('invalid or unsupported graph')
  })

  it('creates a safe JSON filename', () => {
    expect(workflowFilename('Retirement / Plan?')).toBe('Retirement - Plan-.json')
    expect(workflowFilename('CON')).toBe('_CON.json')
  })
})
