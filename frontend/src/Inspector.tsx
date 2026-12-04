import { useState } from 'react'
import { Settings2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { labels, nodeColors, ports, type CalcData, type CalcNode, type Kind } from './graph'

function StateNameEditor({ name, readOnly, onRename }: {
  name: string; readOnly: boolean; onRename: (name: string) => string | undefined
}) {
  const [draft, setDraft] = useState(name)
  const [error, setError] = useState('')
  return <form className="state-name-editor" onSubmit={(event) => {
    event.preventDefault()
    const problem = onRename(draft)
    if (problem) setError(problem)
    else { setDraft(draft.trim()); setError('') }
  }}>
    <label>State name
      <Input value={draft} disabled={readOnly} onChange={(event) => { setDraft(event.target.value); setError('') }} />
    </label>
    {!readOnly && <Button type="submit" variant="outline" size="sm" disabled={draft === name}>Rename</Button>}
    {error && <small role="alert">{error}</small>}
  </form>
}

export function Inspector({ node, readOnly, onChange, onInputCountChange, onOpen, onAddState, onRenameState }: {
  node: CalcNode | undefined; readOnly: boolean; onChange: (data: CalcData) => void
  onInputCountChange: (count: number) => void
  onOpen: () => void; onAddState: () => void; onRenameState: (index: number, name: string) => string | undefined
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
    <fieldset className="node-color-picker" disabled={readOnly}>
      <legend>Node color</legend>
      <div>
        <button type="button" className="color-swatch color-default" aria-label="Default color" aria-pressed={!data.color}
          title="Default" onClick={() => onChange({ ...data, color: undefined })} />
        {nodeColors.map((color) => <button key={color} type="button" className={`color-swatch color-${color}`}
          aria-label={`${color} color`} aria-pressed={data.color === color} title={color}
          onClick={() => onChange({ ...data, color })} />)}
      </div>
    </fieldset>
    {(data.kind === 'add' || data.kind === 'multiply') && <label>Number of inputs
      <select disabled={readOnly} value={ports(node).length} onChange={(e) => onInputCountChange(Number(e.target.value))}>
        {Array.from({ length: 9 }, (_, i) => <option key={i + 2} value={i + 2}>{i + 2}</option>)}
      </select>
      <small>Unconnected inputs count as {data.kind === 'add' ? '0' : '1'}.</small>
    </label>}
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
      <div className="state-list"><span>Loop states</span>{data.states?.map((state, index) =>
        <StateNameEditor key={`${node.id}-${index}-${state.output}`} name={state.name} readOnly={readOnly}
          onRename={(name) => onRenameState(index, name)} />)}</div>
      <small>Rename matching state nodes inside the step graph and any loop state result nodes yourself.</small>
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

