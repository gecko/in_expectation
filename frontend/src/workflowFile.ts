import { labels, validInputCount, type CalcNode, type Kind, type ProjectGraph, type StateDefinition } from './graph'

const workflowFileFormat = 'in-expectation/workflow'
const workflowFileVersion = 1

type WorkflowFileContent = { name: string; graph: ProjectGraph }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isKind(value: unknown): value is Kind {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(labels, value)
}

function isStateDefinition(value: unknown): value is StateDefinition {
  return isRecord(value) && typeof value.name === 'string' && typeof value.output === 'string'
}

function isCalcNode(value: unknown, depth: number): value is CalcNode {
  if (!isRecord(value) || typeof value.id !== 'string' || value.type !== 'calc' || !isRecord(value.position)) return false
  if (!Number.isFinite(value.position.x) || !Number.isFinite(value.position.y) || !isRecord(value.data)) return false
  if (!isKind(value.data.kind) || typeof value.data.label !== 'string' || !isRecord(value.data.params)) return false
  if ((value.data.kind === 'add' || value.data.kind === 'multiply')
    && value.data.params.inputCount !== undefined && !validInputCount(value.data.params.inputCount)) return false
  if (value.data.kind !== 'loop') return true

  const body = value.data.body
  const states = value.data.states
  if (!Array.isArray(states) || states.length === 0 || !states.every(isStateDefinition) || !isProjectGraph(body, depth + 1)) return false
  const bodyNodeIds = new Set(body.nodes.map((node) => node.id))
  const stateNames = new Set(states.map((state) => state.name))
  return stateNames.size === states.length
    && states.every((state) => bodyNodeIds.has(state.output))
    && typeof value.data.params.result === 'string'
    && stateNames.has(value.data.params.result)
}

function isProjectGraph(value: unknown, depth = 0): value is ProjectGraph {
  if (depth > 20 || !isRecord(value) || !Array.isArray(value.nodes) || !Array.isArray(value.edges)) return false
  const nodeIds = new Set<string>()
  for (const node of value.nodes) {
    if (!isCalcNode(node, depth) || nodeIds.has(node.id)) return false
    nodeIds.add(node.id)
  }
  const edgeIds = new Set<string>()
  for (const edge of value.edges) {
    if (!isRecord(edge) || typeof edge.id !== 'string' || edgeIds.has(edge.id)
      || typeof edge.source !== 'string' || typeof edge.target !== 'string'
      || typeof edge.targetHandle !== 'string' || !nodeIds.has(edge.source) || !nodeIds.has(edge.target)) return false
    edgeIds.add(edge.id)
  }
  return true
}

export function serializeWorkflowFile(workflow: WorkflowFileContent): string {
  return `${JSON.stringify({
    format: workflowFileFormat,
    version: workflowFileVersion,
    exportedAt: new Date().toISOString(),
    workflow: { name: workflow.name, graph: workflow.graph },
  }, null, 2)}\n`
}

export function parseWorkflowFile(contents: string): WorkflowFileContent {
  let value: unknown
  try {
    value = JSON.parse(contents)
  } catch {
    throw new Error('The selected file is not valid JSON.')
  }
  if (!isRecord(value) || value.format !== workflowFileFormat) {
    throw new Error('This is not an In Expectation workflow file.')
  }
  if (value.version !== workflowFileVersion) {
    throw new Error(`Workflow file version ${String(value.version)} is not supported.`)
  }
  if (!isRecord(value.workflow) || typeof value.workflow.name !== 'string'
    || value.workflow.name.trim().length === 0 || value.workflow.name.length > 200) {
    throw new Error('The workflow file must contain a name of 1 to 200 characters.')
  }
  if (!isProjectGraph(value.workflow.graph)) {
    throw new Error('The workflow file contains an invalid or unsupported graph.')
  }
  return { name: value.workflow.name.trim(), graph: value.workflow.graph }
}

export function workflowFilename(name: string): string {
  const sanitized = name.trim().replace(/[<>:"/\\|?*]/g, '-')
    .split('').map((character) => character.charCodeAt(0) < 32 ? '-' : character).join('')
    .replace(/[. ]+$/g, '')
  const base = sanitized || 'workflow'
  const safeBase = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(base) ? `_${base}` : base
  return `${safeBase}.json`
}
