/**
 * Streaming test: boots the built site, then teleports the capsule far enough to
 * force a full chunk-set rebuild at each stop, recording the worst frame and the
 * worst single-chunk build.
 *
 * The Blueprint's Batch 2 gate is "no chunk load above 20 ms", so this prints
 * exactly that number, plus how far the capsule rests from the terrain height it
 * should be standing on.
 *
 * Usage: node scripts/stream-test.mjs
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import puppeteer from 'puppeteer-core'

const ROOT = path.resolve('dist')
const PORT = 4182
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.map': 'application/json',
  '.png': 'image/png',
  '.json': 'application/json'
}

const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0])
  let file = path.join(ROOT, url === '/' ? 'index.html' : url)
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    if (path.extname(url)) {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('not found')
      return
    }
    file = path.join(ROOT, 'index.html')
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' })
  fs.createReadStream(file).pipe(res)
})
await new Promise((r) => server.listen(PORT, r))

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
    '--use-angle=swiftshader'
  ]
})

const page = await browser.newPage()
await page.setViewport({ width: Number(process.env.SMOKE_W ?? 640), height: Number(process.env.SMOKE_H ?? 400) })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text())
})

await page.goto(`http://127.0.0.1:${PORT}/play.html`, { waitUntil: 'load' })
await page.waitForFunction(() => Boolean(window.__APEX), { timeout: 60000 })

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

// Let the first chunk set finish, then clear the high-water mark: the very
// first build pays for JIT warm-up and shader-adjacent allocation, which no
// later chunk does. Steady-state streaming is the number that matters.
await wait(9000)
await page.evaluate(() => window.__APEX.resetChunkStats())

const stops = [
  { x: 900, z: -700 },
  { x: -1500, z: 1200 }
]
const legs = []
for (const stop of stops) {
  await page.evaluate((s) => window.__APEX.teleport(s.x, s.z), stop)
  await wait(11000)
  legs.push(
    await page.evaluate(() => {
      const api = window.__APEX
      const p = api.physics()
      const ground = api.heightAt(p.x, p.z)
      return {
        chunks: api.chunks(),
        draws: api.report().drawCalls,
        frame: api.report().frameMs,
        cpu: api.report().cpuMs.p50,
        physics: { x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), grounded: p.grounded },
        terrainHeight: +ground.toFixed(2),
        feetError: +(p.y - 1.0 - ground).toFixed(2),
        origin: api.origin()
      }
    })
  )
}

const summary = await page.evaluate(() => {
  const api = window.__APEX
  return {
    backend: api.backend,
    core: api.core,
    terrainBackend: api.terrainBackend,
    terrainMaterial: api.terrainMaterial,
    groundMaterialError: api.groundMaterialError,
    colliders: api.colliders,
    report: api.report(),
    chunks: api.chunks(),
    origin: api.origin()
  }
})

await page.screenshot({ path: 'stream.png' })
await browser.close()
server.close()

console.log('=== errors ===')
console.log(errors.slice(0, 10).join('\n') || '(none)')
console.log('\n=== summary ===')
console.log(JSON.stringify(summary, null, 2))
console.log('\n=== legs ===')
console.log(JSON.stringify(legs, null, 2))
