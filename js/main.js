"use strict";

(function () {
  // ---------------------------------------------------------------- GL setup
  const canvas = document.getElementById("game");
  const gl = canvas.getContext("webgl2", { antialias: true });
  if (!gl) {
    document.getElementById("glError").hidden = false;
    return;
  }

  // ------------------------------------------------------------ seed & save
  const SAVE_KEY = "blockcraft-save-v1";
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(SAVE_KEY) || "null"); } catch (e) { /* corrupt save */ }

  const params = new URLSearchParams(location.search);
  let seed;
  if (params.has("seed")) seed = parseInt(params.get("seed"), 10) | 0;
  else if (saved && typeof saved.seed === "number") seed = saved.seed;
  else seed = (Math.random() * 0x7fffffff) | 0;

  const world = new World(seed);
  if (saved && saved.seed === seed && saved.edits) world.loadEdits(saved);
  document.getElementById("seedInfo").textContent = "World seed: " + seed;

  // --------------------------------------------------------------- shaders
  const BLOCK_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aUv;
layout(location=2) in float aShade;
uniform mat4 uMvp;
out vec2 vUv;
out float vShade;
out vec3 vPos;
void main() {
  gl_Position = uMvp * vec4(aPos, 1.0);
  vUv = aUv;
  vShade = aShade;
  vPos = aPos;
}`;

  const BLOCK_FS = `#version 300 es
precision mediump float;
in vec2 vUv;
in float vShade;
in vec3 vPos;
uniform sampler2D uTex;
uniform vec3 uCam;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
uniform float uAlpha;
out vec4 outColor;
void main() {
  vec4 c = texture(uTex, vUv);
  if (c.a < 0.5) discard;
  vec3 col = c.rgb * vShade;
  float d = distance(vPos, uCam);
  float f = clamp((d - uFogNear) / (uFogFar - uFogNear), 0.0, 1.0);
  outColor = vec4(mix(col, uFogColor, f), uAlpha);
}`;

  const LINE_VS = `#version 300 es
layout(location=0) in vec3 aPos;
uniform mat4 uMvp;
uniform vec3 uOffset;
void main() {
  gl_Position = uMvp * vec4(aPos * 1.002 - 0.001 + uOffset, 1.0);
}`;

  const LINE_FS = `#version 300 es
precision mediump float;
uniform vec4 uColor;
out vec4 outColor;
void main() { outColor = uColor; }`;

  function compileShader(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error("Shader compile error: " + gl.getShaderInfoLog(sh));
    }
    return sh;
  }

  function makeProgram(vsSrc, fsSrc) {
    const prog = gl.createProgram();
    gl.attachShader(prog, compileShader(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(prog, compileShader(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error("Program link error: " + gl.getProgramInfoLog(prog));
    }
    return prog;
  }

  const blockProg = makeProgram(BLOCK_VS, BLOCK_FS);
  const blockUni = {
    mvp: gl.getUniformLocation(blockProg, "uMvp"),
    tex: gl.getUniformLocation(blockProg, "uTex"),
    cam: gl.getUniformLocation(blockProg, "uCam"),
    fogColor: gl.getUniformLocation(blockProg, "uFogColor"),
    fogNear: gl.getUniformLocation(blockProg, "uFogNear"),
    fogFar: gl.getUniformLocation(blockProg, "uFogFar"),
    alpha: gl.getUniformLocation(blockProg, "uAlpha")
  };

  const lineProg = makeProgram(LINE_VS, LINE_FS);
  const lineUni = {
    mvp: gl.getUniformLocation(lineProg, "uMvp"),
    offset: gl.getUniformLocation(lineProg, "uOffset"),
    color: gl.getUniformLocation(lineProg, "uColor")
  };

  // ------------------------------------------------------------- matrices
  function mat4Identity() {
    const m = new Float32Array(16);
    m[0] = m[5] = m[10] = m[15] = 1;
    return m;
  }

  // out = a * b (column-major)
  function mat4Mul(a, b) {
    const out = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
        out[c * 4 + r] = s;
      }
    }
    return out;
  }

  function mat4Perspective(fovy, aspect, near, far) {
    const m = new Float32Array(16);
    const f = 1 / Math.tan(fovy / 2);
    m[0] = f / aspect;
    m[5] = f;
    m[10] = (far + near) / (near - far);
    m[11] = -1;
    m[14] = (2 * far * near) / (near - far);
    return m;
  }

  function mat4RotX(t) {
    const m = mat4Identity();
    const c = Math.cos(t), s = Math.sin(t);
    m[5] = c; m[6] = s; m[9] = -s; m[10] = c;
    return m;
  }

  function mat4RotY(t) {
    const m = mat4Identity();
    const c = Math.cos(t), s = Math.sin(t);
    m[0] = c; m[2] = -s; m[8] = s; m[10] = c;
    return m;
  }

  function mat4Translate(x, y, z) {
    const m = mat4Identity();
    m[12] = x; m[13] = y; m[14] = z;
    return m;
  }

  // --------------------------------------------------------------- texture
  const atlas = Textures.createAtlas();
  const atlasTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, atlasTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  // ---------------------------------------------------------- chunk meshes
  const meshes = new Map(); // "cx,cz" -> { vbo, opaque:{vao,ibo}|null, nOpaque, water:{vao,ibo}|null, nWater }

  function makeVao(vbo, indices) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 24, 20);
    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao: vao, ibo: ibo };
  }

  function deleteMesh(m) {
    gl.deleteBuffer(m.vbo);
    if (m.opaque) { gl.deleteVertexArray(m.opaque.vao); gl.deleteBuffer(m.opaque.ibo); }
    if (m.water) { gl.deleteVertexArray(m.water.vao); gl.deleteBuffer(m.water.ibo); }
  }

  function uploadChunkMesh(cx, cz) {
    const key = world.key(cx, cz);
    const old = meshes.get(key);
    if (old) { deleteMesh(old); meshes.delete(key); }

    const data = buildChunkMesh(world, cx, cz);
    if (data.opaque.length === 0 && data.water.length === 0) return;

    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data.verts, gl.STATIC_DRAW);

    meshes.set(key, {
      vbo: vbo,
      cx: cx, cz: cz,
      opaque: data.opaque.length ? makeVao(vbo, data.opaque) : null,
      nOpaque: data.opaque.length,
      water: data.water.length ? makeVao(vbo, data.water) : null,
      nWater: data.water.length
    });
  }

  // -------------------------------------------------------- chunk streaming
  const RENDER_DIST = 4;
  const chunkOffsets = [];
  for (let dx = -RENDER_DIST; dx <= RENDER_DIST; dx++) {
    for (let dz = -RENDER_DIST; dz <= RENDER_DIST; dz++) {
      if (dx * dx + dz * dz <= (RENDER_DIST + 0.5) * (RENDER_DIST + 0.5)) chunkOffsets.push([dx, dz]);
    }
  }
  chunkOffsets.sort((a, b) => (a[0] * a[0] + a[1] * a[1]) - (b[0] * b[0] + b[1] * b[1]));

  let frameCount = 0;

  function updateChunks() {
    const pcx = Math.floor(player.pos.x / CHUNK_SIZE);
    const pcz = Math.floor(player.pos.z / CHUNK_SIZE);

    let genBudget = 2;
    for (const [dx, dz] of chunkOffsets) {
      if (genBudget <= 0) break;
      if (!world.getChunk(pcx + dx, pcz + dz)) {
        world.generateChunk(pcx + dx, pcz + dz);
        genBudget--;
      }
    }

    let meshBudget = 2;
    for (const [dx, dz] of chunkOffsets) {
      if (meshBudget <= 0) break;
      const c = world.getChunk(pcx + dx, pcz + dz);
      if (c && c.dirty) {
        uploadChunkMesh(c.cx, c.cz);
        c.dirty = false;
        meshBudget--;
      }
    }

    // Periodically drop far-away chunks (edits are kept separately).
    if (frameCount % 120 === 0) {
      for (const [key, chunk] of world.chunks) {
        const d = Math.max(Math.abs(chunk.cx - pcx), Math.abs(chunk.cz - pcz));
        if (d > RENDER_DIST + 2) {
          world.chunks.delete(key);
          const m = meshes.get(key);
          if (m) { deleteMesh(m); meshes.delete(key); }
        }
      }
    }
  }

  // ------------------------------------------------------------ block picks
  function raycast(ox, oy, oz, dx, dy, dz, maxDist) {
    let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
    const stepX = dx > 0 ? 1 : -1;
    const stepY = dy > 0 ? 1 : -1;
    const stepZ = dz > 0 ? 1 : -1;
    const tDX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
    const tDY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
    const tDZ = dz !== 0 ? Math.abs(1 / dz) : Infinity;
    let tMaxX = dx !== 0 ? (dx > 0 ? (x + 1 - ox) : (ox - x)) * tDX : Infinity;
    let tMaxY = dy !== 0 ? (dy > 0 ? (y + 1 - oy) : (oy - y)) * tDY : Infinity;
    let tMaxZ = dz !== 0 ? (dz > 0 ? (z + 1 - oz) : (oz - z)) * tDZ : Infinity;
    let face = null;
    let t = 0;

    while (t <= maxDist) {
      const b = world.getBlock(x, y, z);
      if (b !== BLOCK.AIR && b !== BLOCK.WATER) {
        return { x: x, y: y, z: z, face: face, block: b };
      }
      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        x += stepX; t = tMaxX; tMaxX += tDX; face = [-stepX, 0, 0];
      } else if (tMaxY < tMaxZ) {
        y += stepY; t = tMaxY; tMaxY += tDY; face = [0, -stepY, 0];
      } else {
        z += stepZ; t = tMaxZ; tMaxZ += tDZ; face = [0, 0, -stepZ];
      }
    }
    return null;
  }

  function blockIntersectsPlayer(bx, by, bz) {
    const p = player.pos;
    return bx + 1 > p.x - PLAYER_HALF_W && bx < p.x + PLAYER_HALF_W &&
           by + 1 > p.y && by < p.y + PLAYER_HEIGHT &&
           bz + 1 > p.z - PLAYER_HALF_W && bz < p.z + PLAYER_HALF_W;
  }

  function pickTarget() {
    const eye = player.eyePos();
    const dir = player.lookDir();
    return raycast(eye[0], eye[1], eye[2], dir[0], dir[1], dir[2], 7);
  }

  function doBreak() {
    const hit = pickTarget();
    if (!hit || hit.block === BLOCK.BEDROCK) return;
    world.setBlock(hit.x, hit.y, hit.z, BLOCK.AIR);
    blip(160);
  }

  function doPlace() {
    const hit = pickTarget();
    if (!hit || !hit.face) return;
    const px = hit.x + hit.face[0], py = hit.y + hit.face[1], pz = hit.z + hit.face[2];
    const existing = world.getBlock(px, py, pz);
    if (existing !== BLOCK.AIR && existing !== BLOCK.WATER) return;
    if (blockIntersectsPlayer(px, py, pz)) return;
    if (world.setBlock(px, py, pz, HOTBAR[selected])) blip(320);
  }

  // ------------------------------------------------------------- highlight
  const cubeEdges = (function () {
    const c = [[0,0,0],[1,0,0],[1,0,1],[0,0,1],[0,1,0],[1,1,0],[1,1,1],[0,1,1]];
    const e = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
    const out = [];
    for (const [a, b] of e) out.push(...c[a], ...c[b]);
    return new Float32Array(out);
  })();
  const lineVao = gl.createVertexArray();
  gl.bindVertexArray(lineVao);
  const lineVbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, lineVbo);
  gl.bufferData(gl.ARRAY_BUFFER, cubeEdges, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  // ----------------------------------------------------------------- audio
  let audioCtx = null;
  function ensureAudio() {
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
  }
  function blip(freq) {
    if (!audioCtx) return;
    const t = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "square";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.06, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + 0.11);
  }

  // ------------------------------------------------------------------ world
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) world.generateChunk(dx, dz);
  }
  const player = new Player(world, 8.5, 8.5);

  // ------------------------------------------------------------------ input
  const keys = new Set();
  let locked = false;
  const mouseHeld = { 0: false, 2: false };
  let lastBreakTime = 0, lastPlaceTime = 0;

  const HOTBAR = [BLOCK.GRASS, BLOCK.DIRT, BLOCK.STONE, BLOCK.LOG, BLOCK.PLANKS,
                  BLOCK.LEAVES, BLOCK.SAND, BLOCK.COBBLE, BLOCK.GLASS];
  let selected = 2;

  const overlay = document.getElementById("overlay");
  document.getElementById("playBtn").addEventListener("click", function () {
    ensureAudio();
    canvas.requestPointerLock();
  });
  document.getElementById("newWorldBtn").addEventListener("click", function () {
    localStorage.removeItem(SAVE_KEY);
    location.href = location.pathname + "?seed=" + ((Math.random() * 0x7fffffff) | 0);
  });

  document.addEventListener("pointerlockchange", function () {
    locked = document.pointerLockElement === canvas;
    overlay.classList.toggle("hidden", locked);
    if (!locked) {
      keys.clear();
      mouseHeld[0] = mouseHeld[2] = false;
    }
  });

  document.addEventListener("mousemove", function (e) {
    if (!locked) return;
    player.yaw -= e.movementX * 0.0024;
    player.pitch -= e.movementY * 0.0024;
    const lim = Math.PI / 2 - 0.01;
    if (player.pitch > lim) player.pitch = lim;
    if (player.pitch < -lim) player.pitch = -lim;
  });

  canvas.addEventListener("mousedown", function (e) {
    if (!locked) return;
    ensureAudio();
    if (e.button === 0) { mouseHeld[0] = true; doBreak(); lastBreakTime = performance.now(); }
    if (e.button === 2) { mouseHeld[2] = true; doPlace(); lastPlaceTime = performance.now(); }
  });
  document.addEventListener("mouseup", function (e) {
    if (e.button === 0) mouseHeld[0] = false;
    if (e.button === 2) mouseHeld[2] = false;
  });
  document.addEventListener("contextmenu", function (e) { e.preventDefault(); });

  document.addEventListener("wheel", function (e) {
    if (!locked) return;
    selected = (selected + (e.deltaY > 0 ? 1 : -1) + HOTBAR.length) % HOTBAR.length;
    updateHotbar();
  }, { passive: true });

  document.addEventListener("keydown", function (e) {
    if (!locked) return;
    if (e.code === "Space" || e.code === "Tab") e.preventDefault();
    keys.add(e.code);
    if (e.code.startsWith("Digit")) {
      const n = parseInt(e.code.slice(5), 10);
      if (n >= 1 && n <= HOTBAR.length) { selected = n - 1; updateHotbar(); }
    }
    if (e.code === "KeyF") player.fly = !player.fly;
    if (e.code === "KeyR") player.respawn();
  });
  document.addEventListener("keyup", function (e) { keys.delete(e.code); });
  window.addEventListener("blur", function () { keys.clear(); });

  function repeatMouseActions(now) {
    if (mouseHeld[0] && now - lastBreakTime > 250) { doBreak(); lastBreakTime = now; }
    if (mouseHeld[2] && now - lastPlaceTime > 250) { doPlace(); lastPlaceTime = now; }
  }

  // ------------------------------------------------------------------- HUD
  const hotbarEl = document.getElementById("hotbar");
  const slotEls = [];
  for (let i = 0; i < HOTBAR.length; i++) {
    const slot = document.createElement("div");
    slot.className = "slot";
    const num = document.createElement("span");
    num.className = "num";
    num.textContent = String(i + 1);
    const icon = document.createElement("canvas");
    icon.width = 32;
    icon.height = 32;
    const ictx = icon.getContext("2d");
    ictx.imageSmoothingEnabled = false;
    const tile = BLOCK_DEFS[HOTBAR[i]].tiles[4];
    const tx = tile % Textures.TILES_PER_ROW, ty = Math.floor(tile / Textures.TILES_PER_ROW);
    ictx.drawImage(atlas, tx * Textures.TILE, ty * Textures.TILE, Textures.TILE, Textures.TILE, 0, 0, 32, 32);
    slot.appendChild(num);
    slot.appendChild(icon);
    hotbarEl.appendChild(slot);
    slotEls.push(slot);
  }
  function updateHotbar() {
    for (let i = 0; i < slotEls.length; i++) {
      slotEls[i].classList.toggle("selected", i === selected);
    }
  }
  updateHotbar();

  const debugEl = document.getElementById("debug");
  let fps = 0, fpsFrames = 0, fpsTime = 0;
  function updateHud(dt) {
    fpsFrames++;
    fpsTime += dt;
    if (fpsTime >= 0.5) {
      fps = Math.round(fpsFrames / fpsTime);
      fpsFrames = 0;
      fpsTime = 0;
    }
    const p = player.pos;
    debugEl.textContent =
      "FPS " + fps +
      "\nXYZ " + p.x.toFixed(1) + " / " + p.y.toFixed(1) + " / " + p.z.toFixed(1) +
      "\nChunks " + world.chunks.size + (player.fly ? "\nFLYING" : "") +
      "\nBlock: " + BLOCK_DEFS[HOTBAR[selected]].name;
  }

  // ------------------------------------------------------------------ save
  let lastSave = 0;
  function maybeSave(now) {
    if (!world.editsChanged || now - lastSave < 2000) return;
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(world.serializeEdits()));
      world.editsChanged = false;
      lastSave = now;
    } catch (e) { /* storage full or blocked */ }
  }
  window.addEventListener("beforeunload", function () {
    if (world.editsChanged) {
      try { localStorage.setItem(SAVE_KEY, JSON.stringify(world.serializeEdits())); } catch (e) {}
    }
  });

  // ---------------------------------------------------------------- render
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
  }
  window.addEventListener("resize", resize);
  resize();

  const SKY = [0.62, 0.80, 1.00];
  const WATER_FOG = [0.05, 0.20, 0.45];

  function render(hit) {
    const eye = player.eyePos();
    const underwater = player.headInWater();
    const fogColor = underwater ? WATER_FOG : SKY;
    const fogNear = underwater ? 2 : (RENDER_DIST - 1.6) * CHUNK_SIZE;
    const fogFar = underwater ? 16 : (RENDER_DIST + 0.4) * CHUNK_SIZE;

    const proj = mat4Perspective(70 * Math.PI / 180, canvas.width / canvas.height, 0.1, 400);
    let view = mat4Mul(mat4RotX(-player.pitch), mat4RotY(-player.yaw));
    view = mat4Mul(view, mat4Translate(-eye[0], -eye[1], -eye[2]));
    const mvp = mat4Mul(proj, view);

    gl.clearColor(fogColor[0], fogColor[1], fogColor[2], 1);
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.useProgram(blockProg);
    gl.uniformMatrix4fv(blockUni.mvp, false, mvp);
    gl.uniform3f(blockUni.cam, eye[0], eye[1], eye[2]);
    gl.uniform3f(blockUni.fogColor, fogColor[0], fogColor[1], fogColor[2]);
    gl.uniform1f(blockUni.fogNear, fogNear);
    gl.uniform1f(blockUni.fogFar, fogFar);
    gl.uniform1f(blockUni.alpha, 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.uniform1i(blockUni.tex, 0);

    for (const m of meshes.values()) {
      if (!m.opaque) continue;
      gl.bindVertexArray(m.opaque.vao);
      gl.drawElements(gl.TRIANGLES, m.nOpaque, gl.UNSIGNED_INT, 0);
    }

    if (hit) {
      gl.useProgram(lineProg);
      gl.uniformMatrix4fv(lineUni.mvp, false, mvp);
      gl.uniform3f(lineUni.offset, hit.x, hit.y, hit.z);
      gl.uniform4f(lineUni.color, 0.05, 0.05, 0.05, 0.9);
      gl.bindVertexArray(lineVao);
      gl.drawArrays(gl.LINES, 0, 24);
    }

    gl.useProgram(blockProg);
    gl.uniform1f(blockUni.alpha, 0.55);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    for (const m of meshes.values()) {
      if (!m.water) continue;
      gl.bindVertexArray(m.water.vao);
      gl.drawElements(gl.TRIANGLES, m.nWater, gl.UNSIGNED_INT, 0);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  // ------------------------------------------------------------- main loop
  let lastTime = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    frameCount++;

    updateChunks();
    if (locked) {
      player.update(dt, keys);
      repeatMouseActions(now);
    }
    const hit = locked ? pickTarget() : null;
    render(hit);
    updateHud(dt);
    maybeSave(now);

    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
