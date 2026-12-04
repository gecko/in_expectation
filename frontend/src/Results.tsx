import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Simulation, TimelineStep } from './api'
import type { CalcNode } from './graph'

function number(value: number) {
  return new Intl.NumberFormat('en', { maximumSignificantDigits: 5 }).format(value)
}

function Ridge({ steps }: { steps: TimelineStep[] }) {
  const [stride, setStride] = useState(Math.max(1, Math.ceil(steps.length / 15)))
  const visible = steps.filter((_, index) => index % stride === 0 || index === steps.length - 1)
  const low = Math.min(...visible.map((step) => step.edges[0]))
  const high = Math.max(...visible.map((step) => step.edges[step.edges.length - 1]))
  const range = high - low || 1
  const row = 46
  const width = 720
  const height = Math.max(130, visible.length * row + 54)
  const axisY = 40 + (visible.length - 1) * row + 33
  const xFor = (value: number) => 70 + ((value - low) / range) * 620
  const ticks = Array.from({ length: 6 }, (_, index) => low + range * index / 5)
  return (
    <div>
      <div className="ridge-controls">
        <span>Each curve is the distribution at one step.</span>
        <label>Show every <input type="number" min="1" max={steps.length} value={stride}
          onChange={(e) => setStride(Math.max(1, Number(e.target.value) || 1))} /> steps</label>
      </div>
      <div className="ridge-legend">
        <span><i className="ridge-key ridge-key-mean" />Mean</span>
        <span><i className="ridge-key ridge-key-median" />Median (estimated)</span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="ridge-chart" role="img" aria-label="Distribution over time">
        {visible.map((step, index) => {
          const y = 40 + index * row
          const max = Math.max(...step.counts, 1)
          const points = step.counts.map((count, i) => {
            const x = xFor((step.edges[i] + step.edges[i + 1]) / 2)
            return `${x},${y - count / max * 32}`
          }).join(' ')
          return <g key={step.step}>
            <text x="0" y={y + 3} className="ridge-label">{step.step}</text>
            <line x1="70" x2="690" y1={y} y2={y} className="ridge-grid" />
            <polyline points={points} fill="none" className="ridge-curve" strokeWidth="2" />
            <line data-testid="ridge-mean" x1={xFor(step.mean)} x2={xFor(step.mean)}
              y1={y - 35} y2={y} className="ridge-marker-mean" />
            <line data-testid="ridge-median" x1={xFor(step.median)} x2={xFor(step.median)}
              y1={y - 35} y2={y} className="ridge-marker-median" />
          </g>
        })}
        <line x1="70" x2="690" y1={axisY} y2={axisY} className="ridge-axis" />
        {ticks.map((tick, index) => {
          const x = 70 + (index / 5) * 620
          return <g key={index}>
            <line x1={x} x2={x} y1={axisY} y2={axisY + 5} className="ridge-axis" />
            <text x={x} y={axisY + 17} textAnchor={index === 0 ? 'start' : index === 5 ? 'end' : 'middle'}
              className="ridge-label ridge-value-tick">{number(tick)}</text>
          </g>
        })}
      </svg>
      <small>Each curve is scaled independently. Mean uses the simulated values; median is estimated from the binned distribution.
        Each step shows {number(visible[0].samples)} simulated values.</small>
    </div>
  )
}

export function Results({ result, nodes }: { result: Simulation; nodes: CalcNode[] }) {
  const ids = Object.keys(result.outputs)
  const [selected, setSelected] = useState(ids[0])
  const id = ids.includes(selected) ? selected : ids[0]
  const output = result.outputs[id]
  if (!output) return null
  const data = output.histogram.counts.map((count, i) => ({
    value: number((output.histogram.edges[i] + output.histogram.edges[i + 1]) / 2),
    count,
  }))
  const stats = [
    ['Mean', output.mean], ['Median', output.percentiles[2]], ['Std. deviation', output.std],
    ['Minimum', output.min], ['Maximum', output.max],
    ['5th percentile', output.percentiles[0]], ['25th percentile', output.percentiles[1]],
    ['75th percentile', output.percentiles[3]], ['95th percentile', output.percentiles[4]],
  ] as const
  return <section className="results">
    <div className="section-heading">
      <div><span className="eyebrow">SIMULATION RESULTS</span><h2>Explore the distribution</h2></div>
      <label>Output <select value={id} onChange={(e) => setSelected(e.target.value)}>
        {ids.map((outputId) => <option value={outputId} key={outputId}>
          {nodes.find((node) => node.id === outputId)?.data.label ?? outputId}
        </option>)}
      </select></label>
    </div>
    <p className="muted">{number(result.samples)} samples · Seed {result.seed}</p>
    <div className="stat-grid">{stats.map(([name, value]) => <div key={name}><span>{name}</span><strong>{number(value)}</strong></div>)}</div>
    <h3>Final distribution</h3>
    <div className="histogram">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 12, bottom: 8, left: 0 }}>
          <CartesianGrid stroke="var(--chart-grid-color)" vertical={false} />
          <XAxis dataKey="value" minTickGap={35} tick={{ fontSize: 11, fill: 'var(--chart-axis-color)' }} />
          <YAxis tick={{ fontSize: 11, fill: 'var(--chart-axis-color)' }} width={55} />
          <Tooltip contentStyle={{ background: 'var(--chart-tooltip-bg)', color: 'var(--chart-axis-color)' }} />
          <Bar dataKey="count" fill="var(--chart-bar-color)" isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
    {output.timeline && <><h3>Distribution over time</h3><Ridge key={id} steps={output.timeline} /></>}
  </section>
}
