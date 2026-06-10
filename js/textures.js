"use strict";

/*
 * Procedurally generated 4x4 texture atlas (16px tiles, 64px canvas).
 * No image assets needed — everything is drawn pixel by pixel.
 *
 * Tile indices:
 *  0 grass top   1 grass side  2 dirt      3 stone
 *  4 sand        5 log side    6 log top   7 leaves
 *  8 planks      9 cobble     10 water    11 glass
 * 12 bedrock    13 snow
 */
const Textures = (function () {
  const TILE = 16;
  const TILES_PER_ROW = 4;
  const SIZE = TILE * TILES_PER_ROW;

  // mulberry32 PRNG so the atlas is identical on every load
  function makeRand(seed) {
    let s = seed | 0;
    return function () {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function vary(rand, base, amount) {
    return base.map(function (c) {
      return Math.max(0, Math.min(255, Math.round(c + (rand() - 0.5) * 2 * amount)));
    });
  }

  // Fills tile (tx, ty) using fn(px, py, rand) -> [r, g, b, a]
  function fillTile(ctx, tileIndex, fn) {
    const tx = tileIndex % TILES_PER_ROW;
    const ty = Math.floor(tileIndex / TILES_PER_ROW);
    const rand = makeRand(tileIndex * 7919 + 13);
    const img = ctx.createImageData(TILE, TILE);
    for (let py = 0; py < TILE; py++) {
      for (let px = 0; px < TILE; px++) {
        const c = fn(px, py, rand);
        const i = (py * TILE + px) * 4;
        img.data[i] = c[0];
        img.data[i + 1] = c[1];
        img.data[i + 2] = c[2];
        img.data[i + 3] = c.length > 3 ? c[3] : 255;
      }
    }
    ctx.putImageData(img, tx * TILE, ty * TILE);
  }

  function createAtlas() {
    const canvas = document.createElement("canvas");
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext("2d");

    // 0: grass top
    fillTile(ctx, 0, function (px, py, rand) {
      return vary(rand, [88, 152, 56], 14);
    });

    // 1: grass side — dirt with an uneven grass strip on top
    fillTile(ctx, 1, function (px, py, rand) {
      const depth = 3 + Math.floor(Noise.hash2(px, 0, 42) * 2.5);
      if (py < depth) return vary(rand, [88, 152, 56], 14);
      return vary(rand, [134, 96, 67], 14);
    });

    // 2: dirt
    fillTile(ctx, 2, function (px, py, rand) {
      const c = vary(rand, [134, 96, 67], 16);
      if (rand() > 0.92) return vary(rand, [100, 70, 48], 10);
      return c;
    });

    // 3: stone
    fillTile(ctx, 3, function (px, py, rand) {
      const n = Noise.value2(px * 0.5, py * 0.5, 333);
      const base = 116 + Math.round(n * 24);
      return vary(rand, [base, base, base + 2], 8);
    });

    // 4: sand
    fillTile(ctx, 4, function (px, py, rand) {
      return vary(rand, [219, 207, 160], 10);
    });

    // 5: log side — vertical bark stripes
    fillTile(ctx, 5, function (px, py, rand) {
      const stripe = Noise.hash2(px, 0, 7) * 30;
      return vary(rand, [104 - stripe * 0.6, 82 - stripe * 0.5, 50 - stripe * 0.3], 8);
    });

    // 6: log top — growth rings
    fillTile(ctx, 6, function (px, py, rand) {
      const dx = px - 7.5, dy = py - 7.5;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > 7.2) return vary(rand, [104, 82, 50], 8);
      const ring = Math.floor(d * 1.4) % 2;
      return ring ? vary(rand, [176, 142, 92], 8) : vary(rand, [150, 118, 72], 8);
    });

    // 7: leaves
    fillTile(ctx, 7, function (px, py, rand) {
      if (rand() > 0.85) return vary(rand, [38, 84, 28], 10);
      return vary(rand, [58, 118, 40], 16);
    });

    // 8: planks — horizontal boards
    fillTile(ctx, 8, function (px, py, rand) {
      const board = Math.floor(py / 4);
      if (py % 4 === 0) return vary(rand, [126, 100, 60], 6);
      const seamX = (board * 7 + 3) % TILE;
      if (px === seamX) return vary(rand, [132, 106, 64], 6);
      return vary(rand, [176, 142, 86], 10);
    });

    // 9: cobblestone — voronoi-ish cells
    const pts = [];
    const prand = makeRand(555);
    for (let i = 0; i < 6; i++) pts.push([prand() * TILE, prand() * TILE, 110 + prand() * 40]);
    fillTile(ctx, 9, function (px, py, rand) {
      let d1 = 1e9, d2 = 1e9, shade = 128;
      for (const p of pts) {
        // wrap distances so the texture tiles seamlessly
        let ddx = Math.abs(px - p[0]); if (ddx > TILE / 2) ddx = TILE - ddx;
        let ddy = Math.abs(py - p[1]); if (ddy > TILE / 2) ddy = TILE - ddy;
        const d = ddx * ddx + ddy * ddy;
        if (d < d1) { d2 = d1; d1 = d; shade = p[2]; }
        else if (d < d2) { d2 = d; }
      }
      if (Math.sqrt(d2) - Math.sqrt(d1) < 1.2) return vary(rand, [72, 72, 74], 6);
      return vary(rand, [shade, shade, shade + 3], 8);
    });

    // 10: water
    fillTile(ctx, 10, function (px, py, rand) {
      const n = Noise.value2(px * 0.6, py * 0.6, 777) * 30;
      return vary(rand, [40 + n * 0.4, 92 + n * 0.6, 200 + n], 6);
    });

    // 11: glass — transparent with a border and a few streaks
    fillTile(ctx, 11, function (px, py, rand) {
      const border = px === 0 || py === 0 || px === TILE - 1 || py === TILE - 1;
      if (border) return [200, 230, 240, 255];
      if (px - py === 4 || px - py === 5) return [225, 245, 250, 255];
      return [0, 0, 0, 0];
    });

    // 12: bedrock
    fillTile(ctx, 12, function (px, py, rand) {
      const n = Noise.value2(px * 0.8, py * 0.8, 911);
      const v = 40 + Math.round(n * 50);
      return vary(rand, [v, v, v], 12);
    });

    // 13: snow
    fillTile(ctx, 13, function (px, py, rand) {
      return vary(rand, [238, 242, 248], 6);
    });

    return canvas;
  }

  return { createAtlas: createAtlas, TILE: TILE, TILES_PER_ROW: TILES_PER_ROW };
})();
