import test from 'node:test'
import assert from 'node:assert/strict'
import { buildHumanoid, DEFAULT_HUMANOID } from '../.test-build/render/humanoid.js'

/**
 * The figure the crowd and the preview use.
 *
 * These are the properties that make it read as a person rather than a stack of
 * boxes: it has a colour per part, its feet sit on y = 0, it is roughly human
 * height, and it is wider across the shoulders than it is deep.
 */
test('the figure carries a colour per vertex', () => {
  const g = buildHumanoid()
  const colour = g.getAttribute('color')
  assert.ok(colour, 'no colour attribute: every part would render the same white')
  assert.equal(colour.count, g.getAttribute('position').count)
})

test('the feet sit on the ground plane', () => {
  const g = buildHumanoid()
  g.computeBoundingBox()
  const box = g.boundingBox
  assert.ok(Math.abs(box.min.y) < 0.02, `feet at ${box.min.y.toFixed(3)} m, not 0`)
})

test('it is roughly human height', () => {
  const g = buildHumanoid()
  g.computeBoundingBox()
  const height = g.boundingBox.max.y - g.boundingBox.min.y
  assert.ok(height > 1.6 && height < 2.1, `${height.toFixed(2)} m tall`)
})

test('it is wider than it is deep, like a person', () => {
  const g = buildHumanoid()
  g.computeBoundingBox()
  const box = g.boundingBox
  const width = box.max.x - box.min.x
  const depth = box.max.z - box.min.z
  assert.ok(width > depth * 1.3, `${width.toFixed(2)} wide vs ${depth.toFixed(2)} deep`)
})

test('the face is on -Z, the side the camera never sees', () => {
  // The eyes are the darkest thing on the figure. They must be in front of the
  // head, which the D15 convention puts on -Z.
  const g = buildHumanoid()
  const pos = g.getAttribute('position')
  const col = g.getAttribute('color')
  let darkestZ = 0
  let darkest = Infinity
  for (let i = 0; i < pos.count; i++) {
    const luma = col.getX(i) * 0.3 + col.getY(i) * 0.6 + col.getZ(i) * 0.1
    if (luma < darkest) {
      darkest = luma
      darkestZ = pos.getZ(i)
    }
  }
  assert.ok(darkestZ < -0.1, `the darkest part sits at z ${darkestZ.toFixed(2)}, not on -Z`)
})

test('bulk widens the figure without changing its height', () => {
  const slim = buildHumanoid(DEFAULT_HUMANOID, 1)
  const heavy = buildHumanoid(DEFAULT_HUMANOID, 1.4)
  slim.computeBoundingBox()
  heavy.computeBoundingBox()
  const slimW = slim.boundingBox.max.x - slim.boundingBox.min.x
  const heavyW = heavy.boundingBox.max.x - heavy.boundingBox.min.x
  assert.ok(heavyW > slimW, `${heavyW.toFixed(2)} vs ${slimW.toFixed(2)} wide`)
  const slimH = slim.boundingBox.max.y - slim.boundingBox.min.y
  const heavyH = heavy.boundingBox.max.y - heavy.boundingBox.min.y
  assert.ok(Math.abs(slimH - heavyH) < 0.01, 'bulk changed the height')
})

test('the figure is cheap enough for a crowd', () => {
  const g = buildHumanoid()
  const tris = (g.getIndex()?.count ?? 0) / 3
  assert.ok(tris < 500, `${tris} triangles per figure`)
})
