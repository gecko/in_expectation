import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { api, errorMessage, type Workflow } from './api'
import { parseWorkflowFile, serializeWorkflowFile, workflowFilename } from './workflowFile'

export function useWorkflowLibrary(
  setError: Dispatch<SetStateAction<string>>,
  setNotice: Dispatch<SetStateAction<string>>,
) {
  const [workflows, setWorkflows] = useState<Workflow[]>([])
  const refresh = useCallback(async () => { setWorkflows(await api<Workflow[]>('/api/workflows')) }, [])
  useEffect(() => {
    let active = true
    void api<Workflow[]>('/api/workflows').then((items) => { if (active) setWorkflows(items) })
      .catch((e: unknown) => { if (active) setError(errorMessage(e)) })
    return () => { active = false }
  }, [setError])

  function exportWorkflow(item: Workflow) {
    try {
      const blob = new Blob([serializeWorkflowFile(item)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = workflowFilename(item.name)
      anchor.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e) { setError(errorMessage(e)) }
  }
  async function importWorkflow(file: File) {
    setError(''); setNotice('')
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('Workflow files must be 10 MB or smaller.')
      const imported = parseWorkflowFile(await file.text())
      const created = await api<Workflow>('/api/workflows', {
        method: 'POST',
        body: JSON.stringify({ name: imported.name, shared: false, graph: imported.graph }),
      })
      setWorkflows((current) => [created, ...current.filter((item) => item.id !== created.id)])
      setNotice(`Imported "${created.name}" as a private workflow.`)
    } catch (e) { setError(errorMessage(e)) }
  }
  async function deleteWorkflow(id: number) {
    await api(`/api/workflows/${id}`, { method: 'DELETE' })
    await refresh()
  }

  return { workflows, refresh, importWorkflow, exportWorkflow, deleteWorkflow }
}
