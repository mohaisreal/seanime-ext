import http from 'node:http'
import { isIP } from 'node:net'
import { resolveProfile } from './profiles.mjs'
import { BrowserTransport } from './transport.mjs'

const transport = new BrowserTransport()
const maxPending = Math.max(1, Math.min(100, Number(process.env.MAX_PENDING) || 20))
let pending = 0
let tail = Promise.resolve()
let lastStart = 0
const inFlight = new Map(), cache = new Map(), clients = new Map()
function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
  res.end(JSON.stringify(body))
}
const server = http.createServer(async (req, res) => {
  if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed' })
  const url = new URL(req.url, 'http://localhost')
  if (url.pathname === '/health') return send(res, 200, { ok: true })
  const match = url.pathname.match(/^\/v1\/([a-z0-9-]+)(\/.*)$/)
  const profile = match && resolveProfile(match[1], match[2], url.searchParams)
  if (!profile) return send(res, 400, { error: 'Unsupported provider or request' })
  // Only enable this behind a proxy that replaces client-supplied headers.
  const forwardedIp = req.headers['x-real-ip']
  const ip = process.env.TRUST_PROXY === 'true' && typeof forwardedIp === 'string' && isIP(forwardedIp)
    ? forwardedIp : req.socket.remoteAddress
  const now = Date.now(), counter = clients.get(ip) || { time: now, count: 0 }
  if (now - counter.time > 60000) { counter.time = now; counter.count = 0 }
  clients.set(ip, counter)
  if (++counter.count > 60) return send(res, 429, { error: 'Rate limit' })
  for (const [key, value] of clients) if (now - value.time > 120000) clients.delete(key)
  const entry = cache.get(profile.url)
  if (entry && entry.expires > now) return send(res, 200, entry.body)
  for (const [key, value] of cache) if (value.expires <= now) cache.delete(key)
  let task = inFlight.get(profile.url)
  if (!task) {
    if (pending >= maxPending) return send(res, 503, { error: 'Gateway busy' })
    pending++
    task = tail.then(async () => {
      const delay = Math.max(0, 250 - (Date.now() - lastStart))
      if (delay) await new Promise(resolve => setTimeout(resolve, delay))
      lastStart = Date.now()
      return transport.request(profile)
    })
    tail = task.catch(() => {})
    inFlight.set(profile.url, task)
    task.finally(() => { pending--; inFlight.delete(profile.url) }).catch(() => {})
  }
  try {
    const result = await task
    if (result.status === 200) {
      if (cache.size >= 500) cache.delete(cache.keys().next().value)
      cache.set(profile.url, { body: result.body, expires: Date.now() + 30000 })
    }
    send(res, result.status, result.body)
  } catch (error) { send(res, 502, { error: String(error.message || error) }) }
})
server.listen(Number(process.env.PORT) || 8080, '0.0.0.0')
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(async () => { await transport.close(); process.exit(0) }))
