import { readFileSync, createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { gunzipSync } from 'node:zlib'
import { expect, test } from 'vitest'
import { createEngine, scale } from './engine'
import { bookings } from './bookings'
import { facts, features, fromRow, type RawBooking } from './index'
import spec from './data/manifest.json'

interface Reference {
  name: string
  raw: RawBooking | null
  scaled: (number | null)[]
  leaves: number[]
  margin: number
  chance: number
  contributions: number[]
  bias: number
}

const path = 'src/model/'
const bytes = gunzipSync(readFileSync(path + 'data/trees.bin'))
const engine = createEngine(Uint8Array.from(bytes).buffer)
const full = process.env.BOOKING_PARITY

test('agrees with native predictions, leaves and exact contributions', async () => {
  const rows = createInterface({ input: createReadStream(full || path + 'reference.jsonl') })
  const max = { margin: 0, chance: 0, contributions: 0, bias: 0, residual: 0 }
  let heldOut = 0
  let probes = 0
  for await (const line of rows) {
    const ref: Reference = JSON.parse(line)
    if (ref.name.startsWith('line ')) heldOut++
    else probes++
    const scaled = Float32Array.from(ref.scaled, v => v ?? NaN)
    const x = ref.raw ? scale(fromRow(ref.raw)) : scaled
    const column = x.findIndex((v, i) => !Object.is(v, scaled[i]))
    if (column !== -1) throw new Error(`${ref.name}: scaled ${spec.features[column]} differs`)
    const prediction = engine.predict(x)
    const tree = prediction.leaves.findIndex((v, i) => v !== ref.leaves[i])
    if (tree !== -1 || prediction.leaves.length !== ref.leaves.length) {
      throw new Error(`${ref.name}: different leaf in tree ${tree}`)
    }
    for (const key of ['margin', 'chance', 'bias'] as const) {
      max[key] = Math.max(max[key], Math.abs(ref[key] - prediction[key]))
    }
    const { sums, bias, margin } = prediction
    for (let i = 0; i < sums.length; i++) {
      max.contributions = Math.max(max.contributions, Math.abs(sums[i] - ref.contributions[i]))
    }
    max.residual = Math.max(max.residual, Math.abs(margin - sums.reduce((a, b) => a + b, bias)))
  }
  console.info('Python comparison', { heldOut, probes, max })
  expect(heldOut).toBe(full ? facts.heldOut.count : 6)
  expect(probes).toBeGreaterThanOrEqual(full ? 600 : 12)
  expect(max.margin).toBe(0)
  expect(max.chance).toBeLessThan(1.2e-7)
  expect(max.contributions).toBeLessThan(4e-6)
  expect(max.bias).toBe(0)
  expect(max.residual).toBeLessThan(2e-5)
}, full ? 240_000 : 5000)

test('keeps historical outcomes apart from edits and uses every drawing ID once', () => {
  expect(features.map(f => f.id)).toEqual(spec.features)
  expect(new Set(bookings.map(b => b.line)).size).toBe(40)
  expect(bookings.filter(b => b.canceled)).toHaveLength(facts.sample.canceled)
  const [near, far, a, b, kept, canceled] = bookings
  expect({ ...near.values, lead_time: 315 }).toEqual(far.values)
  expect(a.values).toEqual(b.values)
  expect(a.canceled).not.toBe(b.canceled)
  expect(kept.canceled).toBe(false)
  expect(engine.explain(kept.values).chance).toBeGreaterThan(0.9)
  expect(canceled.canceled).toBe(true)
  expect(engine.explain(canceled.values).chance).toBeLessThan(0.01)
  for (const booking of bookings) {
    expect(Object.isFrozen(booking.values)).toBe(true)
    const { chance, base, contributions } = engine.explain(booking.values)
    expect(contributions.map(c => c.feature)).toEqual(spec.features)
    const margin = Math.log(base / (1 - base)) + contributions.reduce((s, c) => s + c.logOdds, 0)
    expect(1 / (1 + Math.exp(-margin))).toBeCloseTo(chance, 5)
    for (const f of features) {
      const value = booking.values[f.id]
      expect(f.show(value)).toBeTruthy()
      if ('options' in f) expect(f.options).toContain(value)
      else {
        expect(value).toBeGreaterThanOrEqual(f.min)
        expect(value).toBeLessThanOrEqual(f.max)
      }
    }
  }
})
