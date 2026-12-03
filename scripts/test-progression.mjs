/**
 * Mission progression, end to end.
 *
 * Plays all five missions through their real triggers — walk the marker, hold
 * the line, climb, knock three down, draw the crowd out — and asserts the run
 * ends on the card with every ability earned.
 *
 * Separate from `test-browser.mjs` because "Hold the Line" is forty seconds of
 * wall clock by design, and a suite that takes two minutes is a suite people
 * stop running.
 *
 * Usage: node scripts/test-progression.mjs
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import puppeteer from 'puppeteer-core'

const ROOT = path.resolve('dist')
const PORT = 4400 + Math.floor(Math.random() * 90)
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.map': 'application/json', '.png': 'image/png' }

const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0])
  if (url === '/favicon.ico') return res.writeHead(204).end()
  let file = path.join(ROOT, url === '/' ? 'index.html' : url)
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    if (path.extname(url)) return res.writeHead(404).end('not found')
    file = path.join(ROOT, 'index.html')
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' })
  fs.createReadStream(file).pipe(res)
})
await new Promise((r) => server.listen(PORT, r))

const LOG = '.progression.log'
fs.writeFileSync(LOG, '')
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  const line = `${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`
  console.log(line)
  // Written as it happens: this suite takes minutes, and a timeout should still
  // leave evidence of how far it got.
  fs.appendFileSync(LOG, line + '\n')
}

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/local/bin/chromium',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader']
})

try {
  const page = await browser.newPage()
  await page.setViewport({ width: 360, height: 240 })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`http://127.0.0.1:${PORT}/play.html`, { waitUntil: 'load', timeout: 60000 })
  await page.waitForFunction(() => Boolean(window.__APEX), { timeout: 60000 })
  await new Promise((r) => setTimeout(r, 8000))

  const seen = []
  for (let guard = 0; guard < 8; guard++) {
    const state = await page.evaluate(() => ({
      title: window.__APEX.missions().title,
      objective: window.__APEX.missions().objective,
      ended: window.__APEX.endingVisible()
    }))
    if (!state.title || state.ended) break
    seen.push(state.title)
    fs.appendFileSync(LOG, `-- step ${seen.length}: ${state.title}\n`)

    // Branch on the trigger kind, not the mission title: titles are prose and
    // prose changes. The first version of this suite matched 'Skyline' and the
    // mission is called 'Above It All', so the loop silently stopped at two.
    const kind = state.objective?.kind ?? null
    if (kind === 'enter-radius') {
      await page.evaluate((o) => window.__APEX.teleport(o.x, o.z), state.objective)
      await new Promise((r) => setTimeout(r, 4000))
    } else if (kind === 'survive-seconds') {
      // Forty seconds of simulation time. `dt` is clamped to 0.1 s a frame, so
      // a slow machine needs far more wall clock than forty seconds.
      const deadline = Date.now() + 120000
      while (Date.now() < deadline) {
        const now = await page.evaluate(() => window.__APEX.missions().title)
        if (now !== state.title) break
        await new Promise((r) => setTimeout(r, 5000))
      }
    } else if (kind === 'reach-altitude') {
      // Hold the altitude: the capsule falls the moment it is placed.
      for (let i = 0; i < 6; i++) {
        await page.evaluate(() => window.__APEX.teleport(0, 0, 220))
        await new Promise((r) => setTimeout(r, 700))
      }
      await new Promise((r) => setTimeout(r, 2000))
    } else if (kind === 'defeat-count') {
      for (let i = 0; i < 3; i++) {
        await page.evaluate((n) => {
          const npc = window.__APEX.npcs().snapshot.npcs[n]
          window.__APEX.blastAt(npc.x, npc.z, 10, 9000)
        }, i)
        await new Promise((r) => setTimeout(r, 1000))
      }
      await new Promise((r) => setTimeout(r, 3000))
    } else if (kind === 'alert-npcs') {
      await page.evaluate(() => {
        for (const npc of window.__APEX.npcs().snapshot.npcs) window.__APEX.blastAt(npc.x, npc.z, 12, 4000)
      })
      await new Promise((r) => setTimeout(r, 4000))
    } else {
      break
    }
  }

  const finished = await page.evaluate(() => ({
    ended: window.__APEX.endingVisible(),
    completed: window.__APEX.missions().completed,
    xp: window.__APEX.missions().xp,
    powers: window.__APEX.powersAvailable().unlocked
  }))

  check('missions advance in order', seen.length >= 3, seen.join(' → '))
  check('every mission completes', finished.completed.length === 5, `${finished.completed.length} of 5`)
  check('finishing the last one shows the ending', finished.ended === true, `${finished.xp} xp`)
  check('the run grants every ability', finished.powers === 5, `${finished.powers} of 5`)
  check('no page errors along the way', errors.length === 0, errors.slice(0, 2).join(' | '))
} catch (err) {
  check('suite ran to completion', false, String(err).slice(0, 160))
} finally {
  await browser.close()
  server.close()
}

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`)
process.exit(failed.length === 0 ? 0 : 1)
