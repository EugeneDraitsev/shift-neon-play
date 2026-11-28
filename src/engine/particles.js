// GPU-Instanced 3D Particle System for Sparks, Gold, Ichor, Glass Shards & Shockwaves
import { randRange } from './math.js';

const MAX_PARTICLES = 1400;

export class ParticleSystem {
  constructor(gl) {
    this.gl = gl;
    this.particles = [];
    this.instanceData = new Float32Array(MAX_PARTICLES * 9); // center(3) + size(1) + color(4) + shape(1)

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    // Static quad corners (2 triangles)
    const corners = new Float32Array([
      -1, -1, 1, -1, 1, 1,
      -1, -1, 1, 1, -1, 1,
    ]);
    this.quadVBO = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadVBO);
    gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // Dynamic instance buffer
    this.instVBO = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instVBO);
    gl.bufferData(gl.ARRAY_BUFFER, this.instanceData.byteLength, gl.DYNAMIC_DRAW);

    const stride = 9 * 4;
    // aCenter (loc 1)
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 0);
    gl.vertexAttribDivisor(1, 1);
    // aSize (loc 2)
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, stride, 3 * 4);
    gl.vertexAttribDivisor(2, 1);
    // aColor (loc 3)
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, stride, 4 * 4);
    gl.vertexAttribDivisor(3, 1);
    // aShape (loc 4)
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 1, gl.FLOAT, false, stride, 8 * 4);
    gl.vertexAttribDivisor(4, 1);

    gl.bindVertexArray(null);
    this.vao = vao;
  }

  clear() {
    this.particles.length = 0;
  }

  spawn(opts) {
    if (this.particles.length >= MAX_PARTICLES) {
      this.particles.shift();
    }
    this.particles.push({
      x: opts.x || 0, y: opts.y || 0, z: opts.z || 0,
      vx: opts.vx || 0, vy: opts.vy || 0, vz: opts.vz || 0,
      size: opts.size ?? 0.08,
      endSize: opts.endSize ?? 0.01,
      r: opts.r ?? 1, g: opts.g ?? 0.8, b: opts.b ?? 0.4, a: opts.a ?? 1,
      life: opts.life ?? 0.6,
      maxLife: opts.life ?? 0.6,
      gravity: opts.gravity ?? -4.5,
      drag: opts.drag ?? 1.8,
      floorY: opts.floorY ?? -99,
      shape: opts.shape ?? 0, // 0 spark, 1 ring, 2 shard
    });
  }

  burstSparks(pos, count = 28, color = [1.8, 1.1, 0.35], floorY = 0.02) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = randRange(0.8, 3.8);
      this.spawn({
        x: pos[0] + randRange(-0.06, 0.06),
        y: pos[1] + randRange(0.0, 0.06),
        z: pos[2] + randRange(-0.06, 0.06),
        vx: Math.cos(a) * spd,
        vy: randRange(1.2, 4.2),
        vz: Math.sin(a) * spd,
        size: randRange(0.035, 0.095),
        endSize: 0.005,
        r: color[0] * randRange(0.85, 1.3),
        g: color[1] * randRange(0.85, 1.25),
        b: color[2] * randRange(0.85, 1.2),
        a: 1.0,
        life: randRange(0.32, 0.82),
        gravity: -8.5,
        drag: 1.4,
        floorY,
        shape: i % 4 === 0 ? 2 : 0,
      });
    }
  }

  burstIchor(pos, count = 34, floorY = 0.02) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = randRange(0.5, 3.2);
      const gold = i % 5 === 0;
      this.spawn({
        x: pos[0] + randRange(-0.1, 0.1),
        y: pos[1] + randRange(-0.05, 0.12),
        z: pos[2] + randRange(-0.1, 0.1),
        vx: Math.cos(a) * spd,
        vy: randRange(0.6, 3.1),
        vz: Math.sin(a) * spd,
        size: randRange(0.05, 0.14),
        endSize: 0.01,
        r: gold ? 1.8 : 0.25,
        g: gold ? 1.35 : 1.75,
        b: gold ? 0.45 : 1.35,
        a: 0.95,
        life: randRange(0.45, 1.05),
        gravity: -2.2,
        drag: 1.6,
        floorY,
        shape: i % 3 === 0 ? 2 : 0,
      });
    }
  }

  burstGlass(pos, count = 90) {
    for (let i = 0; i < count; i++) {
      this.spawn({
        x: pos[0] + randRange(-2.2, 2.2),
        y: pos[1] + randRange(-0.8, 1.4),
        z: pos[2] + randRange(-0.2, 0.2),
        vx: randRange(-3.5, 3.5),
        vy: randRange(0.5, 4.5),
        vz: randRange(-5.5, -1.2),
        size: randRange(0.08, 0.24),
        endSize: 0.04,
        r: 0.75, g: 1.45, b: 1.35, a: 0.92,
        life: randRange(0.9, 1.8),
        gravity: -6.5,
        drag: 0.5,
        floorY: -1.0,
        shape: 2,
      });
    }
  }

  ringShockwave(pos, color = [1.8, 1.35, 0.45], startSize = 0.15, endSize = 1.6, life = 0.42) {
    this.spawn({
      x: pos[0], y: pos[1], z: pos[2],
      vx: 0, vy: 0.05, vz: 0,
      size: startSize, endSize,
      r: color[0], g: color[1], b: color[2], a: 0.95,
      life, gravity: 0, drag: 0, shape: 1,
    });
  }

  update(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp;
      p.vy = p.vy * damp + p.gravity * dt;
      p.vz *= damp;

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      if (p.y < p.floorY && p.vy < 0) {
        p.y = p.floorY;
        p.vy = -p.vy * 0.42;
        p.vx *= 0.72;
        p.vz *= 0.72;
      }
    }
  }

  render(prog, viewProj, camRight, camUp) {
    const count = this.particles.length;
    if (count === 0) return;
    const gl = this.gl;
    const data = this.instanceData;

    for (let i = 0; i < count; i++) {
      const p = this.particles[i];
      const t = 1 - p.life / p.maxLife;
      const sz = p.size + (p.endSize - p.size) * t;
      const alpha = p.a * (1 - t * t);
      const o = i * 9;
      data[o] = p.x; data[o + 1] = p.y; data[o + 2] = p.z;
      data[o + 3] = sz;
      data[o + 4] = p.r; data[o + 5] = p.g; data[o + 6] = p.b; data[o + 7] = alpha;
      data[o + 8] = p.shape;
    }

    gl.useProgram(prog.program);
    gl.uniformMatrix4fv(prog.uniforms.uViewProj, false, viewProj);
    gl.uniform3fv(prog.uniforms.uCamRight, camRight);
    gl.uniform3fv(prog.uniforms.uCamUp, camUp);

    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instVBO);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, count * 9));

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.depthMask(false);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }
}
