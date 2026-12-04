import type { ProjectGraph } from './graph'

export type User = { id: number; username: string; is_admin: boolean }
export type Workflow = {
  id: number; name: string; owner_id: number; shared: boolean; editable: boolean;
  graph: ProjectGraph; updated_at: string
}
export type Histogram = { counts: number[]; edges: number[] }
export type TimelineStep = Histogram & {
  step: number; samples: number; mean: number; median: number
}
export type Result = {
  histogram: Histogram; mean: number; std: number; min: number; max: number;
  percentiles: number[]; timeline: TimelineStep[] | null
}
export type Simulation = { seed: number; samples: number; outputs: Record<string, Result> }

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'An unexpected error occurred'
}

export async function api<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
  })
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null)
    const detail = body && typeof body === 'object' && 'detail' in body ? body.detail : null
    if (typeof detail === 'string') throw new Error(detail)
    if (Array.isArray(detail)) {
      const messages = detail.flatMap((item: unknown) => {
        if (!item || typeof item !== 'object' || !('msg' in item) || typeof item.msg !== 'string') return []
        const path = 'loc' in item && Array.isArray(item.loc) ? item.loc.slice(1).join('.') : ''
        return [path ? `${path}: ${item.msg}` : item.msg]
      })
      if (messages.length) throw new Error(messages.join('; '))
    }
    throw new Error(`Request failed (${response.status})`)
  }
  return response.json() as Promise<T>
}
