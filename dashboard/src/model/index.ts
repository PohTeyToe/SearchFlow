import rows from './data/bookings.json'
import { fromRow, type BookingValues, type FeatureId, type RawBooking } from './features'

export { default as facts } from './data/facts.json'
export { features, fromRow } from './features'
export type { BookingFeature, BookingValues, FeatureId, RawBooking } from './features'

export interface Booking {
  readonly id: string
  readonly line: number
  readonly hotel: 'Resort Hotel, Algarve' | 'City Hotel, Lisbon'
  readonly values: Readonly<BookingValues>
  readonly canceled: boolean
}

// The source file is sorted by outcome, so a CSV line gives the answer away. The ID is only a place on the belt,
// where the first pair changes places: it opens with the booking whose reasons are stronger.
const place = (index: number) => (index < 2 ? 1 - index : index) + 1

export const bookings: readonly Booking[] = Object.freeze(rows.map(({ line, hotel, raw, canceled }, index): Booking =>
  Object.freeze({
    id: `Booking ${place(index)}`, line, canceled,
    hotel: hotel === 'City Hotel' ? 'City Hotel, Lisbon' : 'Resort Hotel, Algarve',
    values: Object.freeze(fromRow(raw)),
  }),
))

export interface Explanation {
  /** Both chance and base are probabilities. logit(base) + sum(logOdds) ≈ logit(chance). */
  chance: number
  base: number
  contributions: { feature: FeatureId; logOdds: number }[]
}

/** A download that says nothing for this long is not coming */
export const PATIENCE = 20_000

type Pending = { resolve: (answer: Explanation) => void; reject: (error: Error) => void }
let ready: Promise<Worker> | undefined
const pending: Pending[] = []

function connect(): Promise<Worker> {
  if (ready) return ready
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  return ready = new Promise((resolve, reject) => {
    const stalled = setTimeout(() => fail('The booking model took too long to arrive'), PATIENCE)
    function fail(message: string) {
      clearTimeout(stalled)
      const error = new Error(message)
      worker.terminate()
      ready = undefined
      reject(error)
      pending.splice(0).forEach(request => request.reject(error))
    }
    worker.onerror = event => fail(event.message || 'Could not start the booking model')
    worker.onmessageerror = () => fail('Could not read the booking explanation')
    worker.onmessage = ({ data }: MessageEvent<'ready' | { error: string } | Explanation>) => {
      if (data === 'ready') {
        clearTimeout(stalled)
        resolve(worker)
      }
      else if ('error' in data) fail(data.error)
      else pending.shift()!.resolve(data)
    }
  })
}

export async function load(): Promise<void> {
  await connect()
}

/** Snapshot each slider position before waiting for the single, sequential worker. */
export async function explain(values: BookingValues | RawBooking): Promise<Explanation> {
  const input = 'adults' in values ? fromRow(values) : { ...values }
  const worker = await connect()
  return new Promise((resolve, reject) => {
    worker.postMessage(input)
    pending.push({ resolve, reject })
  })
}
