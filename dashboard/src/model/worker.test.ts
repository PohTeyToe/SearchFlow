import { expect, test, vi } from 'vitest'
import { bookings } from './bookings'
import { explain, load, PATIENCE, type BookingValues, type Explanation } from './index'

test('retries a failed load and snapshots quick edits before the worker is ready', async () => {
  let starts = 0
  const posted: number[] = []
  class FakeWorker {
    onmessage!: (event: { data: 'ready' | { error: string } | Explanation }) => void
    terminate() {}
    constructor() {
      starts++
      queueMicrotask(() => this.onmessage({ data: starts === 1 ? { error: 'offline' } : 'ready' }))
    }
    postMessage(input: BookingValues) {
      posted.push(input.lead_time)
      queueMicrotask(() => this.onmessage({
        data: { chance: input.lead_time / 100, base: 0.5, contributions: [] },
      }))
    }
  }
  vi.stubGlobal('Worker', FakeWorker)
  try {
    await expect(load()).rejects.toThrow('offline')
    const draft = { ...bookings[0].values }
    const order: number[] = []
    const requests = [1, 2, 3, 4].map(days => {
      draft.lead_time = days
      return explain(draft).then(({ chance }) => order.push(chance))
    })
    await Promise.all([load(), ...requests])
    expect(starts).toBe(2)
    expect(posted).toEqual([1, 2, 3, 4])
    expect(order).toEqual([0.01, 0.02, 0.03, 0.04])
    expect(bookings[0].values.lead_time).toBe(15)
  } finally {
    vi.unstubAllGlobals()
  }
})

test('gives up on a download that never answers, and a later call starts afresh', async () => {
  vi.resetModules()
  const model = await import('./index')
  vi.useFakeTimers()
  let starts = 0
  const stopped = vi.fn()
  vi.stubGlobal('Worker', class {
    onmessage!: (event: { data: 'ready' }) => void
    terminate = stopped
    constructor() {
      if (++starts > 1) queueMicrotask(() => this.onmessage({ data: 'ready' }))
    }
  })
  try {
    const first = expect(model.load()).rejects.toThrow('took too long')
    await vi.advanceTimersByTimeAsync(PATIENCE + 1)
    await first
    expect(stopped).toHaveBeenCalledOnce()
    await model.load()
    await vi.advanceTimersByTimeAsync(PATIENCE * 2) // an answered download must not time out later
    expect(stopped).toHaveBeenCalledOnce()
    expect(starts).toBe(2)
  } finally {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})
