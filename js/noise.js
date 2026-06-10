"use strict";

/* Deterministic seeded noise used for terrain generation. */
const Noise = (function () {

  // Integer hash -> [0, 1). Deterministic for any (ix, iz, seed).
  function hash2(ix, iz, seed) {
    let n = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1013904223)) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    n = (n ^ (n >>> 16)) >>> 0;
    return n / 4294967296;
  }

  function hash3(ix, iy, iz, seed) {
    let n = (Math.imul(ix, 374761393) + Math.imul(iy, 217645177) +
             Math.imul(iz, 668265263) + Math.imul(seed, 1013904223)) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    n = (n ^ (n >>> 16)) >>> 0;
    return n / 4294967296;
  }

  function smooth(t) {
    return t * t * (3 - 2 * t);
  }

  // Smooth value noise in [0, 1].
  function value2(x, z, seed) {
    const ix = Math.floor(x), iz = Math.floor(z);
    const fx = x - ix, fz = z - iz;
    const a = hash2(ix, iz, seed);
    const b = hash2(ix + 1, iz, seed);
    const c = hash2(ix, iz + 1, seed);
    const d = hash2(ix + 1, iz + 1, seed);
    const u = smooth(fx), v = smooth(fz);
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  }

  // Fractal noise in [-1, 1].
  function fbm2(x, z, octaves, seed) {
    let amp = 1, freq = 1, sum = 0, norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * (value2(x * freq, z * freq, seed + i * 101) * 2 - 1);
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / norm;
  }

  return { hash2, hash3, value2, fbm2 };
})();
