import { createEngine } from './engine'
import type { BookingValues } from './features'

async function start() {
  const response = await fetch(new URL('./data/trees.bin', import.meta.url))
  if (!response.ok || !response.body) throw new Error('Could not load the booking model')
  const bytes = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  const engine = createEngine(bytes)
  self.onmessage = ({ data }: MessageEvent<BookingValues>) => self.postMessage(engine.explain(data))
  self.postMessage('ready')
}

start().catch(error => self.postMessage({ error: String(error) }))
