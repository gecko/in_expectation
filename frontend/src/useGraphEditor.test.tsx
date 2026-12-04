// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { exampleGraph } from './graph'
import { useGraphEditor } from './useGraphEditor'

afterEach(cleanup)

it('only marks the graph saved when the saved revision is still current', () => {
  const { result } = renderHook(() => useGraphEditor({
    readOnly: false, active: true, clearResult: vi.fn(), setError: vi.fn(), setNotice: vi.fn(),
  }))
  act(() => result.current.addNode('constant'))
  const savedRevision = result.current.getRevision()
  act(() => result.current.addNode('constant'))

  act(() => { expect(result.current.markSaved(savedRevision)).toBe(false) })
  expect(result.current.dirty).toBe(true)
  act(() => { expect(result.current.markSaved(result.current.getRevision())).toBe(true) })
  expect(result.current.dirty).toBe(false)

  const previousRevision = result.current.getRevision()
  act(() => result.current.resetGraph(exampleGraph()))
  act(() => { expect(result.current.markSaved(previousRevision)).toBe(false) })
})
