import type { Kind } from './graph'

const marks: Partial<Record<Kind, string>> = {
  constant: '123',
  add: '+',
  subtract: '−',
  multiply: '×',
  divide: '÷',
  power: 'xʸ',
  lt: '<',
  lte: '≤',
  gt: '>',
  gte: '≥',
  eq: '=',
  and: '∧',
  or: '∨',
  not: '¬',
  if: 'if',
  state: 'S',
  loop: '↻',
  loop_value: '↗',
  iteration: '#',
  comment: '¶',
  frame: '▱',
  output: '→',
}

const curves: Partial<Record<Kind, string>> = {
  uniform: 'M3 18H9V5H35V18H41',
  normal: 'M3 18C10 18 11 4 22 4S34 18 41 18',
  exponential: 'M3 4C10 6 13 12 19 15S31 18 41 18',
}

export function NodeGlyph({ kind }: { kind: Kind }) {
  if (kind === 'histogram') {
    return <svg className="node-glyph" viewBox="0 0 44 24" aria-hidden="true">
      <path d="M3 20H41M6 19V14H12V19M15 19V8H21V19M24 19V4H30V19M33 19V11H39V19" />
    </svg>
  }
  const curve = curves[kind]
  if (curve) {
    return <svg className="node-glyph" viewBox="0 0 44 24" aria-hidden="true">
      <path d="M3 20H41M4 20V3" />
      <path d={curve} />
    </svg>
  }
  return <span className={`node-glyph-mark ${kind}`} aria-hidden="true">{marks[kind] ?? '·'}</span>
}
