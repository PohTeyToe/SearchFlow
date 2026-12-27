import spec from './data/manifest.json'
import type { BookingValues, FeatureId } from './features'
import type { Explanation } from './index'

const names = spec.features as FeatureId[]
const f32 = Math.fround
const logistic = (margin: number) => 1 / (1 + Math.exp(-margin))

function category(map: Record<string, number>, value: string) {
  return Object.hasOwn(map, value) ? map[value] : 0
}

export function scale(values: BookingValues): Float32Array {
  const maps = spec.categories
  const encoded = {
    ...values,
    weekend_stay_ratio: Math.trunc(values.total_stay_nights) === 0 ? 0 : values.weekend_stay_ratio,
    deposit_type_encoded: category(maps.deposit_type, values.deposit_type_encoded),
    market_segment_encoded: category(maps.market_segment, values.market_segment_encoded),
    customer_type_encoded: category(maps.customer_type, values.customer_type_encoded),
  }
  return Float32Array.from(names, (name, i) => {
    const raw = encoded[name] ?? NaN
    const value = name === 'adr' || name === 'weekend_stay_ratio' ? raw : Math.trunc(raw)
    return (value - spec.mean[i]) / spec.scale[i]
  })
}

type Leaf = { id: number; value: number; path: number[]; table: Float64Array }
type Split = { feature: number; bit: number; threshold: number; defaultLeft: boolean; left: Node; right: Node }
type Node = Split | Leaf

// A path contains at most six distinct features. With feature j hidden, its
// branches have joint probability p[j] (product of child/parent covers). With
// j revealed, the same path gets 1 if every such split matches, otherwise 0.
// Cache exact path-dependent Shapley values for all possible match patterns.
function leafTable(leaf: number, p: number[]): Float64Array {
  const n = p.length
  const size = 1 << n
  const table = new Float64Array(size * n)
  const weight = [1 / n]
  for (let k = 1; k < n; k++) weight.push(weight[k - 1] * k / (n - k))

  // For each revealed subset S excluding j, cache the coefficient of
  // (match[j] - p[j]). Its Shapley weight is |S|! (n-|S|-1)! / n!.
  for (let s = 0; s < size - 1; s++) {
    let value = leaf
    let count = 0
    for (let j = 0; j < n; j++) {
      if (s & (1 << j)) count++
      else value *= p[j]
    }
    for (let j = 0; j < n; j++) {
      if (!(s & (1 << j))) table[s * n + j] = weight[count] * value / p[j]
    }
  }

  // Sum over subsets of the matching features. Any other revealed subset
  // has zero probability of reaching this leaf.
  for (let bit = 1; bit < size; bit <<= 1) {
    for (let s = 0; s < size; s++) {
      if (s & bit) {
        for (let j = 0; j < n; j++) table[s * n + j] += table[(s ^ bit) * n + j]
      }
    }
  }
  for (let s = 0; s < size; s++) {
    for (let j = 0; j < n; j++) table[s * n + j] *= ((s >> j) & 1) - p[j]
  }
  return table
}

function compile(view: DataView, offset: number) {
  const cover = (id: number) => view.getFloat32(offset + 12 * id + 8, true)
  let mean = 0

  function build(id: number, path: number[], p: number[]): Node {
    const pos = offset + id * 12
    const feature = view.getUint8(pos)
    const left = view.getUint8(pos + 1)
    const right = view.getUint8(pos + 2)
    const value = view.getFloat32(pos + 4, true)
    if (left === 255) {
      mean += value * cover(id) / cover(0)
      return { id, value, path, table: leafTable(value, p) }
    }
    // Repeated tests of one feature share a single coalition bit.
    const next = path.includes(feature) ? path : [...path, feature]
    const slot = next.indexOf(feature)
    function branch(child: number) {
      const fractions = [...p]
      fractions[slot] = (p[slot] ?? 1) * cover(child) / cover(id)
      return build(child, next, fractions)
    }
    return {
      feature, threshold: value, bit: 1 << slot,
      defaultLeft: Boolean(view.getUint8(pos + 3)), left: branch(left), right: branch(right),
    }
  }
  const root = build(0, [], [])
  return { root, mean }
}

// Visit both branches for the explanation, recording failed tests along
// each path. Only the fully matching leaf contributes to the prediction.
function visit(node: Node, x: Float32Array, matches: number, sums: Float64Array): Leaf {
  if ('table' in node) {
    const n = node.path.length
    const start = (matches & ((1 << n) - 1)) * n
    for (let j = 0; j < n; j++) sums[node.path[j]] += node.table[start + j]
    return node
  }
  const v = x[node.feature]
  const left = Number.isNaN(v) ? node.defaultLeft : v < node.threshold
  const miss = matches & ~node.bit
  const a = visit(node.left, x, left ? matches : miss, sums)
  const b = visit(node.right, x, left ? miss : matches, sums)
  return left ? a : b
}

export function createEngine(bytes: ArrayBuffer) {
  const view = new DataView(bytes)
  let offset = 0
  let bias = spec.baseMargin
  const trees = spec.treeSizes.map(size => {
    const { root, mean } = compile(view, offset)
    offset += size * 12
    bias += mean
    return root
  })
  if (offset !== bytes.byteLength) throw new Error('Unexpected booking model size')

  function predict(x: Float32Array) {
    let margin = spec.baseMargin
    // The native predictor adds one float32 vector per tree. Keep the
    // subset calculations at double precision until this reduction.
    const sums = new Float32Array(names.length)
    const perTree = new Float64Array(names.length)
    const leaves = trees.map(root => {
      perTree.fill(0)
      const leaf = visit(root, x, -1, perTree)
      for (let i = 0; i < names.length; i++) sums[i] += f32(perTree[i])
      margin = f32(margin + leaf.value)
      return leaf.id
    })
    const chance = f32(1 / f32(1 + f32(Math.exp(-margin))))
    return { leaves, margin, chance, bias: f32(bias), sums }
  }

  function explain(values: BookingValues): Explanation {
    const { chance, sums, bias } = predict(scale(values))
    return {
      chance, base: logistic(bias),
      contributions: names.map((feature, i) => ({ feature, logOdds: sums[i] })),
    }
  }
  return { predict, explain }
}
