import { useCallback, useState, type Dispatch, type SetStateAction } from 'react'
import { api, errorMessage, type Simulation } from './api'
import { compileGraph, type ProjectGraph } from './graph'

export function useSimulation(
  setError: Dispatch<SetStateAction<string>>,
  setNotice: Dispatch<SetStateAction<string>>,
) {
  const [samples, setSamples] = useState(1000)
  const [bins, setBins] = useState(40)
  const [seed, setSeed] = useState('')
  const [result, setResult] = useState<Simulation | null>(null)
  const [busy, setBusy] = useState(false)
  const clearResult = useCallback(() => setResult(null), [])

  async function run(graph: ProjectGraph, getRevision: () => number) {
    setBusy(true); setError(''); setNotice('')
    const runRevision = getRevision()
    try {
      const output = await api<Simulation>('/api/simulate', { method: 'POST', body: JSON.stringify({
        graph: compileGraph(graph), samples, bins, seed: seed === '' ? null : Number(seed),
      }) })
      if (getRevision() !== runRevision) {
        setNotice('The model changed while the simulation was running. Run it again to see current results.')
        return
      }
      setResult(output); setSeed(String(output.seed))
      window.setTimeout(() => document.getElementById('results')?.scrollIntoView({ behavior: 'smooth' }), 50)
    } catch (e) {
      if (getRevision() !== runRevision) {
        setNotice('The model changed while the simulation was running. Run it again to see current results.')
      } else {
        setResult(null); setError(errorMessage(e))
      }
    } finally { setBusy(false) }
  }

  return { samples, setSamples, bins, setBins, seed, setSeed, result, clearResult, busy, run }
}
