/**
 * Resilience tests.
 *
 * The paths a player actually hits on a bad day: private-mode storage that
 * throws on write, a browser with WebGL switched off, a WASM package that 404s
 * behind a proxy. None of these are exotic, and all three used to be untested.
 *
 * Usage: node scripts/test-resilience.mjs
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import puppeteer from 'puppeteer-core'

const ROOT = path.resolve('dist')
const PORT = 4500 + Math.floor(Math.random() * 90)
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.map': 'application/json', '.png': 'image/png' }

let blockWasm = false
const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0])
  if (url === '/favicon.ico') return res.writeHead(204).end()
  if (blockWasm && url.startsWith('/wasm/')) return res.writeHead(404).end('gone')
  let file = path.join(ROOT, url === '/' ? 'index.html' : url)
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    if (path.extname(url)) return res.writeHead(404).end('not found')
    file = path.join(ROOT, 'index.html')
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' })
  fs.createReadStream(file).pipe(res)
})
await new Promise((r) => server.listen(PORT, r))

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
}

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/local/bin/chromium',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader']
})

const url = `http://127.0.0.1:${PORT}/play.html`

try {
  // --- storage that throws, the way private mode does -----------------------
  {
    const page = await browser.newPage()
    await page.setViewport({ width: 640, height: 420 })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.evaluateOnNewDocument(() => {
      const boom = () => {
        throw new DOMException('The operation is insecure.', 'SecurityError')
      }
      Storage.prototype.getItem = boom
      Storage.prototype.setItem = boom
      Storage.prototype.removeItem = boom
    })
    await page.goto(url, { waitUntil: 'load', timeout: 60000 })
    const booted = await page
      .waitForFunction(() => Boolean(window.__APEX), { timeout: 45000 })
      .then(() => true)
      .catch(() => false)
    check('boots when storage throws', booted, booted ? '' : 'no __APEX')
    if (booted) {
      const saved = await page.evaluate(() => window.__APEX.save())
      check('saving fails without throwing', saved === false || saved === true, `save() returned ${saved}`)
    }
    check('no unhandled page errors with storage blocked', errors.length === 0, errors.slice(0, 2).join(' | '))
    await page.close()
  }

  // --- WASM package missing behind a proxy ---------------------------------
  {
    blockWasm = true
    const page = await browser.newPage()
    await page.setViewport({ width: 640, height: 420 })
    await page.goto(url, { waitUntil: 'load', timeout: 60000 })
    const booted = await page
      .waitForFunction(() => Boolean(window.__APEX), { timeout: 45000 })
      .then(() => true)
      .catch(() => false)
    const fallback = booted
      ? await page.evaluate(() => ({ core: window.__APEX.core, terrain: window.__APEX.terrainBackend }))
      : null
    check('boots when the WASM package is missing', booted, fallback ? `core ${fallback.core}` : 'no __APEX')
    check('falls back to the TypeScript core', fallback?.core === 'ts', fallback?.core ?? 'n/a')
    check('falls back to the TypeScript terrain', fallback?.terrain === 'ts', fallback?.terrain ?? 'n/a')
    await page.close()
    blockWasm = false
  }

  // --- WebGL switched off ---------------------------------------------------
  {
    const page = await browser.newPage()
    await page.setViewport({ width: 640, height: 420 })
    await page.evaluateOnNewDocument(() => {
      const original = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
        if (String(type).includes('webgl') || String(type).includes('webgpu')) return null
        return original.call(this, type, ...rest)
      }
    })
    await page.goto(url, { waitUntil: 'load', timeout: 60000 })
    await new Promise((r) => setTimeout(r, 12000))
    const state = await page.evaluate(() => ({
      booted: Boolean(window.__APEX),
      bootVisible: !document.getElementById('boot')?.hidden,
      message: document.getElementById('boot-msg')?.textContent ?? ''
    }))
    check('does not boot a blank screen with no WebGL', state.booted === false, state.booted ? 'booted anyway' : 'refused')
    check('says why it could not start', state.message.length > 0, state.message.slice(0, 60))
    await page.close()
  }
} catch (err) {
  check('suite ran to completion', false, String(err).slice(0, 160))
} finally {
  await browser.close()
  server.close()
}

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`)
process.exit(failed.length === 0 ? 0 : 1)
