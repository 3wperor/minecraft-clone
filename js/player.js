"use strict";

const PLAYER_HALF_W = 0.3;
const PLAYER_HEIGHT = 1.8;
const PLAYER_EYE = 1.62;

class Player {
  constructor(world, x, z) {
    this.world = world;
    this.spawn = { x: x, z: z };
    this.pos = { x: x, y: 0, z: z };
    this.vel = { x: 0, y: 0, z: 0 };
    this.yaw = 0;
    this.pitch = -0.15;
    this.fly = false;
    this.onGround = false;
    this.respawn();
  }

  respawn() {
    this.pos.x = this.spawn.x;
    this.pos.z = this.spawn.z;
    this.pos.y = this.world.surfaceY(Math.floor(this.spawn.x), Math.floor(this.spawn.z)) + 1.5;
    this.vel.x = this.vel.y = this.vel.z = 0;
  }

  eyePos() {
    return [this.pos.x, this.pos.y + PLAYER_EYE, this.pos.z];
  }

  lookDir() {
    const cp = Math.cos(this.pitch);
    return [-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp];
  }

  inWater() {
    return this.world.getBlock(
      Math.floor(this.pos.x), Math.floor(this.pos.y + 0.4), Math.floor(this.pos.z)
    ) === BLOCK.WATER;
  }

  headInWater() {
    return this.world.getBlock(
      Math.floor(this.pos.x), Math.floor(this.pos.y + PLAYER_EYE), Math.floor(this.pos.z)
    ) === BLOCK.WATER;
  }

  update(dt, keys) {
    // Don't simulate until the chunk under the player exists.
    const cx = Math.floor(this.pos.x / CHUNK_SIZE), cz = Math.floor(this.pos.z / CHUNK_SIZE);
    if (!this.world.getChunk(cx, cz)) return;

    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    let fx = 0, fz = 0;
    if (keys.has("KeyW")) { fx -= sin; fz -= cos; }
    if (keys.has("KeyS")) { fx += sin; fz += cos; }
    if (keys.has("KeyA")) { fx -= cos; fz += sin; }
    if (keys.has("KeyD")) { fx += cos; fz -= sin; }
    const len = Math.hypot(fx, fz);
    if (len > 0) { fx /= len; fz /= len; }

    const water = this.inWater();

    if (this.fly) {
      const speed = 16;
      this.vel.x = fx * speed;
      this.vel.z = fz * speed;
      this.vel.y = 0;
      if (keys.has("Space")) this.vel.y += speed * 0.8;
      if (keys.has("ShiftLeft") || keys.has("ShiftRight")) this.vel.y -= speed * 0.8;
    } else if (water) {
      const speed = 3;
      this.vel.x = fx * speed;
      this.vel.z = fz * speed;
      this.vel.y -= 12 * dt;
      if (keys.has("Space")) this.vel.y = 4;
      if (this.vel.y < -4) this.vel.y = -4;
    } else {
      const speed = (keys.has("ControlLeft") || keys.has("ControlRight")) ? 7 : 4.5;
      this.vel.x = fx * speed;
      this.vel.z = fz * speed;
      this.vel.y -= 32 * dt;
      if (keys.has("Space") && this.onGround) this.vel.y = 9.2;
      if (this.vel.y < -50) this.vel.y = -50;
    }

    this.onGround = false;
    this.moveAxis(0, this.vel.x * dt);
    this.moveAxis(1, this.vel.y * dt);
    this.moveAxis(2, this.vel.z * dt);

    if (this.pos.y < -10) this.respawn();
  }

  // Move along one axis, then push back out of any solid voxel we entered.
  moveAxis(axis, amount) {
    if (amount === 0) return;
    const p = this.pos;
    if (axis === 0) p.x += amount;
    else if (axis === 1) p.y += amount;
    else p.z += amount;

    const eps = 0.001;
    const minX = Math.floor(p.x - PLAYER_HALF_W), maxX = Math.floor(p.x + PLAYER_HALF_W);
    const minY = Math.floor(p.y), maxY = Math.floor(p.y + PLAYER_HEIGHT);
    const minZ = Math.floor(p.z - PLAYER_HALF_W), maxZ = Math.floor(p.z + PLAYER_HALF_W);

    for (let bx = minX; bx <= maxX; bx++) {
      for (let by = minY; by <= maxY; by++) {
        for (let bz = minZ; bz <= maxZ; bz++) {
          if (!this.world.isSolid(bx, by, bz)) continue;
          if (axis === 0) {
            p.x = amount > 0 ? bx - PLAYER_HALF_W - eps : bx + 1 + PLAYER_HALF_W + eps;
            this.vel.x = 0;
          } else if (axis === 1) {
            if (amount > 0) {
              p.y = by - PLAYER_HEIGHT - eps;
            } else {
              p.y = by + 1 + eps;
              this.onGround = true;
            }
            this.vel.y = 0;
          } else {
            p.z = amount > 0 ? bz - PLAYER_HALF_W - eps : bz + 1 + PLAYER_HALF_W + eps;
            this.vel.z = 0;
          }
          return;
        }
      }
    }
  }
}
