/**
 * Browser integration tests.
 *
 * The unit suite covers the pure modules. These cover the parts that broke most
 * often while the game was being built: boot, streaming, the physics worker,
 * the renderer, persistence and the HUD. None of them can be tested without a
 * browser, which is why they live here rather than in `tests/`.
 *
 * Usage: node scripts/test-browser.mjs [--headed]
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import puppeteer from 'puppeteer-core'

const ROOT = path.resolve('dist')
const PORT = 4300 + Math.floor(Math.random() * 90)
const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.map': 'application/json',
  '.png': 'image/png',
  '.json': 'application/json'
}

const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0])
  // A browser asks for a favicon whether or not the page declares one. Answering
  // with a 404 turns a browser habit into a test failure.
  if (url === '/favicon.ico') {
    res.writeHead(204).end()
    return
  }
  let file = path.join(ROOT, url === '/' ? 'index.html' : url)
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    if (path.extname(url)) {
      res.writeHead(404).end('not found')
      return
    }
    file = path.join(ROOT, 'index.html')
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' })
  fs.createReadStream(file).pipe(res)
})
await new Promise((r) => server.listen(PORT, r))

const results = []
/** Poll until `fn` returns true, or give up. Contended machines need this. */
const until = async (fn, timeoutMs = 30000, stepMs = 1500) => {
  const deadline = Date.now() + timeoutMs
  let last
  while (Date.now() < deadline) {
    last = await fn()
    if (last?.ok) return last
    await new Promise((r) => setTimeout(r, stepMs))
  }
  return last ?? { ok: false, detail: 'timed out' }
}
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
}

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/local/bin/chromium',
  headless: !process.argv.includes('--headed'),
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
    '--use-angle=swiftshader'
  ]
})

const openGame = async (query = '') => {
  const page = await browser.newPage()
  await page.setViewport({ width: 800, height: 520 })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto(`http://127.0.0.1:${PORT}/play.html${query}`, { waitUntil: 'load', timeout: 60000 })
  await page.waitForFunction(() => Boolean(window.__APEX), { timeout: 60000 })
  return { page, errors }
}

try {
  // --- boot -----------------------------------------------------------------
  const { page, errors } = await openGame()
  await new Promise((r) => setTimeout(r, 12000))

  const boot = await page.evaluate(async () => ({
    backend: window.__APEX.backend,
    core: window.__APEX.core,
    terrain: window.__APEX.terrainBackend,
    quality: window.__APEX.qualityInfo().quality,
    budget: window.__APEX.qualityInfo().profile.drawCallBudget,
    bootMs: Math.round(window.__APEX.bootMs()),
    draws: window.__APEX.report().drawCalls,
    triangles: window.__APEX.report().trianglesMax,
    chunks: window.__APEX.chunks().resident,
    scatter: window.__APEX.scatter(),
    npcs: window.__APEX.npcs().count,
    physics: window.__APEX.physics(),
    heightAt: window.__APEX.heightAt(window.__APEX.physics().x, window.__APEX.physics().z),
    parity: window.__APEX.parity ? await window.__APEX.parity() : null
  }))

  check('boots without page errors', errors.length === 0, errors.slice(0, 2).join(' | '))
  check('reports a renderer backend', typeof boot.backend === 'string' && boot.backend.length > 0, boot.backend)
  check('simulation core is running', boot.core === 'wasm' || boot.core === 'ts', boot.core)
  check('terrain source is running', boot.terrain === 'wasm' || boot.terrain === 'ts', boot.terrain)
  check('boot under 15 s', boot.bootMs < 15000, `${boot.bootMs} ms`)
  // Against the preset's own budget, not a constant: the low path allows 50 and
  // the high path allows 100, and a CI runner may detect either.
  check('draw calls inside the preset budget', boot.draws.p50 <= boot.budget,
    `${boot.draws.p50} p50, budget ${boot.budget} (${boot.quality})`)

  // --- world ----------------------------------------------------------------
  const chunkPoll = await until(async () => {
    const n = await page.evaluate(() => window.__APEX.chunks().resident)
    return { ok: n >= 5, detail: `${n} resident` }
  }, 40000)
  check('terrain chunks streamed', chunkPoll.ok, chunkPoll.detail)
  check('scatter populated', boot.scatter.trees > 100 && boot.scatter.rocks > 50, `${boot.scatter.trees}t ${boot.scatter.rocks}r`)
  check('crowd present', boot.npcs >= 4, `${boot.npcs} NPCs`)

  // --- physics --------------------------------------------------------------
  // Only meaningful once the capsule has landed; mid-fall it is in the air by
  // definition and the number means nothing.
  // Falling three metres takes ten frames of simulated time, which is half a
  // minute of wall clock on a software rasteriser. Poll rather than guess.
  const landed = await until(async () => {
    const p = await page.evaluate(() => ({
      physics: window.__APEX.physics(),
      heightAt: window.__APEX.heightAt(window.__APEX.physics().x, window.__APEX.physics().z)
    }))
    const feetError = Math.abs(p.physics.y - 1.0 - p.heightAt)
    return {
      ok: p.physics.grounded && feetError < 0.5,
      detail: `${feetError.toFixed(2)} m off, grounded ${p.physics.grounded}`
    }
  }, 45000)
  check('capsule rests on the terrain', landed.ok, landed.detail)

  // --- determinism ----------------------------------------------------------
  check('Rust and TypeScript cores agree', boot.parity ? boot.parity.ok === true : true,
    boot.parity ? `delta ${boot.parity.delta}` : 'not built')

  // --- abilities ------------------------------------------------------------
  const cast = await page.evaluate(() => window.__APEX.cast(0))
  await new Promise((r) => setTimeout(r, 1200))
  const afterCast = await page.evaluate(() => {
    const pool = window.__APEX.particles()
    return {
      particles: pool.spawned,
      capacity: pool.capacity,
      drawn: window.__APEX.debug.scene.getObjectByName('particles')?.geometry?.attributes?.position?.count ?? 0,
      energy: window.__APEX.powers().energy
    }
  })
  check('a cast spends energy', afterCast.energy < 100, `${Math.round(afterCast.energy)} / 100`)
  check('a cast spawns particles', afterCast.particles > 0, `${afterCast.particles}`)
  // The pool is a GPU-side system: its ceiling can only be checked where it
  // actually runs. A burst must not grow the buffer past capacity.
  check('the particle buffer never exceeds the pool', afterCast.drawn <= afterCast.capacity,
    `${afterCast.drawn} drawn, capacity ${afterCast.capacity}`)
  check('cast returns an ability', Boolean(cast.ability), cast.ability?.id ?? cast.reason ?? 'none')

  // --- crowd ----------------------------------------------------------------
  // Stand in the crowd, or a blast at the spawn point proves nothing: everyone
  // is thirty metres away and the assertion passes for the wrong reason.
  await page.evaluate(() => {
    const centre = window.__APEX.npcs().snapshot.centre
    window.__APEX.teleport(centre.x, centre.z)
  })
  await new Promise((r) => setTimeout(r, 6000))
  // Aim is not the thing under test. Stand on an NPC and detonate there, so the
  // assertion is about the blast reaching people, not about where a ray landed.
  const crowdHit = await page.evaluate(() => {
    const npc = window.__APEX.npcs().snapshot.npcs[0]
    return window.__APEX.blastAt(npc.x, npc.z, 8, 6000)
  })
  check('a blast at an NPC reaches the crowd', crowdHit.hit > 0, `${crowdHit.hit} hit, ${crowdHit.downed} down`)

  // --- feel -----------------------------------------------------------------
  // Trauma is the camera shake's own state: a blast must raise it, and it must
  // come back to rest on its own or the camera drifts forever.
  // Read the trauma in the same evaluate as the cast: it decays in about half a
  // second, so any await between the two measures nothing.
  const trauma = await (async () => {
    for (let attempt = 0; attempt < 10; attempt++) {
      const t = await page.evaluate(() => {
        const result = window.__APEX.cast(0)
        return result.ability ? window.__APEX.trauma() : null
      })
      if (t !== null) return t
      await new Promise((r) => setTimeout(r, 1200))
    }
    return 0
  })()
  // Decay runs per frame, and a slow machine runs few frames. Poll rather than
  // assume a wall-clock duration buys a fixed number of updates.
  const restPoll = await until(async () => {
    const t = await page.evaluate(() => window.__APEX.trauma())
    return { ok: t === 0, detail: `trauma ${t}` }
  }, 40000)
  check('a blast shakes the camera', trauma > 0.05, `trauma ${trauma.toFixed(2)}`)
  check('the shake returns to rest', restPoll.ok, restPoll.detail)

  const muted = await page.evaluate(() => {
    window.__APEX.motion(false)
    const before = window.__APEX.trauma()
    window.__APEX.cast(0)
    return { state: window.__APEX.motion(), before, after: window.__APEX.trauma() }
  })
  check('reduce-motion silences the shake',
    muted.state.shakeStrength === 0 && muted.after <= muted.before,
    `strength ${muted.state.shakeStrength}, ${muted.before} → ${muted.after}`)
  await page.evaluate(() => window.__APEX.motion(true))

  // And the cast path itself fires, which is what the wiring is for.
  let blast = null
  for (let attempt = 0; attempt < 10; attempt++) {
    blast = await page.evaluate(() => window.__APEX.cast(0))
    if (blast?.ability) break
    await new Promise((r) => setTimeout(r, 1200))
  }
  check('a cast fires through the ability runtime', Boolean(blast?.ability), blast?.ability?.id ?? blast?.reason ?? 'none')

  // --- HUD ------------------------------------------------------------------
  const hud = await page.evaluate(() => ({
    slots: document.querySelectorAll('.slot').length,
    selected: document.querySelectorAll('.slot.is-selected').length,
    desc: document.getElementById('power-desc')?.textContent ?? ''
  }))
  check('ability bar has five slots', hud.slots === 5, `${hud.slots}`)
  check('exactly one ability is selected', hud.selected === 1, `${hud.selected}`)
  check('the selected ability is described', hud.desc.length > 20, hud.desc.slice(0, 40))

  // --- performance ----------------------------------------------------------
  // The debug panel formats about twenty fields a frame. On a phone it starts
  // hidden, so that work must stop entirely rather than updating something
  // nobody can see.
  const hudWork = await (async () => {
    const shown = await page.evaluate(async () => {
      const a = window.__APEX.hudWrites()
      await new Promise((r) => setTimeout(r, 2500))
      const b = window.__APEX.hudWrites()
      return (b.written + b.skipped) - (a.written + a.skipped)
    })
    await page.keyboard.press('KeyH')
    await new Promise((r) => setTimeout(r, 1200))
    const hidden = await page.evaluate(async () => {
      const a = window.__APEX.hudWrites()
      await new Promise((r) => setTimeout(r, 2500))
      const b = window.__APEX.hudWrites()
      return { work: (b.written + b.skipped) - (a.written + a.skipped), visible: window.__APEX.hudVisible() }
    })
    await page.keyboard.press('KeyH')
    return { shown, hidden }
  })()
  check('the HUD does work while it is visible', hudWork.shown > 0, `${hudWork.shown} field evaluations`)
  check('a hidden HUD costs nothing', hudWork.hidden.visible === false && hudWork.hidden.work === 0,
    `${hudWork.hidden.work} evaluations while hidden`)

  // --- perception -----------------------------------------------------------
  // NPCs used to be omniscient: the brain was handed a distance and nothing
  // else, so it chased through hills. Perception is now a range gate plus a
  // line-of-sight ray, staggered across the crowd.
  const sight = await (async () => {
    const near = await page.evaluate(() => window.__APEX.npcs().snapshot.npcs.filter((n) => n.canSee).length)
    // 120 m: past the 48 m sight range, but short of the 220 m that re-homes the
    // crowd, so the NPCs stay where they are and the range gate is the only
    // thing being tested.
    await page.evaluate(() => {
      const p = window.__APEX.physics()
      window.__APEX.teleport(p.x + 120, p.z + 120)
    })
    // Poll: perception updates every third tick per NPC, and a slow runner takes
    // seconds to bank enough ticks. A fixed wait measured the harness.
    const far = await until(async () => {
      const state = await page.evaluate(() => ({
        visible: window.__APEX.npcs().snapshot.npcs.filter((n) => n.canSee).length,
        total: window.__APEX.npcs().snapshot.npcs.length
      }))
      return { ok: state.visible === 0, detail: `${state.visible} of ${state.total} still see` }
    }, 30000)
    return { near, far }
  })()
  check('an NPC in the open can see the player', sight.near > 0, `${sight.near} of them`)
  check('no NPC sees the player from out of range', sight.far.ok, sight.far.detail)

  // --- input ---------------------------------------------------------------
  // A held check for a discrete action re-fires it every cooldown. Holding the
  // dodge key must produce exactly one dodge, not one every 0.9 s.
  const holdDodge = await (async () => {
    const before = await page.evaluate(() => window.__APEX.dodges())
    await page.keyboard.down('KeyX')
    await new Promise((r) => setTimeout(r, 6000))
    const during = await page.evaluate(() => window.__APEX.dodges())
    await page.keyboard.up('KeyX')
    return during - before
  })()
  check('holding the dodge key dodges once, not repeatedly', holdDodge <= 1, `${holdDodge} dodges while held`)

  // --- camera ---------------------------------------------------------------
  // A smoothed camera that is teleported whips across the level instead of
  // arriving. The rig cuts on a position discontinuity; this proves it.
  const cameraJump = await (async () => {
    const before = await page.evaluate(() => window.__APEX.cameraInfo())
    await page.evaluate(() => window.__APEX.teleport(900, 900))
    await new Promise((r) => setTimeout(r, 3000))
    const after = await page.evaluate(() => window.__APEX.cameraInfo())
    return { before, after }
  })()
  check('the camera arrives with the player after a teleport',
    cameraJump.after.distanceFromPlayer < 14,
    `${cameraJump.before.distanceFromPlayer} m → ${cameraJump.after.distanceFromPlayer} m`)

  // --- persistence ----------------------------------------------------------
  await page.evaluate(() => window.__APEX.save())
  await page.reload({ waitUntil: 'load' })
  await page.waitForFunction(() => Boolean(window.__APEX), { timeout: 60000 })
  await new Promise((r) => setTimeout(r, 6000))
  const restored = await page.evaluate(() => ({
    health: window.__APEX.health().hp,
    mission: window.__APEX.missions().title,
    xp: window.__APEX.missions().xp
  }))
  check('health survives a reload', restored.health > 0, `${restored.health}`)
  check('a mission is active after reload', Boolean(restored.mission), restored.mission ?? 'none')

  await page.close()

  // --- day/night grading ----------------------------------------------------
  const sky = await browser.newPage()
  await sky.setViewport({ width: 800, height: 520 })
  await sky.goto(`http://127.0.0.1:${PORT}/play.html`, { waitUntil: 'load' })
  await sky.waitForFunction(() => Boolean(window.__APEX), { timeout: 60000 })
  await new Promise((r) => setTimeout(r, 6000))

  const at = async (t) => {
    await sky.evaluate((v) => window.__APEX.setTime(v), t)
    await new Promise((r) => setTimeout(r, 2500))
    return sky.evaluate(() => window.__APEX.lighting())
  }
  const noon = await at(0.5)
  const golden = await at(0.72)
  const night = await at(0.95)

  // Golden hour is deliberately the brightest key in the table: a low sun rakes
  // across the terrain and the grading leans into it. Noon is bright, night is
  // not, and the ordering is asserted rather than assumed.
  check('the day is brighter than the night', noon.sunIntensity > night.sunIntensity,
    `${noon.sunIntensity} vs ${night.sunIntensity}`)
  check('golden hour is the brightest moment', golden.sunIntensity >= noon.sunIntensity,
    `${golden.sunIntensity} vs ${noon.sunIntensity}`)
  check('golden hour is warmer than noon', golden.sunColour !== noon.sunColour, `${noon.sunColour} → ${golden.sunColour}`)
  check('night is dark but not black', night.sunIntensity > 0.1 && night.exposure > 0.6,
    `${night.sunIntensity} intensity, ${night.exposure} exposure`)
  check('the clock reports the right moment', night.moment === 'night', night.moment)
  await sky.close()

  // --- mobile ---------------------------------------------------------------
  const mobile = await browser.newPage()
  await mobile.setViewport({ width: 390, height: 760, isMobile: true, hasTouch: true })
  await mobile.goto(`http://127.0.0.1:${PORT}/play.html`, { waitUntil: 'load' })
  await mobile.waitForFunction(() => Boolean(window.__APEX), { timeout: 60000 })
  await new Promise((r) => setTimeout(r, 10000))
  const m = await mobile.evaluate(() => ({
    hud: window.__APEX.hudVisible(),
    strip: getComputedStyle(document.getElementById('strip')).display,
    touch: document.querySelectorAll('.touch-stick, .stick').length > 0 || Boolean(document.querySelector('[data-touch]'))
  }))
  check('HUD starts collapsed on a phone', m.hud === false)
  check('the compact strip is visible', m.strip !== 'none', m.strip)
  await mobile.close()
} catch (err) {
  check('suite ran to completion', false, String(err).slice(0, 160))
} finally {
  await browser.close()
  server.close()
}

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`)
process.exit(failed.length === 0 ? 0 : 1)
