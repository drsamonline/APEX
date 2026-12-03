import test from 'node:test'
import assert from 'node:assert/strict'
import { fft1d, ifft2d } from '../.test-build/render/ocean/fft.js'

const close = (a, b, eps = 1e-4) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`)

test('1D round trip returns the input', () => {
  const n = 16
  const re = Float32Array.from({ length: n }, (_, i) => Math.sin(i * 0.7) + i * 0.1)
  const im = new Float32Array(n)
  const original = Float32Array.from(re)

  fft1d(re, im, n, false)
  fft1d(re, im, n, true)

  for (let i = 0; i < n; i++) close(re[i], original[i])
})

test('a constant signal transforms to DC only', () => {
  const n = 8
  const re = new Float32Array(n).fill(3)
  const im = new Float32Array(n)
  fft1d(re, im, n, false)
  close(re[0], 24)
  for (let i = 1; i < n; i++) close(re[i], 0)
})

test('2D inverse of a DC-only grid is constant', () => {
  const n = 8
  const re = new Float32Array(n * n)
  const im = new Float32Array(n * n)
  re[0] = n * n // DC component
  ifft2d(re, im, n)
  for (let i = 0; i < n * n; i++) close(re[i], 1)
})

test('strided 1D equals contiguous on a row', () => {
  const n = 8
  const grid = Float32Array.from({ length: n * n }, (_, i) => Math.cos(i))
  const a = Float32Array.from(grid.subarray(0, n))
  const ai = new Float32Array(n)
  fft1d(a, ai, n, false)

  const b = Float32Array.from(grid)
  const bi = new Float32Array(n * n)
  fft1d(b, bi, n, false, 0, 1)

  for (let i = 0; i < n; i++) close(a[i], b[i])
})
