// ACT I OF THE TRUE SHIFT (00:01): "CORRIDOR OF THE THIRTEENTH HOUR"
// 3D First-Person Exploration, Resonance Stamp Weapon (with Shift Calibration Crit!), Dash & 3 Quota Monoliths

import { mat4, vec3, clamp, lerp, damp, randRange } from '../engine/math.js';

const LORE_ECHOES = [
  '«I. Вся твоя смена — лишь метроном, поддерживающий Его сон.»',
  '«II. Аренда — это ошейник, чтобы ты оставался после шести.»',
  '«III. Все три Печати Квоты разбиты. Входи в Центральный Табель...»',
];

export class TrueShiftController {
  constructor(meshes, textures, particles, audio) {
    this.meshes = meshes;
    this.textures = textures;
    this.particles = particles;
    this.audio = audio;

    // Player FPS physics state
    this.pos = vec3.create(0, 1.65, -2.5);
    this.vel = vec3.create(0, 0, 0);
    this.yaw = 0;    // 0 looks down -Z
    this.pitch = 0;
    this.bobPhase = 0;
    this.trauma = 0;

    // Dash with i-frames
    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.dashDir = vec3.create(0, 0, -1);

    // Weapon: Resonance Stamp / Solder Beam Viewmodel (incorporates Shift Calibration Crit!)
    this.fireCooldown = 0;
    this.recoil = 0;
    this.charging = false;
    this.chargeVal = 0; // 0..1, sweet spot 0.62..0.88 = CRIT x3!
    this.projectiles = []; // Player bolts

    // Input flags
    this.keys = {};
    this.pointerLocked = false;
    this.mouseDown = false;

    // Level entities: 3 Quota Monoliths + Scanning Beams + Floating Desks
    this.monoliths = [];
    this.scanners = [];
    this.floatingDesks = [];
    this.loreMessage = '';
    this.loreTimer = 0;
    this.portalOpen = false;
    this.portalZ = -58;

    this._matPool = Array.from({ length: 220 }, () => mat4.create());
    this._matIdx = 0;

    this.onEnterBoss = null;
    this.onJuice = null;
  }

  _nextMat(pos, rot, scale) {
    if (this._matIdx >= this._matPool.length) this._matPool.push(mat4.create());
    return mat4.fromTRS(this._matPool[this._matIdx++], pos, rot, scale);
  }

  startLevel(state) {
    this.pos.set([0, 1.65, -2.5]);
    this.vel.set([0, 0, 0]);
    this.yaw = 0;
    this.pitch = 0;
    this.trauma = 0.6;
    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.charging = false;
    this.chargeVal = 0;
    this.projectiles = [];
    this.portalOpen = false;

    state.playerMaxHp = state.hasRelic('thermos') ? 120 : 100;
    state.playerHp = state.playerMaxHp;

    this.loreMessage = 'НАСТОЯЩАЯ СМЕНА (00:01) — РАЗБЕЙ 3 МОНОЛИТА КВОТЫ. WASD + МЫШЬ, ПРОБЕЛ = РЫВОК, ЗАЖМИ ЛКМ = КРИТ.';
    this.loreTimer = 8.0;

    this.monoliths = [
      { id: 0, pos: [-2.8, 2.2, -17.0], hp: 90, maxHp: 90, alive: true, hitFlash: 0, shootTimer: 1.8 },
      { id: 1, pos: [2.9, 2.5, -33.0], hp: 110, maxHp: 110, alive: true, hitFlash: 0, shootTimer: 1.4 },
      { id: 2, pos: [0.0, 2.8, -48.0], hp: 135, maxHp: 135, alive: true, hitFlash: 0, shootTimer: 1.1 },
    ];

    this.scanners = [
      { z: -12.0, speed: 1.35, phase: 0.0, width: 4.6 },
      { z: -25.0, speed: 1.7, phase: 2.1, width: 5.0 },
      { z: -40.5, speed: 2.0, phase: 4.0, width: 5.2 },
    ];

    this.floatingDesks = [];
    for (let i = 0; i < 14; i++) {
      this.floatingDesks.push({
        x: (i % 2 === 0 ? -1 : 1) * randRange(3.2, 5.4),
        y: randRange(1.2, 4.4),
        z: -8 - i * 3.6,
        rx: randRange(-0.5, 0.5),
        ry: randRange(0, 6.28),
        rz: randRange(-0.4, 0.4),
        phase: Math.random() * 6.28,
      });
    }

    this.enemyBolts = [];
  }

  resetForBossArena(state) {
    this.pos.set([0, 1.65, 13.5]);
    this.vel.set([0, 0, 0]);
    this.yaw = 0;
    this.pitch = 0.08;
    this.projectiles = [];
    this.enemyBolts = [];
    this.charging = false;
    this.chargeVal = 0;
    state.playerHp = Math.min(state.playerMaxHp, state.playerHp + 35);
  }

  getForward(out = vec3.create()) {
    const cp = Math.cos(this.pitch);
    out[0] = -Math.sin(this.yaw) * cp;
    out[1] = Math.sin(this.pitch);
    out[2] = -Math.cos(this.yaw) * cp;
    return out;
  }

  onMouseMove(dx, dy) {
    const sens = 0.0026;
    this.yaw -= dx * sens;
    this.pitch = clamp(this.pitch - dy * sens, -1.05, 1.05);
  }

  onMouseDown() {
    this.mouseDown = true;
    this.charging = true;
    this.chargeVal = 0;
  }

  onMouseUp(state) {
    this.mouseDown = false;
    if (this.charging) {
      this.charging = false;
      this.fireWeapon(state);
      this.chargeVal = 0;
    }
  }

  triggerDash(state) {
    if (this.dashCooldown > 0) return;
    const fwd = [-Math.sin(this.yaw), 0, -Math.cos(this.yaw)];
    const right = [Math.cos(this.yaw), 0, -Math.sin(this.yaw)];
    let mx = 0, mz = 0;
    if (this.keys.KeyW || this.keys.ArrowUp) { mx += fwd[0]; mz += fwd[2]; }
    if (this.keys.KeyS || this.keys.ArrowDown) { mx -= fwd[0]; mz -= fwd[2]; }
    if (this.keys.KeyD) { mx += right[0]; mz += right[2]; }
    if (this.keys.KeyA) { mx -= right[0]; mz -= right[2]; }
    const l = Math.hypot(mx, mz);
    if (l < 0.01) { mx = fwd[0]; mz = fwd[2]; }
    else { mx /= l; mz /= l; }

    this.dashDir.set([mx, 0, mz]);
    this.dashTimer = 0.22;
    this.dashCooldown = state.hasRelic('thermos') ? 0.72 : 1.05;
    this.trauma = Math.min(1, this.trauma + 0.18);
    this.audio.playDash();
  }

  fireWeapon(state, forceSuper = false) {
    if (this.fireCooldown > 0 && !forceSuper) return;
    const autoCrit = state.activeBuffs.autoPerfect > 0;
    const isPerfectCharge = forceSuper || autoCrit || (this.chargeVal >= 0.56 && this.chargeVal <= 0.90);
    const dmgBase = state.hasRelic('blood_seal') ? 26 : 20;
    const dmg = forceSuper ? 95 : (isPerfectCharge ? Math.round(dmgBase * 2.6) : dmgBase);

    const fwd = this.getForward();
    const right = [Math.cos(this.yaw), 0, -Math.sin(this.yaw)];
    const spawnPos = [
      this.pos[0] + fwd[0] * 0.75 + right[0] * 0.22,
      this.pos[1] + fwd[1] * 0.75 - 0.14,
      this.pos[2] + fwd[2] * 0.75 + right[2] * 0.22,
    ];

    this.projectiles.push({
      pos: vec3.create(spawnPos[0], spawnPos[1], spawnPos[2]),
      vel: vec3.scale(vec3.create(), fwd, isPerfectCharge ? 48 : 38),
      dmg,
      crit: isPerfectCharge,
      life: 2.2,
      radius: isPerfectCharge ? 0.34 : 0.18,
    });

    this.fireCooldown = 0.18;
    this.recoil = isPerfectCharge ? 1.0 : 0.45;
    this.trauma = Math.min(1, this.trauma + (isPerfectCharge ? 0.26 : 0.09));
    this.audio.playShot(isPerfectCharge);
    this.particles.burstSparks(spawnPos, isPerfectCharge ? 18 : 8, isPerfectCharge ? [2.2, 1.55, 0.35] : [0.4, 2.0, 1.6], -10);
  }

  damagePlayer(amount, state) {
    if (this.dashTimer > 0 || state.activeBuffs.shield > 0) return false;
    state.playerHp = Math.max(0, state.playerHp - amount);
    this.trauma = Math.min(1, this.trauma + 0.55);
    this.audio.playError();
    if (this.onJuice) this.onJuice({ damage: 0.75 });
    return true;
  }

  updatePlayerMovement(dt, time, state, boundsFn) {
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.recoil = damp(this.recoil, 0, 14, dt);
    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    if (this.loreTimer > 0) this.loreTimer = Math.max(0, this.loreTimer - dt);

    // Keyboard turn support (Q/E or Left/Right arrows) for laptops/trackpads!
    const turnSpeed = 2.15;
    if (this.keys.KeyQ || this.keys.ArrowLeft) this.yaw += turnSpeed * dt;
    if (this.keys.KeyE || this.keys.ArrowRight) this.yaw -= turnSpeed * dt;

    // Charge ring progression
    if (this.charging) {
      this.chargeVal += dt * 1.18;
      if (this.chargeVal > 1.08) this.chargeVal = 0.08;
    }

    const fwd = [-Math.sin(this.yaw), 0, -Math.cos(this.yaw)];
    const right = [Math.cos(this.yaw), 0, -Math.sin(this.yaw)];
    let mx = 0, mz = 0;
    if (this.keys.KeyW || this.keys.ArrowUp) { mx += fwd[0]; mz += fwd[2]; }
    if (this.keys.KeyS || this.keys.ArrowDown) { mx -= fwd[0]; mz -= fwd[2]; }
    if (this.keys.KeyD) { mx += right[0]; mz += right[2]; }
    if (this.keys.KeyA) { mx -= right[0]; mz -= right[2]; }
    const ml = Math.hypot(mx, mz);
    if (ml > 0.01) { mx /= ml; mz /= ml; }

    const speed = state.hasRelic('thermos') ? 10.4 : 8.8;
    if (this.dashTimer > 0) {
      this.dashTimer -= dt;
      this.pos[0] += this.dashDir[0] * 24.5 * dt;
      this.pos[2] += this.dashDir[2] * 24.5 * dt;
    } else {
      this.vel[0] = damp(this.vel[0], mx * speed, 12, dt);
      this.vel[2] = damp(this.vel[2], mz * speed, 12, dt);
      this.pos[0] += this.vel[0] * dt;
      this.pos[2] += this.vel[2] * dt;
    }

    if (boundsFn) boundsFn(this.pos);

    const moveMag = Math.hypot(this.vel[0], this.vel[2]);
    if (moveMag > 0.5) this.bobPhase += dt * moveMag * 1.15;
    this.pos[1] = 1.65 + Math.sin(this.bobPhase) * 0.055;
  }

  updateLevel(dt, time, state) {
    const slowMult = state.activeBuffs.chronoSlow > 0 ? 0.32 : 1.0;

    this.updatePlayerMovement(dt, time, state, (p) => {
      p[0] = clamp(p[0], -5.4, 5.4);
      p[2] = clamp(p[2], this.portalOpen ? -62.0 : -55.0, -1.2);
    });

    // Update Player Projectiles vs 3 Monoliths
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const b = this.projectiles[i];
      b.life -= dt;
      b.pos[0] += b.vel[0] * dt;
      b.pos[1] += b.vel[1] * dt;
      b.pos[2] += b.vel[2] * dt;
      if (b.life <= 0) { this.projectiles.splice(i, 1); continue; }

      for (const m of this.monoliths) {
        if (!m.alive) continue;
        if (vec3.dist(b.pos, m.pos) < 1.35 + b.radius) {
          m.hp -= b.dmg;
          m.hitFlash = 1.0;
          this.particles.burstSparks(b.pos, b.crit ? 32 : 14, b.crit ? [2.2, 1.55, 0.35] : [0.35, 2.0, 1.6], 0);
          this.audio.playBossHit(b.crit);
          if (this.onJuice) {
            this.onJuice({
              hitstop: b.crit ? 0.036 : 0,
              flash: b.crit ? 0.25 : 0.08,
              floatingText: b.crit ? `КРИТ -${b.dmg}!` : `-${b.dmg}`,
              worldPos: [m.pos[0], m.pos[1] + 1.2, m.pos[2]],
              color: b.crit ? '#ffd25a' : '#4cf5c7',
            });
          }
          this.projectiles.splice(i, 1);

          if (m.hp <= 0) {
            m.alive = false;
            this.particles.burstIchor(m.pos, 55, 0);
            this.particles.ringShockwave(m.pos, [2.2, 1.5, 0.35], 0.3, 5.5, 0.6);
            this.audio.playGlassShatter();
            this.trauma = Math.min(1, this.trauma + 0.72);
            const brokenCount = this.monoliths.filter(x => !x.alive).length;
            this.loreMessage = LORE_ECHOES[Math.min(brokenCount - 1, LORE_ECHOES.length - 1)];
            this.loreTimer = 6.5;
            if (brokenCount === this.monoliths.length) {
              this.portalOpen = true;
              this.audio.playBellHorn(true);
            }
          }
          break;
        }
      }
    }

    // Scanning Oversight Beams + Monolith defensive bolts
    for (const sc of this.scanners) {
      const beamX = Math.sin(time * sc.speed * slowMult + sc.phase) * sc.width;
      if (Math.abs(this.pos[2] - sc.z) < 0.9 && Math.abs(this.pos[0] - beamX) < 1.15) {
        if (!sc.hitCd || sc.hitCd <= 0) {
          this.damagePlayer(14, state);
          sc.hitCd = 0.75;
        }
      }
      if (sc.hitCd > 0) sc.hitCd -= dt;
    }

    for (const m of this.monoliths) {
      if (!m.alive) continue;
      m.hitFlash = Math.max(0, m.hitFlash - dt * 5);
      const distToPlayer = vec3.dist(m.pos, this.pos);
      if (distToPlayer < 26) {
        m.shootTimer -= dt * slowMult;
        if (m.shootTimer <= 0) {
          m.shootTimer = 2.1;
          const dir = vec3.sub(vec3.create(), this.pos, m.pos);
          vec3.normalize(dir, dir);
          this.enemyBolts.push({
            pos: vec3.create(m.pos[0], m.pos[1], m.pos[2]),
            vel: vec3.scale(vec3.create(), dir, 13.5),
            life: 3.5,
          });
        }
      }
    }

    for (let i = this.enemyBolts.length - 1; i >= 0; i--) {
      const eb = this.enemyBolts[i];
      eb.life -= dt * slowMult;
      eb.pos[0] += eb.vel[0] * dt * slowMult;
      eb.pos[1] += eb.vel[1] * dt * slowMult;
      eb.pos[2] += eb.vel[2] * dt * slowMult;
      if (eb.life <= 0) { this.enemyBolts.splice(i, 1); continue; }
      if (vec3.dist(eb.pos, this.pos) < 0.85) {
        this.damagePlayer(12, state);
        this.particles.burstIchor(eb.pos, 16, 0);
        this.enemyBolts.splice(i, 1);
      }
    }

    // Enter Boss Arena Portal!
    if (this.portalOpen && this.pos[2] < -55.5) {
      if (this.onEnterBoss) this.onEnterBoss();
    }
  }

  setupCamera(renderer, time) {
    const shake = this.trauma * this.trauma;
    const sx = Math.sin(time * 61.2) * shake * 0.14;
    const sy = Math.cos(time * 73.8) * shake * 0.12;
    const roll = Math.sin(time * 44.0) * shake * 0.05;
    const fwd = this.getForward();
    const eye = [this.pos[0] + sx, this.pos[1] + sy, this.pos[2]];
    const tgt = [eye[0] + fwd[0], eye[1] + fwd[1], eye[2] + fwd[2]];
    const fov = this.dashTimer > 0 ? 1.12 : 0.98;
    renderer.setCamera(eye, tgt, [Math.sin(roll), Math.cos(roll), 0], fov, 0.08, 130);
  }

  // Render First-Person 3D Viewmodel (Resonance Stamp / Eldritch Wand in right hand!)
  renderViewmodel(renderer, time, state) {
    const mats = this.textures.materials;
    const fwd = this.getForward();
    const right = [Math.cos(this.yaw), 0, -Math.sin(this.yaw)];
    const up = vec3.cross(vec3.create(), right, fwd);

    const bobX = Math.cos(this.bobPhase * 0.5) * 0.018;
    const bobY = Math.abs(Math.sin(this.bobPhase)) * 0.022;
    const rec = this.recoil * 0.16;
    const chGlow = this.charging ? (0.8 + this.chargeVal * 2.5) : 0.5;
    const inSweet = this.charging && this.chargeVal >= 0.56 && this.chargeVal <= 0.90;

    const handPos = [
      this.pos[0] + fwd[0] * (0.62 - rec) + right[0] * (0.31 + bobX) + up[0] * (-0.26 - bobY),
      this.pos[1] + fwd[1] * (0.62 - rec) + right[1] * (0.31 + bobX) + up[1] * (-0.26 - bobY),
      this.pos[2] + fwd[2] * (0.62 - rec) + right[2] * (0.31 + bobX) + up[2] * (-0.26 - bobY),
    ];

    // Main Resonance Tool Body
    renderer.draw({
      mesh: this.meshes.get('stampHandle'),
      modelMat: this._nextMat(handPos, [this.pitch + 1.38 - this.recoil * 0.35, this.yaw, 0.12], [0.24, 0.36, 0.24]),
      mat: {
        maps: mats.brass,
        emissive: inSweet ? [2.2, 1.65, 0.35] : [0.25, 0.45, 0.38],
        roughness: 0.25, metallic: 0.9, castShadow: false,
      },
    });
    // Orbiting Resonance Crystal Ring at tool tip
    const tipPos = [
      handPos[0] + fwd[0] * 0.18,
      handPos[1] + fwd[1] * 0.18 + 0.04,
      handPos[2] + fwd[2] * 0.18,
    ];
    renderer.draw({
      mesh: this.meshes.get('torusThin'),
      modelMat: this._nextMat(tipPos, [time * 3.5, this.yaw + time * 2.0, 0], [0.16, 0.16, 0.16]),
      mat: {
        unlit: true,
        baseColor: inSweet ? [1, 0.9, 0.45] : [0.35, 1, 0.85],
        emissive: inSweet ? [2.8, 2.0, 0.45] : [0.35 * chGlow, 1.9 * chGlow, 1.5 * chGlow],
        castShadow: false,
      },
    });

    // Player projectiles
    for (const b of this.projectiles) {
      renderer.draw({
        mesh: this.meshes.get('sphereLow'),
        modelMat: this._nextMat(b.pos, [0, 0, 0], [b.radius * 1.4, b.radius * 1.4, b.radius * 1.4]),
        mat: {
          unlit: true,
          baseColor: b.crit ? [1, 0.92, 0.5] : [0.4, 1, 0.88],
          emissive: b.crit ? [3.2, 2.1, 0.45] : [0.45, 2.6, 2.0],
          castShadow: false,
        },
      });
    }
  }

  renderLevel(renderer, time, state) {
    this._matIdx = 0;
    const mats = this.textures.materials;
    this.setupCamera(renderer, time);

    // Lighting for Cathedral Corridor
    const L = renderer.lights;
    L.shadowTarget.set([0, 0, this.pos[2] - 8]);
    L.shadowOrtho = 14;
    L.dirDir.set([-0.25, -0.85, -0.42]);
    L.dirColor.set([0.48, 0.95, 0.84]);
    L.spotPos.set([this.pos[0], this.pos[1] + 0.2, this.pos[2]]);
    L.spotDir.set(this.getForward());
    L.spotColor.set([3.6, 2.9, 1.6]);
    L.spotCosOuter = Math.cos(0.75);
    L.spotCosInner = Math.cos(0.32);

    L.points[0].pos = [0, 3.6, -17]; L.points[0].color = [0.4, 2.8, 2.1]; L.points[0].radius = 18;
    L.points[1].pos = [0, 3.6, -33]; L.points[1].color = [2.6, 1.7, 0.45]; L.points[1].radius = 18;
    L.points[2].pos = [0, 3.6, -48]; L.points[2].color = [0.45, 2.6, 2.0]; L.points[2].radius = 20;
    L.points[3].pos = [0, 3.4, this.portalZ]; L.points[3].color = this.portalOpen ? [3.6, 2.5, 0.65] : [1.8, 0.25, 0.25]; L.points[3].radius = 24;

    L.ambientSky.set([0.08, 0.20, 0.19]);
    L.ambientGround.set([0.05, 0.08, 0.08]);
    L.fogColor.set([0.02, 0.055, 0.058]);
    L.fogDensity = 0.032;

    // Long Wet Obsidian Cathedral Floor
    renderer.draw({
      mesh: this.meshes.get('plane'),
      modelMat: this._nextMat([0, 0, -32], [0, 0, 0], [16, 1, 70]),
      mat: { maps: mats.floorTile, baseColor: [0.65, 0.82, 0.8], roughness: 0.24, metallic: 0.45, uvScale: [6, 24] },
    });

    // Repeating Gothic Rib Arches & Obsidian Pillars down the 60m corridor
    for (let i = 0; i < 11; i++) {
      const z = -5 - i * 5.4;
      renderer.draw({
        mesh: this.meshes.get('ribArch'),
        modelMat: this._nextMat([0, 0, z], [0, 0, 0], [1.95, 1.35, 1.0]),
        mat: { maps: mats.eldritchObsidian, roughness: 0.28, metallic: 0.65, warp: 0.35, eldritchPulse: 0.9 },
      });
      // Glowing runway strip inlays on floor
      renderer.draw({
        mesh: this.meshes.get('box'),
        modelMat: this._nextMat([-2.6, 0.02, z], [0, 0, 0], [0.12, 0.03, 3.6]),
        mat: { unlit: true, baseColor: [0.3, 1, 0.85], emissive: [0.2, 1.4, 1.1], castShadow: false },
      });
      renderer.draw({
        mesh: this.meshes.get('box'),
        modelMat: this._nextMat([2.6, 0.02, z], [0, 0, 0], [0.12, 0.03, 3.6]),
        mat: { unlit: true, baseColor: [0.3, 1, 0.85], emissive: [0.2, 1.4, 1.1], castShadow: false },
      });
    }

    // Floating Levitating Corporate Desks in Zero-G!
    for (const d of this.floatingDesks) {
      const y = d.y + Math.sin(time * 1.1 + d.phase) * 0.35;
      renderer.draw({
        mesh: this.meshes.get('rbox'),
        modelMat: this._nextMat([d.x, y, d.z], [d.rx + Math.sin(time * 0.5 + d.phase) * 0.1, d.ry + time * 0.15, d.rz], [1.6, 0.12, 0.9]),
        mat: { maps: mats.steel, roughness: 0.45, metallic: 0.7 },
      });
    }

    // Scanning Oversight Crimson Beams
    const slowMult = state.activeBuffs.chronoSlow > 0 ? 0.32 : 1.0;
    for (const sc of this.scanners) {
      const bx = Math.sin(time * sc.speed * slowMult + sc.phase) * sc.width;
      renderer.draw({
        mesh: this.meshes.get('cone'),
        modelMat: this._nextMat([bx, 3.4, sc.z], [0, 0, 0], [2.4, 6.8, 2.4]),
        mat: { unlit: true, baseColor: [1, 0.2, 0.2], emissive: [2.2, 0.25, 0.2], opacity: 0.26, additive: true, castShadow: false, doubleSided: true },
      });
      renderer.draw({
        mesh: this.meshes.get('cylinder'),
        modelMat: this._nextMat([bx, 0.04, sc.z], [0, 0, 0], [2.1, 0.06, 2.1]),
        mat: { unlit: true, baseColor: [1, 0.25, 0.2], emissive: [2.8, 0.35, 0.25], castShadow: false },
      });
    }

    // 3 Quota Monoliths (Targets to smash!)
    for (const m of this.monoliths) {
      if (!m.alive) continue;
      const bob = Math.sin(time * 2.2 + m.id * 2) * 0.25;
      const fl = m.hitFlash;
      renderer.draw({
        mesh: this.meshes.get('crystal'),
        modelMat: this._nextMat([m.pos[0], m.pos[1] + bob, m.pos[2]], [0, time * 0.9 + m.id, 0], [1.6, 1.5, 1.6]),
        mat: {
          maps: mats.eldritchObsidian,
          emissive: [0.4 + fl * 3.0, 1.5 + fl * 2.0, 1.2 + fl * 1.5],
          roughness: 0.2, metallic: 0.8, eldritchPulse: 1.4,
        },
      });
      renderer.draw({
        mesh: this.meshes.get('torusThin'),
        modelMat: this._nextMat([m.pos[0], m.pos[1] + bob, m.pos[2]], [time * 1.4, time * 1.8, 0], [2.4, 2.4, 2.4]),
        mat: { maps: mats.brass, emissive: [1.8, 1.25, 0.3], roughness: 0.2, metallic: 0.95 },
      });
      // Watching Eye embedded in monolith
      renderer.draw({
        mesh: this.meshes.get('sphere'),
        modelMat: this._nextMat([m.pos[0], m.pos[1] + bob, m.pos[2] + 0.65], [0, Math.PI, 0], [0.72, 0.72, 0.72]),
        mat: { maps: mats.eye, emissive: [0.7, 0.55, 0.2], roughness: 0.1 },
      });
    }

    // Enemy bolts
    for (const eb of this.enemyBolts) {
      renderer.draw({
        mesh: this.meshes.get('sphereLow'),
        modelMat: this._nextMat(eb.pos, [0, 0, 0], [0.42, 0.42, 0.42]),
        mat: { unlit: true, baseColor: [1, 0.35, 0.25], emissive: [2.8, 0.45, 0.25], castShadow: false },
      });
    }

    // Portal Gate at end of corridor (z = -58)
    const pCol = this.portalOpen ? [2.6, 1.9, 0.45] : [1.2, 0.2, 0.2];
    renderer.draw({
      mesh: this.meshes.get('torus'),
      modelMat: this._nextMat([0, 3.2, this.portalZ], [Math.PI * 0.5, 0, time * 0.6], [5.8, 5.8, 5.8]),
      mat: { maps: mats.brass, emissive: pCol, roughness: 0.2, metallic: 0.92 },
    });
    if (this.portalOpen) {
      renderer.draw({
        mesh: this.meshes.get('cylinder'),
        modelMat: this._nextMat([0, 3.2, this.portalZ], [Math.PI * 0.5, 0, 0], [4.9, 0.15, 4.9]),
        mat: { unlit: true, baseColor: [0.4, 1, 0.85], emissive: [0.6, 2.2, 1.8], opacity: 0.45, additive: true, castShadow: false },
      });
    }

    this.renderViewmodel(renderer, time, state);
  }
}
