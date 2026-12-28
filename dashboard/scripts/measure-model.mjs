// Run from dashboard/ on a machine with playwright-core and headless Chrome.
// Exercise the public module as a production entry without changing an app page.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { chromium } from 'playwright-core'
import { build, preview } from 'vite'

const outDir = await mkdtemp(join(tmpdir(), 'booking-bench-'))
const config = {
  configFile: false,
  publicDir: false,
  build: {
    outDir,
    rollupOptions: {
      input: resolve('src/model/index.ts'),
      preserveEntrySignatures: 'strict',
      output: { entryFileNames: 'model.js' },
    },
  },
  preview: { host: '127.0.0.1' },
}
let browser, server
try {
  await build(config)
  let total = 0
  for (const file of await readdir(outDir, { recursive: true })) {
    if (!/\.(bin|js)$/.test(file)) continue
    const bytes = await readFile(join(outDir, file))
    const size = file.endsWith('.bin') ? bytes.length : gzipSync(bytes).length
    console.log('Transfer bytes', file, size)
    total += size
  }
  console.log('Total compressed bytes', total)
  // Chrome may throttle only the page thread. Time the identical scorer on
  // that thread too, keeping this second test entry out of the transfer size.
  await build({
    configFile: false, publicDir: false,
    build: {
      outDir, emptyOutDir: false,
      rollupOptions: {
        input: resolve('src/model/engine.ts'), preserveEntrySignatures: 'strict',
        output: { entryFileNames: 'compute.js' },
      },
    },
  })
  const asset = (await readdir(join(outDir, 'assets'))).find(file => file.endsWith('.bin'))
  await writeFile(join(outDir, 'index.html'), '<!doctype html><title>Worker test</title>')
  server = await preview(config)
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  console.log('Chrome', browser.version())
  for (const rate of [1, 6]) {
    const context = await browser.newContext(rate === 1 ?
      { viewport: { width: 1440, height: 900 } } :
      { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
    const page = await context.newPage()
    const session = await context.newCDPSession(page)
    await session.send('Emulation.setCPUThrottlingRate', { rate })
    let fetches = 0
    await context.route('**/*.bin', route => {
      fetches++
      return fetches === 1 ? route.abort() : route.continue()
    })
    await page.goto(server.resolvedUrls.local[0])
    await page.evaluate(async rows => {
      const model = await import('/model.js')
      window.model = { ...model, bookings: rows.map(({ raw }) => ({ values: model.fromRow(raw) })) }
    }, JSON.parse(await readFile('src/model/data/bookings.json', 'utf8')))
    assert.equal(fetches, 0, 'eager model download')
    assert.equal(await page.evaluate(() => window.model.load().then(() => true, () => false)), false)
    const result = await page.evaluate(async () => {
      const { load, bookings, explain } = window.model
      const first = { ...bookings[0].values }
      const order = []
      const start = performance.now()
      const loading = load()
      const answers = Array.from({ length: 24 }, (_, i) => {
        first.lead_time = i % 2 ? 315 : 15
        return explain(first).then(({ chance }) => {
          order.push(i)
          if (Math.abs(chance - (i % 2 ? 0.674143 : 0.258070)) > 1e-6) throw Error('stale answer')
        })
      })
      await loading
      const cold = performance.now() - start
      await Promise.all(answers)
      if (order.some((id, i) => i !== id)) throw Error('unordered answers')
      const times = []
      for (let i = 0; i < 300; i++) {
        const values = { ...bookings[i % bookings.length].values, lead_time: i }
        const t = performance.now()
        const { base, chance, contributions } = await explain(values)
        times.push(performance.now() - t)
        const sum = contributions.reduce((s, c) => s + c.logOdds, Math.log(base / (1 - base)))
        if (contributions.length !== 14 || Math.abs(1 / (1 + Math.exp(-sum)) - chance) > 1e-5) {
          throw Error('incorrect explanation')
        }
      }
      times.sort((a, b) => a - b)
      return { cold, p50: times[149], p95: times[284], max: times[299] }
    })
    assert.equal(fetches, 2, 'expected exactly one retry')
    console.log('Worker round trip (ms)', { rate, ...result })
    const compute = await page.evaluate(async file => {
      const { createEngine } = await import('/compute.js')
      const response = await fetch('/assets/' + file)
      const bytes = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
      const engine = createEngine(bytes)
      const times = []
      for (let i = 0; i < 300; i++) {
        const values = { ...window.model.bookings[i % 40].values, lead_time: i }
        const start = performance.now()
        engine.explain(values)
        times.push(performance.now() - start)
      }
      times.sort((a, b) => a - b)
      return { p50: times[149], p95: times[284], max: times[299] }
    }, asset)
    console.log('Throttled foreground computation (ms)', { rate, ...compute })
    await context.close()
  }
} finally {
  await browser?.close()
  server?.httpServer.close()
  await rm(outDir, { recursive: true, force: true })
}
