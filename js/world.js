"use strict";

const CHUNK_SIZE = 16;
const WORLD_HEIGHT = 64;
const WATER_LEVEL = 26;

const BLOCK = {
  AIR: 0, GRASS: 1, DIRT: 2, STONE: 3, LOG: 4, LEAVES: 5, SAND: 6,
  WATER: 7, PLANKS: 8, COBBLE: 9, GLASS: 10, BEDROCK: 11, SNOW: 12
};

/*
 * tiles: atlas tile per face, in face order [+x, -x, +y(top), -y(bottom), +z, -z]
 * solid:  blocks player movement
 * opaque: hides the faces of neighbouring blocks
 */
const BLOCK_DEFS = {
  [BLOCK.AIR]:     { name: "Air",         solid: false, opaque: false },
  [BLOCK.GRASS]:   { name: "Grass",       solid: true,  opaque: true,  tiles: [1, 1, 0, 2, 1, 1] },
  [BLOCK.DIRT]:    { name: "Dirt",        solid: true,  opaque: true,  tiles: [2, 2, 2, 2, 2, 2] },
  [BLOCK.STONE]:   { name: "Stone",       solid: true,  opaque: true,  tiles: [3, 3, 3, 3, 3, 3] },
  [BLOCK.LOG]:     { name: "Wood",        solid: true,  opaque: true,  tiles: [5, 5, 6, 6, 5, 5] },
  [BLOCK.LEAVES]:  { name: "Leaves",      solid: true,  opaque: true,  tiles: [7, 7, 7, 7, 7, 7] },
  [BLOCK.SAND]:    { name: "Sand",        solid: true,  opaque: true,  tiles: [4, 4, 4, 4, 4, 4] },
  [BLOCK.WATER]:   { name: "Water",       solid: false, opaque: false, tiles: [10, 10, 10, 10, 10, 10] },
  [BLOCK.PLANKS]:  { name: "Planks",      solid: true,  opaque: true,  tiles: [8, 8, 8, 8, 8, 8] },
  [BLOCK.COBBLE]:  { name: "Cobblestone", solid: true,  opaque: true,  tiles: [9, 9, 9, 9, 9, 9] },
  [BLOCK.GLASS]:   { name: "Glass",       solid: true,  opaque: false, tiles: [11, 11, 11, 11, 11, 11] },
  [BLOCK.BEDROCK]: { name: "Bedrock",     solid: true,  opaque: true,  tiles: [12, 12, 12, 12, 12, 12] },
  [BLOCK.SNOW]:    { name: "Snow",        solid: true,  opaque: true,  tiles: [13, 13, 13, 13, 13, 13] }
};

/* Face geometry. corners: [x, y, z, u, v] with v=0 at the top of the tile. */
const FACES = [
  { dir: [1, 0, 0],  shade: 0.80, corners: [[1,0,0,0,1],[1,0,1,1,1],[1,1,1,1,0],[1,1,0,0,0]] },
  { dir: [-1, 0, 0], shade: 0.80, corners: [[0,0,1,0,1],[0,0,0,1,1],[0,1,0,1,0],[0,1,1,0,0]] },
  { dir: [0, 1, 0],  shade: 1.00, corners: [[0,1,0,0,0],[0,1,1,0,1],[1,1,1,1,1],[1,1,0,1,0]] },
  { dir: [0, -1, 0], shade: 0.55, corners: [[0,0,0,0,0],[1,0,0,1,0],[1,0,1,1,1],[0,0,1,0,1]] },
  { dir: [0, 0, 1],  shade: 0.70, corners: [[0,0,1,0,1],[1,0,1,1,1],[1,1,1,1,0],[0,1,1,0,0]] },
  { dir: [0, 0, -1], shade: 0.70, corners: [[1,0,0,0,1],[0,0,0,1,1],[0,1,0,1,0],[1,1,0,0,0]] }
];

class World {
  constructor(seed) {
    this.seed = seed | 0;
    this.chunks = new Map();          // "cx,cz" -> { cx, cz, data, dirty }
    this.edits = new Map();           // "cx,cz" -> Map(localIndex -> blockType)
    this.editsChanged = false;
  }

  key(cx, cz) { return cx + "," + cz; }

  getChunk(cx, cz) { return this.chunks.get(this.key(cx, cz)); }

  // Terrain height (y of the top solid block) for a world column.
  columnHeight(x, z) {
    const cont = Noise.fbm2(x * 0.005, z * 0.005, 4, this.seed);
    const hills = Noise.fbm2(x * 0.022, z * 0.022, 3, this.seed + 999);
    let h = Math.floor(30 + cont * 18 + hills * 5);
    if (h < 3) h = 3;
    if (h > WORLD_HEIGHT - 8) h = WORLD_HEIGHT - 8;
    return h;
  }

  // Deterministic tree test so chunks agree about trees near their borders.
  treeAt(x, z) {
    const r = Noise.hash2(x, z, this.seed ^ 0x5bd1);
    if (r < 0.982) return null;
    const h = this.columnHeight(x, z);
    if (h <= WATER_LEVEL + 1 || h >= 46) return null;
    return { h: h, trunk: 4 + Math.floor((r * 9973) % 3) };
  }

  generateChunk(cx, cz) {
    const k = this.key(cx, cz);
    if (this.chunks.has(k)) return this.chunks.get(k);

    const data = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT);
    const x0 = cx * CHUNK_SIZE, z0 = cz * CHUNK_SIZE;

    const put = function (wx, wy, wz, type, onlyAir) {
      if (wx < x0 || wx >= x0 + CHUNK_SIZE || wz < z0 || wz >= z0 + CHUNK_SIZE) return;
      if (wy < 1 || wy >= WORLD_HEIGHT) return;
      const i = (wx - x0) + ((wz - z0) << 4) + (wy << 8);
      if (onlyAir && data[i] !== 0) return;
      data[i] = type;
    };

    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const wx = x0 + lx, wz = z0 + lz;
        const h = this.columnHeight(wx, wz);

        let top, under;
        if (h >= 48) { top = (h >= 50) ? BLOCK.SNOW : BLOCK.STONE; under = BLOCK.STONE; }
        else if (h <= WATER_LEVEL + 1) { top = BLOCK.SAND; under = BLOCK.SAND; }
        else { top = BLOCK.GRASS; under = BLOCK.DIRT; }

        const base = lx + (lz << 4);
        data[base] = BLOCK.BEDROCK;                       // y = 0
        for (let y = 1; y <= h - 4; y++) data[base + (y << 8)] = BLOCK.STONE;
        for (let y = Math.max(1, h - 3); y < h; y++) data[base + (y << 8)] = under;
        data[base + (h << 8)] = top;
        for (let y = h + 1; y <= WATER_LEVEL; y++) data[base + (y << 8)] = BLOCK.WATER;
      }
    }

    // Trees — scan a margin so canopies from neighbouring chunks carry over.
    for (let tx = x0 - 2; tx < x0 + CHUNK_SIZE + 2; tx++) {
      for (let tz = z0 - 2; tz < z0 + CHUNK_SIZE + 2; tz++) {
        const tree = this.treeAt(tx, tz);
        if (!tree) continue;
        const th = tree.trunk;
        for (let dy = 1; dy <= th; dy++) put(tx, tree.h + dy, tz, BLOCK.LOG, false);
        for (let dy = th - 2; dy <= th + 1; dy++) {
          const r = (dy >= th) ? 1 : 2;
          for (let dx = -r; dx <= r; dx++) {
            for (let dz = -r; dz <= r; dz++) {
              if (dx === 0 && dz === 0 && dy <= th) continue;
              if (Math.abs(dx) === r && Math.abs(dz) === r &&
                  Noise.hash3(tx + dx, tree.h + dy, tz + dz, this.seed) < 0.5) continue;
              put(tx + dx, tree.h + dy, tz + dz, BLOCK.LEAVES, true);
            }
          }
        }
      }
    }

    // Re-apply player edits saved for this chunk.
    const chunkEdits = this.edits.get(k);
    if (chunkEdits) {
      for (const [idx, type] of chunkEdits) data[idx] = type;
    }

    const chunk = { cx: cx, cz: cz, data: data, dirty: true };
    this.chunks.set(k, chunk);

    // Neighbours meshed against missing chunks need a rebuild.
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = this.getChunk(cx + dx, cz + dz);
      if (n) n.dirty = true;
    }
    return chunk;
  }

  getBlock(x, y, z) {
    if (y < 0) return BLOCK.BEDROCK;
    if (y >= WORLD_HEIGHT) return BLOCK.AIR;
    const cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE);
    const chunk = this.chunks.get(this.key(cx, cz));
    if (!chunk) return BLOCK.AIR;
    return chunk.data[(x - cx * CHUNK_SIZE) + ((z - cz * CHUNK_SIZE) << 4) + (y << 8)];
  }

  setBlock(x, y, z, type) {
    if (y < 1 || y >= WORLD_HEIGHT) return false;
    const cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE);
    const chunk = this.chunks.get(this.key(cx, cz));
    if (!chunk) return false;
    const lx = x - cx * CHUNK_SIZE, lz = z - cz * CHUNK_SIZE;
    const idx = lx + (lz << 4) + (y << 8);
    chunk.data[idx] = type;
    chunk.dirty = true;

    const k = this.key(cx, cz);
    if (!this.edits.has(k)) this.edits.set(k, new Map());
    this.edits.get(k).set(idx, type);
    this.editsChanged = true;

    // Edits on a chunk border affect the neighbour's mesh too.
    const markDirty = (ncx, ncz) => {
      const n = this.getChunk(ncx, ncz);
      if (n) n.dirty = true;
    };
    if (lx === 0) markDirty(cx - 1, cz);
    if (lx === CHUNK_SIZE - 1) markDirty(cx + 1, cz);
    if (lz === 0) markDirty(cx, cz - 1);
    if (lz === CHUNK_SIZE - 1) markDirty(cx, cz + 1);
    return true;
  }

  isSolid(x, y, z) {
    const def = BLOCK_DEFS[this.getBlock(x, y, z)];
    return def ? def.solid : false;
  }

  // Highest solid, non-water block in a column (for spawning).
  surfaceY(x, z) {
    for (let y = WORLD_HEIGHT - 1; y > 0; y--) {
      const t = this.getBlock(x, y, z);
      if (t !== BLOCK.AIR && t !== BLOCK.WATER) return y;
    }
    return WATER_LEVEL;
  }

  serializeEdits() {
    const out = { seed: this.seed, edits: {} };
    for (const [k, m] of this.edits) out.edits[k] = Array.from(m.entries());
    return out;
  }

  loadEdits(saved) {
    for (const k in saved.edits) this.edits.set(k, new Map(saved.edits[k]));
  }
}

/*
 * Builds vertex/index arrays for one chunk. Pure data — GL upload happens in
 * main.js, which also makes this testable outside the browser.
 * Vertex layout: x, y, z, u, v, shade (6 floats).
 */
function buildChunkMesh(world, cx, cz) {
  const verts = [];
  const opaqueIdx = [];
  const waterIdx = [];
  const x0 = cx * CHUNK_SIZE, z0 = cz * CHUNK_SIZE;
  const chunk = world.getChunk(cx, cz);
  const inset = 0.5 / Textures.TILE;          // half-texel inset against bleeding
  const tileUV = 1 / Textures.TILES_PER_ROW;

  for (let y = 0; y < WORLD_HEIGHT; y++) {
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const type = chunk.data[lx + (lz << 4) + (y << 8)];
        if (type === BLOCK.AIR) continue;
        const def = BLOCK_DEFS[type];
        const wx = x0 + lx, wz = z0 + lz;
        const isWater = type === BLOCK.WATER;
        const surfaceWater = isWater && world.getBlock(wx, y + 1, wz) !== BLOCK.WATER;

        for (let f = 0; f < 6; f++) {
          const face = FACES[f];
          const nt = world.getBlock(wx + face.dir[0], y + face.dir[1], wz + face.dir[2]);
          let draw;
          if (isWater) {
            draw = nt === BLOCK.AIR || (nt !== BLOCK.WATER && !BLOCK_DEFS[nt].opaque);
          } else {
            draw = !BLOCK_DEFS[nt].opaque && nt !== type;
          }
          if (!draw) continue;

          const tile = def.tiles[f];
          const tu = tile % Textures.TILES_PER_ROW;
          const tv = Math.floor(tile / Textures.TILES_PER_ROW);
          const base = verts.length / 6;

          for (const c of face.corners) {
            let cy = c[1];
            if (surfaceWater && cy === 1) cy = 0.875;   // sunken water surface
            const u = inset + c[3] * (1 - 2 * inset);
            const v = inset + c[4] * (1 - 2 * inset);
            verts.push(wx + c[0], y + cy, wz + c[2], (tu + u) * tileUV, (tv + v) * tileUV, face.shade);
          }
          const target = isWater ? waterIdx : opaqueIdx;
          target.push(base, base + 1, base + 2, base, base + 2, base + 3);
        }
      }
    }
  }

  return {
    verts: new Float32Array(verts),
    opaque: new Uint32Array(opaqueIdx),
    water: new Uint32Array(waterIdx)
  };
}
