/**
 * Headless smoke test for the built site.
 *
 * Serves ./dist, boots it in Chromium, waits for the loop to stabilise, then
 * prints the console log, any page errors, and the live metric report. Writes a
 * screenshot to work/smoke.png so the render can be inspected.
 *
 * Usage: node scripts/smoke.mjs [seconds]
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import puppeteer from 'puppeteer-core'

const ROOT = path.resolve('dist')
const RUN_SECONDS = Number(process.argv[2] ?? 8)
const PORT = 4178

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
  if (!file.startsWith(ROOT)) {
    res.writeHead(403).end('no')
    return
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    // Only extension-less paths get the SPA fallback; a missing .js must 404.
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
console.log(`serving dist on :${PORT}`)

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-features=Vulkan',
    '--window-size=1280,800'
  ]
})

const W = Number(process.env.SMOKE_W ?? 1280)
const H = Number(process.env.SMOKE_H ?? 800)
const page = await browser.newPage()
await page.setViewport({ width: W, height: H })

const logs = []
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`))
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`))
page.on('requestfailed', (r) => logs.push(`[requestfailed] ${r.url()} ${r.failure()?.errorText}`))

await page.goto(`http://127.0.0.1:${PORT}/play.html`, { waitUntil: 'load', timeout: 60000 })

// Wait for the boot overlay to clear.
await page
  .waitForFunction(() => Boolean(window.__APEX), { timeout: 45000 })
  .catch(() => logs.push('[smoke] window.__APEX never appeared'))

// Drive the character so physics and animation code actually run.
await page.evaluate(() => {
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }))
})
await new Promise((r) => setTimeout(r, RUN_SECONDS * 1000))

const result = await page.evaluate(() => {
  const api = window.__APEX
  if (!api) return null
  return {
    backend: api.backend,
    core: api.core,
    adapter: api.adapter,
    groundMaterial: api.groundMaterial,
    groundMaterialError: api.groundMaterialError,
    rendererInitMs: Math.round(api.rendererInitMs),
    physicsBuildMs: Math.round(api.physicsBuildMs),
    colliders: api.colliders,
    state: api.state().map((n) => Math.round(n * 1000) / 1000),
    physicsState: api.physics(),
    report: api.report()
  }
})

await page.screenshot({ path: 'smoke.png' })
await browser.close()
server.close()

console.log('\n=== console ===')
console.log(logs.slice(0, 40).join('\n') || '(none)')
console.log('\n=== report ===')
console.log(JSON.stringify(result, null, 2))
