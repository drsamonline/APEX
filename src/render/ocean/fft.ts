/**
 * In-place iterative radix-2 complex FFT.
 *
 * The whole ocean is this function, called 2N times per update. Written out
 * rather than imported because the dependency would be larger than the code,
 * and because a 64-point transform is not a place where a general library earns
 * its keep.
 */
export function fft1d(
  re: Float32Array,
  im: Float32Array,
  n: number,
  inverse: boolean,
  offset = 0,
  stride = 1
): void {
  const at = (i: number): number => offset + i * stride

  // Bit-reversal permutation.
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      const a = at(i)
      const b = at(j)
      let t = re[a]
      re[a] = re[b]
      re[b] = t
      t = im[a]
      im[a] = im[b]
      im[b] = t
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const angle = ((inverse ? 2 : -2) * Math.PI) / len
    const wRe = Math.cos(angle)
    const wIm = Math.sin(angle)
    for (let i = 0; i < n; i += len) {
      let curRe = 1
      let curIm = 0
      for (let k = 0; k < len / 2; k++) {
        const ia = at(i + k)
        const ib = at(i + k + len / 2)
        const aRe = re[ia]
        const aIm = im[ia]
        const bRe = re[ib] * curRe - im[ib] * curIm
        const bIm = re[ib] * curIm + im[ib] * curRe

        re[ia] = aRe + bRe
        im[ia] = aIm + bIm
        re[ib] = aRe - bRe
        im[ib] = aIm - bIm

        const nextRe = curRe * wRe - curIm * wIm
        curIm = curRe * wIm + curIm * wRe
        curRe = nextRe
      }
    }
  }

  if (inverse) {
    for (let i = 0; i < n; i++) {
      const a = at(i)
      re[a] /= n
      im[a] /= n
    }
  }
}

/**
 * 2D inverse transform over an n×n row-major grid, in place.
 *
 * Runs directly on the source arrays with a stride: copying each row into a
 * scratch buffer first was most of the cost, and the transform is called three
 * times a frame.
 */
export function ifft2d(re: Float32Array, im: Float32Array, n: number): void {
  for (let y = 0; y < n; y++) fft1d(re, im, n, true, y * n, 1)
  for (let x = 0; x < n; x++) fft1d(re, im, n, true, x, n)
}
