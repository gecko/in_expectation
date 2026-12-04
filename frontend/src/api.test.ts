import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from './api'

afterEach(() => vi.unstubAllGlobals())

describe('API errors', () => {
  it('surfaces the backend error message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ detail: 'Invalid input' }), { status: 422 },
    )))
    await expect(api('/api/simulate')).rejects.toThrow('Invalid input')
  })

  it('reports the HTTP status when the server does not return JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Unavailable', { status: 503 })))
    await expect(api('/api/me')).rejects.toThrow('503')
  })

  it('explains structured input validation errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ detail: [{ loc: ['body', 'samples'], msg: 'Must be positive' }] }), { status: 422 },
    )))
    await expect(api('/api/simulate')).rejects.toThrow('samples: Must be positive')
  })
})
