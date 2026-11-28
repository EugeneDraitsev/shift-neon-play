// ACT II OF THE TRUE SHIFT: FINAL 3-PHASE MYSTICAL 3D BOSS — "ХРОНОФАГ, ВЕРХОВНЫЙ УПРАВЛЯЮЩИЙ СМЕНЫ"
// Hierarchical animated 3D Boss (3 Ophanim Rings, 4 Weakpoint Eyes, 6 Tentacles, Clock-Hand Beams, Debt Crystals, Final Stamp Finisher!)

import { mat4, vec3, clamp, lerp, randRange } from '../engine/math.js';

export class BossController {
  constructor(meshes, textures, particles, audio, trueShift) {
    this.meshes = meshes;
    this.textures = textures;
    this.particles = particles;
    this.audio = audio;
    this.player = trueShift;

    this.maxHp = 1150;
    this.hp = this.maxHp;
    this.phase = 1; // 1, 2, 3, 4 (FINISHER!)
    this.bossPos = vec3.create(0, 5.4, -2.5);
    this.hitFlash = 0;
    this.stunTimer = 0;
    this.bannerText = '';
    this.bannerTimer = 0;

    // 4 Vulnerable Watching Eyes mounted on Boss Gyroscopic Rings
    this.ringEyes = [];
    // Phase 2 Debt Crystals (shield boss until destroyed!)
    this.debtCrystals = [];
    // Boss Projectiles (Overdue Blades / Eldritch Runes)
    this.bolts = [];
    // Rotating Giant Clock-Hand Sweeping Laser on floor
    this.clockSweepAngle = 0;
    this.sweepHitCd = 0;
    // Shockwave Ring attacks on floor
    this.shockwaves = [];

    // Attack timers
    this.volleyTimer = 1.6;
    this.waveTimer = 4.2;

    // Final Interactive Stamp Finisher ring!
    this.finisherRingAngle = 0;
    this.finisherZone = 1.2;
    this.finisherDone = false;

    this._matPool = Array.from({ length: 240 }, () => mat4.create());
    this._matIdx = 0;

    this.onVictory = null;
    this.onJuice = null;
  }

  _nextMat(pos, rot, scale) {
    if (this._matIdx >= this._matPool.length) this._matPool.push(mat4.create());
    return mat4.fromTRS(this._matPool[this._matIdx++], pos, rot, scale);
  }

  startBoss(state) {
    this.player.resetForBossArena(state);
    this.hp = this.maxHp;
    this.phase = 1;
    this.hitFlash = 0;
    this.stunTimer = 0;
    this.bolts = [];
    this.shockwaves = [];
    this.debtCrystals = [];
    this.clockSweepAngle = 0;
    this.volleyTimer = 1.8;
    this.waveTimer = 4.8;
    this.finisherDone = false;

    this._spawnRingEyes();
    this.showBanner('ХРОНОФАГ // ВЕРХОВНЫЙ УПРАВЛЯЮЩИЙ СМЕНЫ — ФАЗА I: ПРОВЕРКА КВОТЫ');
    this.audio.playBossRoar();
    this.player.trauma = 0.85;
  }

  _spawnRingEyes() {
    this.ringEyes = [0, 1, 2, 3].map(i => ({
      idx: i,
      angleOffset: (i / 4) * Math.PI * 2,
      hp: 55,
      alive: true,
      respawnTimer: 0,
      worldPos: vec3.create(),
    }));
  }

  _spawnDebtCrystals() {
    this.debtCrystals = [];
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      this.debtCrystals.push({
        pos: vec3.create(Math.cos(a) * 11.5, 2.2, Math.sin(a) * 11.5),
        hp: 65,
        alive: true,
        hitFlash: 0,
      });
    }
  }

  showBanner(text) {
    this.bannerText = text;
    this.bannerTimer = 4.8;
  }

  // Triggered by Geiger Relic pulse in Boss Fight!
  relicPulseBlast(state) {
    let cleared = this.bolts.length;
    for (const b of this.bolts) {
      this.particles.burstIchor(b.pos, 6, 0);
    }
    this.bolts = [];
    this.particles.ringShockwave(this.player.pos, [0.3, 2.2, 1.7], 0.4, 14.0, 0.55);
    this.hp = Math.max(1, this.hp - 75);
    this.hitFlash = 1.0;
    if (this.onJuice) {
      this.onJuice({
        hitstop: 0.04,
        flash: 0.35,
        floatingText: `ИМПУЛЬС ЭФИРА! -75 (${cleared} пуль сожжено)`,
        worldPos: [this.bossPos[0], this.bossPos[1] + 2, this.bossPos[2]],
        color: '#3ff2c0',
      });
    }
  }

  relicBloodSealStrike() {
    this.hp = Math.max(1, this.hp - 140);
    this.hitFlash = 1.0;
    this.particles.burstSparks(this.bossPos, 65, [2.4, 0.55, 0.35], 0);
    this.particles.ringShockwave(this.bossPos, [2.4, 1.4, 0.3], 0.4, 8.0, 0.55);
    this.audio.playBossHit(true);
    this.player.trauma = Math.min(1, this.player.trauma + 0.65);
    if (this.onJuice) {
      this.onJuice({
        hitstop: 0.06,
        flash: 0.45,
        floatingText: 'ПЕЧАТЬ XIII ЧАСА! -140!',
        worldPos: [this.bossPos[0], this.bossPos[1] + 2.5, this.bossPos[2]],
        color: '#ff6050',
      });
    }
  }

  tryFinisherStamp() {
    if (this.phase !== 4 || this.finisherDone) return false;
    const a = ((this.finisherRingAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    let diff = Math.abs(a - this.finisherZone);
    diff = Math.min(diff, Math.PI * 2 - diff);
    if (diff < 0.52) {
      this.finisherDone = true;
      this.audio.playGlassShatter();
      this.audio.playBellHorn(false);
      this.particles.burstSparks(this.bossPos, 140, [2.4, 1.7, 0.45], 0);
      this.particles.burstIchor(this.bossPos, 90, 0);
      this.particles.ringShockwave(this.bossPos, [2.4, 1.85, 0.5], 0.5, 22.0, 1.1);
      this.player.trauma = 1.0;
      if (this.onJuice) this.onJuice({ hitstop: 0.14, flash: 0.85 });
      setTimeout(() => {
        if (this.onVictory) this.onVictory();
      }, 1150);
      return true;
    } else {
      this.audio.playError();
      return false;
    }
  }

  update(dt, time, state) {
    const slowMult = state.activeBuffs.chronoSlow > 0 ? 0.28 : 1.0;
    const effDt = dt * slowMult;
    this.hitFlash = Math.max(0, this.hitFlash - dt * 4.5);
    this.stunTimer = Math.max(0, this.stunTimer - dt);
    this.sweepHitCd = Math.max(0, this.sweepHitCd - dt);
    if (this.bannerTimer > 0) this.bannerTimer = Math.max(0, this.bannerTimer - dt);

    // Circular Arena Bounds (radius 16.8m)
    this.player.updatePlayerMovement(dt, time, state, (p) => {
      const r = Math.hypot(p[0], p[2]);
      if (r > 16.8) {
        p[0] = (p[0] / r) * 16.8;
        p[2] = (p[2] / r) * 16.8;
      }
      // Keep out of central boss pedestal (radius 3.4m)
      const dc = Math.hypot(p[0] - this.bossPos[0], p[2] - this.bossPos[2]);
      if (dc < 3.5) {
        const nx = (p[0] - this.bossPos[0]) / Math.max(dc, 0.01);
        const nz = (p[2] - this.bossPos[2]) / Math.max(dc, 0.01);
        p[0] = this.bossPos[0] + nx * 3.5;
        p[2] = this.bossPos[2] + nz * 3.5;
      }
    });

    // Phase 4: Interactive Final Stamp Finisher!
    if (this.phase === 4) {
      this.finisherRingAngle += dt * 2.5;
      return;
    }

    // Phase transitions
    const hpPct = this.hp / this.maxHp;
    if (this.phase === 1 && hpPct <= 0.65) {
      this.phase = 2;
      this._spawnDebtCrystals();
      this.showBanner('ФАЗА II: СВЕРХУРОЧНАЯ КАРА — РАЗБЕЙ 3 КРИСТАЛЛА ДОЛГА!');
      this.audio.playBossRoar();
      this.particles.ringShockwave(this.bossPos, [0.3, 2.2, 1.7], 0.6, 18, 0.7);
      this.player.trauma = 0.8;
    } else if (this.phase === 2 && hpPct <= 0.30) {
      this.phase = 3;
      this.debtCrystals = [];
      this._spawnRingEyes();
      this.showBanner('ФАЗА III: ТРИНАДЦАТЫЙ ЧАС — ОКО ВЕЧНОСТИ ОТКРЫТО!');
      this.audio.playBossRoar();
      this.particles.ringShockwave(this.bossPos, [2.4, 0.45, 0.35], 0.6, 20, 0.8);
      this.player.trauma = 0.9;
    }

    // Hover boss core gently
    this.bossPos[1] = 5.2 + Math.sin(time * 1.4) * 0.45;

    // Update orbiting Ring Eyes world positions
    const ringRadius = 4.6;
    for (const eye of this.ringEyes) {
      if (!eye.alive) {
        eye.respawnTimer -= effDt;
        if (eye.respawnTimer <= 0) { eye.alive = true; eye.hp = 55; }
      }
      const a = eye.angleOffset + time * (this.phase >= 3 ? 0.95 : 0.6);
      eye.worldPos.set([
        this.bossPos[0] + Math.cos(a) * ringRadius,
        this.bossPos[1] + Math.sin(a * 2) * 0.75,
        this.bossPos[2] + Math.sin(a) * ringRadius,
      ]);
    }

    // Phase 3 subtle gravity pull toward center
    if (this.phase === 3 && this.stunTimer <= 0) {
      const toB = vec3.sub(vec3.create(), this.bossPos, this.player.pos);
      toB[1] = 0;
      const dist = vec3.len(toB);
      if (dist > 4.5) {
        this.player.pos[0] += (toB[0] / dist) * 2.1 * effDt;
        this.player.pos[2] += (toB[2] / dist) * 2.1 * effDt;
      }
    }

    // Check if Debt Crystals are shielding Boss
    const activeCrystals = this.debtCrystals.filter(c => c.alive);
    const shielded = activeCrystals.length > 0;
    for (const c of activeCrystals) c.hitFlash = Math.max(0, c.hitFlash - dt * 5);

    // Player projectiles collision vs Debt Crystals, Ring Eyes, and Boss Core
    for (let i = this.player.projectiles.length - 1; i >= 0; i--) {
      const b = this.player.projectiles[i];
      b.life -= dt;
      b.pos[0] += b.vel[0] * dt;
      b.pos[1] += b.vel[1] * dt;
      b.pos[2] += b.vel[2] * dt;
      if (b.life <= 0) { this.player.projectiles.splice(i, 1); continue; }

      let consumed = false;

      // 1) Debt Crystals
      for (const c of activeCrystals) {
        if (vec3.dist(b.pos, c.pos) < 1.3 + b.radius) {
          c.hp -= b.dmg;
          c.hitFlash = 1;
          this.audio.playBossHit(b.crit);
          this.particles.burstIchor(b.pos, 18, 0);
          if (c.hp <= 0) {
            c.alive = false;
            this.particles.ringShockwave(c.pos, [0.3, 2.2, 1.7], 0.2, 5.5, 0.5);
            this.audio.playGlassShatter();
            if (this.onJuice) {
              this.onJuice({ hitstop: 0.04, flash: 0.3, floatingText: 'КРИСТАЛЛ ДОЛГА РАЗБИТ!', worldPos: c.pos, color: '#3ff2c0' });
            }
          }
          consumed = true;
          break;
        }
      }
      if (consumed) { this.player.projectiles.splice(i, 1); continue; }

      // 2) Weakpoint Ring Eyes (MASSIVE CRIT + STUN!)
      for (const eye of this.ringEyes) {
        if (!eye.alive) continue;
        if (vec3.dist(b.pos, eye.worldPos) < 1.15 + b.radius) {
          const mult = shielded ? 0.45 : 1.7;
          const totalDmg = Math.round(b.dmg * mult);
          eye.hp -= b.dmg;
          this.hp = Math.max(0, this.hp - totalDmg);
          this.hitFlash = 1.0;
          this.audio.playBossHit(true);
          this.particles.burstSparks(eye.worldPos, 28, [2.4, 1.75, 0.4], 0);
          if (eye.hp <= 0) {
            eye.alive = false;
            eye.respawnTimer = 14;
            this.stunTimer = 2.6;
            this.particles.burstIchor(eye.worldPos, 45, 0);
            this.audio.playEyePop();
            if (this.onJuice) {
              this.onJuice({ hitstop: 0.055, flash: 0.4, floatingText: `ОКО ЛОПНУЛО! ОГЛУШЕНИЕ -${totalDmg}`, worldPos: eye.worldPos, color: '#ffd25a' });
            }
          } else if (this.onJuice) {
            this.onJuice({ hitstop: 0.025, flash: 0.2, floatingText: `ОКО -${totalDmg}!`, worldPos: eye.worldPos, color: '#ffd25a' });
          }
          consumed = true;
          break;
        }
      }
      if (consumed) { this.player.projectiles.splice(i, 1); continue; }

      // 3) Boss Central Core
      if (vec3.dist(b.pos, this.bossPos) < 2.85 + b.radius) {
        const dmg = shielded ? Math.round(b.dmg * 0.25) : b.dmg;
        this.hp = Math.max(0, this.hp - dmg);
        this.hitFlash = shielded ? 0.35 : 0.9;
        this.audio.playBossHit(b.crit && !shielded);
        this.particles.burstSparks(b.pos, b.crit ? 24 : 12, shielded ? [0.4, 1.8, 1.5] : [2.2, 1.5, 0.4], 0);
        if (this.onJuice) {
          this.onJuice({
            hitstop: (b.crit && !shielded) ? 0.03 : 0,
            flash: b.crit ? 0.18 : 0.06,
            floatingText: shielded ? `ЩИТ ДОЛГА (-${dmg})` : (b.crit ? `КРИТ -${dmg}!` : `-${dmg}`),
            worldPos: [b.pos[0], b.pos[1] + 0.6, b.pos[2]],
            color: shielded ? '#3ff2c0' : (b.crit ? '#ffd25a' : '#f2ede0'),
          });
        }
        this.player.projectiles.splice(i, 1);
      }
    }

    // Trigger Phase 4 Finisher when HP hits 0!
    if (this.hp <= 0) {
      this.hp = 0;
      this.phase = 4;
      this.bolts = [];
      this.shockwaves = [];
      this.debtCrystals = [];
      this.showBanner('ХРОНОФАГ ПОВЕРЖЕН! ПОСТАВЬ ПЕЧАТЬ РАСТОРЖЕНИЯ [ЛКМ / ПРОБЕЛ]!');
      this.audio.playBossRoar();
      return;
    }

    // =========================================================================
    // BOSS ATTACK PATTERNS (Paused briefly while Stunned!)
    // =========================================================================
    if (this.stunTimer <= 0) {
      // 1) Rotating Giant Clock-Hand Floor Beam (Phase 1+)
      const sweepSpeed = this.phase === 1 ? 0.68 : (this.phase === 2 ? 0.92 : 1.15);
      this.clockSweepAngle += sweepSpeed * effDt;
      if (this.sweepHitCd <= 0) {
        const px = this.player.pos[0] - this.bossPos[0];
        const pz = this.player.pos[2] - this.bossPos[2];
        const dist = Math.hypot(px, pz);
        if (dist > 3.6 && dist < 17.0) {
          const pAng = Math.atan2(pz, px);
          let diff = Math.abs(((pAng - this.clockSweepAngle + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
          if (diff < 0.11) {
            this.player.damagePlayer(15, state);
            this.sweepHitCd = 0.85;
          }
        }
      }

      // 2) Projectile Volleys (Aimed Spreads & Phase 3 Spiral Bullet-Hell)
      this.volleyTimer -= effDt;
      if (this.volleyTimer <= 0) {
        if (this.phase === 1) {
          this.volleyTimer = 1.65;
          this._fireSpread(3, 0.24, 15.5, [2.4, 1.5, 0.3]);
        } else if (this.phase === 2) {
          this.volleyTimer = 1.35;
          this._fireSpread(5, 0.18, 17.0, [0.3, 2.3, 1.75]);
        } else {
          this.volleyTimer = 0.62;
          // Spiral burst!
          const count = 6;
          for (let k = 0; k < count; k++) {
            const a = time * 1.8 + (k / count) * Math.PI * 2;
            this.bolts.push({
              pos: vec3.create(this.bossPos[0] + Math.cos(a) * 2.5, 1.55, this.bossPos[2] + Math.sin(a) * 2.5),
              vel: vec3.create(Math.cos(a) * 14.5, 0, Math.sin(a) * 14.5),
              color: k % 2 === 0 ? [2.6, 0.45, 0.35] : [2.4, 1.75, 0.4],
              life: 3.4,
            });
          }
        }
      }

      // 3) Expanding Floor Tentacle Shockwave Rings (Phase 2 & 3!)
      if (this.phase >= 2) {
        this.waveTimer -= effDt;
        if (this.waveTimer <= 0) {
          this.waveTimer = this.phase === 3 ? 3.2 : 4.4;
          this.shockwaves.push({ radius: 2.2, maxRadius: 18.0, speed: 9.2, hit: false });
          this.audio.playStamp(false, 0);
          this.player.trauma = Math.min(1, this.player.trauma + 0.3);
        }
      }
    }

    // Update Boss Bolts
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.life -= effDt;
      b.pos[0] += b.vel[0] * effDt;
      b.pos[1] += b.vel[1] * effDt;
      b.pos[2] += b.vel[2] * effDt;
      if (b.life <= 0) { this.bolts.splice(i, 1); continue; }
      if (vec3.dist(b.pos, this.player.pos) < 0.92) {
        this.player.damagePlayer(13, state);
        this.particles.burstSparks(b.pos, 14, b.color, 0);
        this.bolts.splice(i, 1);
      }
    }

    // Update Floor Shockwave Rings (Dash through them!)
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.radius += sw.speed * effDt;
      if (!sw.hit) {
        const pd = Math.hypot(this.player.pos[0] - this.bossPos[0], this.player.pos[2] - this.bossPos[2]);
        if (Math.abs(pd - sw.radius) < 0.72) {
          if (this.player.damagePlayer(16, state)) sw.hit = true;
        }
      }
      if (sw.radius >= sw.maxRadius) this.shockwaves.splice(i, 1);
    }
  }

  _fireSpread(count, angleStep, speed, color) {
    const dx = this.player.pos[0] - this.bossPos[0];
    const dz = this.player.pos[2] - this.bossPos[2];
    const baseAng = Math.atan2(dz, dx);
    const half = (count - 1) * 0.5;
    for (let i = 0; i < count; i++) {
      const a = baseAng + (i - half) * angleStep;
      this.bolts.push({
        pos: vec3.create(this.bossPos[0] + Math.cos(a) * 2.5, 1.65, this.bossPos[2] + Math.sin(a) * 2.5),
        vel: vec3.create(Math.cos(a) * speed, 0, Math.sin(a) * speed),
        color,
        life: 3.2,
      });
    }
  }

  render(renderer, time, state) {
    this._matIdx = 0;
    const mats = this.textures.materials;
    this.player.setupCamera(renderer, time);

    // Epic Cosmic Boss Arena Lighting
    const L = renderer.lights;
    L.shadowTarget.set([0, 0, 0]);
    L.shadowOrtho = 20;
    L.dirDir.set([-0.2, -0.88, -0.4]);
    L.dirColor.set(this.phase >= 3 ? [1.2, 0.55, 0.4] : [0.75, 1.05, 0.92]);
    L.spotPos.set([this.bossPos[0], 14, this.bossPos[2]]);
    L.spotDir.set([0, -1, 0]);
    L.spotColor.set([4.5, 3.2, 1.2]);
    L.spotCosOuter = Math.cos(1.1);
    L.spotCosInner = Math.cos(0.45);

    L.points[0].pos = [this.bossPos[0], this.bossPos[1], this.bossPos[2]];
    L.points[0].color = this.phase >= 3 ? [3.8, 0.85, 0.45] : [2.8, 2.0, 0.6];
    L.points[0].radius = 28;
    L.points[1].pos = [12, 3, 8]; L.points[1].color = [0.35, 2.2, 1.75]; L.points[1].radius = 18;
    L.points[2].pos = [-12, 3, 8]; L.points[2].color = [0.35, 2.2, 1.75]; L.points[2].radius = 18;
    L.points[3].pos = [0, 3, -14]; L.points[3].color = [2.4, 1.6, 0.4]; L.points[3].radius = 22;

    L.ambientSky.set([0.10, 0.18, 0.18]);
    L.ambientGround.set([0.06, 0.05, 0.06]);
    L.fogColor.set([0.015, 0.032, 0.038]);
    L.fogDensity = 0.019;

    // 1. Circular Obsidian & Brass Dial Arena Floor
    renderer.draw({
      mesh: this.meshes.get('cylinder'),
      modelMat: this._nextMat([0, -0.5, 0], [0, 0, 0], [36, 1.0, 36]),
      mat: { maps: mats.floorTile, baseColor: [0.55, 0.72, 0.70], roughness: 0.22, metallic: 0.5, uvScale: [10, 10] },
    });
    // Giant Brass Outer Arena Ring
    renderer.draw({
      mesh: this.meshes.get('torusThin'),
      modelMat: this._nextMat([0, 0.15, 0], [0, time * 0.05, 0], [35.5, 14, 35.5]),
      mat: { maps: mats.brass, emissive: [0.95, 0.65, 0.18], roughness: 0.25, metallic: 0.95 },
    });

    // 13 Towering Clock-Hour Monoliths encircling the arena!
    for (let i = 0; i < 13; i++) {
      const a = (i / 13) * Math.PI * 2;
      const mx = Math.cos(a) * 18.2;
      const mz = Math.sin(a) * 18.2;
      const h = i === 0 ? 11.5 : 7.5;
      renderer.draw({
        mesh: this.meshes.get('rbox'),
        modelMat: this._nextMat([mx, h * 0.5, mz], [0, -a, 0], [1.2, h, 1.2]),
        mat: { maps: mats.eldritchObsidian, roughness: 0.28, metallic: 0.65, eldritchPulse: 0.9, warp: 0.25 },
      });
      // Glowing crown lantern on each hour pillar
      renderer.draw({
        mesh: this.meshes.get('sphereLow'),
        modelMat: this._nextMat([mx, h + 0.55, mz], [0, 0, 0], [0.55, 0.55, 0.55]),
        mat: { unlit: true, baseColor: [1, 0.88, 0.45], emissive: this.phase >= 3 ? [2.8, 0.5, 0.35] : [2.2, 1.5, 0.4], castShadow: false },
      });
    }

    // =========================================================================
    // 2. THE BOSS: CHRONOPHAGE (Sovereign of the Shift)
    // =========================================================================
    const bp = this.bossPos;
    const fl = this.hitFlash;
    const stunWobble = this.stunTimer > 0 ? Math.sin(time * 24) * 0.22 : 0;
    const corePos = [bp[0] + stunWobble, bp[1], bp[2]];

    // Central Colossal Eye of Eternity
    const eyeYaw = Math.atan2(this.player.pos[0] - bp[0], this.player.pos[2] - bp[2]);
    renderer.draw({
      mesh: this.meshes.get('sphere'),
      modelMat: this._nextMat(corePos, [0, eyeYaw + Math.PI, 0], [3.7, 3.7, 3.7]),
      mat: {
        maps: mats.eye,
        emissive: [0.28 + fl * 2.2 + (this.phase >= 3 ? 0.45 : 0), 0.22 + fl * 1.8, 0.06 + fl * 1.0],
        roughness: 0.12, metallic: 0.1,
      },
    });

    // Obsidian Dial Halo behind Eye
    renderer.draw({
      mesh: this.meshes.get('cylinder'),
      modelMat: this._nextMat([corePos[0], corePos[1], corePos[2]], [Math.PI * 0.5, eyeYaw, 0], [5.8, 0.45, 5.8]),
      mat: { maps: mats.eldritchObsidian, emissive: [0.06 + fl * 0.8, 0.24 + fl * 0.8, 0.20], roughness: 0.25, metallic: 0.85 },
    });

    // 3 Concentric Ophanim Gyroscopic Brass Rings
    const rSpeed = this.stunTimer > 0 ? 0.2 : (this.phase * 0.65);
    renderer.draw({
      mesh: this.meshes.get('torusThin'),
      modelMat: this._nextMat(corePos, [time * 0.7 * rSpeed, time * 0.9 * rSpeed, 0.2], [9.4, 9.4, 9.4]),
      mat: { maps: mats.brass, emissive: [1.35 + fl * 1.5, 0.92 + fl, 0.2], roughness: 0.2, metallic: 0.95 },
    });
    renderer.draw({
      mesh: this.meshes.get('torusThin'),
      modelMat: this._nextMat(corePos, [-time * 0.85 * rSpeed, 0.4, time * 0.65 * rSpeed], [11.6, 11.6, 11.6]),
      mat: { maps: mats.eldritchObsidian, emissive: [0.18, 1.25, 0.95], roughness: 0.2, metallic: 0.85 },
    });
    renderer.draw({
      mesh: this.meshes.get('torusThin'),
      modelMat: this._nextMat(corePos, [0.8, -time * 1.1 * rSpeed, -time * 0.5 * rSpeed], [7.2, 7.2, 7.2]),
      mat: { maps: mats.brass, emissive: this.phase >= 3 ? [2.2, 0.45, 0.25] : [1.45, 1.05, 0.28], roughness: 0.2, metallic: 0.95 },
    });

    // 4 Orbiting Weakpoint Eyes
    for (const eye of this.ringEyes) {
      if (!eye.alive) continue;
      renderer.draw({
        mesh: this.meshes.get('sphere'),
        modelMat: this._nextMat(eye.worldPos, [0, eyeYaw + Math.PI, 0], [1.45, 1.45, 1.45]),
        mat: { maps: mats.eye, emissive: [0.35, 0.28, 0.08], roughness: 0.1 },
      });
    }

    // 6 Giant Writhing 3D Tentacles emerging around the Sovereign
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + time * 0.22;
      const tx = bp[0] + Math.cos(a) * 2.4;
      const tz = bp[2] + Math.sin(a) * 2.4;
      renderer.draw({
        mesh: this.meshes.get('tentacle'),
        modelMat: this._nextMat([tx, 0.0, tz], [0.25 * Math.sin(time * 2 + i), -a, 0.25 * Math.cos(time * 1.7 + i)], [2.6, 3.1, 2.6]),
        mat: { maps: mats.chitin, roughness: 0.2, metallic: 0.3, warp: 1.35, eldritchPulse: 1.2 },
      });
    }

    // Rotating Giant Clock-Hand Floor Beam (Phase 1-3!)
    if (this.phase < 4 && this.stunTimer <= 0) {
      const beamLen = 17.0;
      const bx = bp[0] + Math.cos(this.clockSweepAngle) * (beamLen * 0.5);
      const bz = bp[2] + Math.sin(this.clockSweepAngle) * (beamLen * 0.5);
      renderer.draw({
        mesh: this.meshes.get('box'),
        modelMat: this._nextMat([bx, 0.75, bz], [0, -this.clockSweepAngle, 0], [beamLen, 0.28, 0.36]),
        mat: { unlit: true, baseColor: [1, 0.85, 0.35], emissive: [3.2, 1.45, 0.25], castShadow: false },
      });
    }

    // Phase 2 Debt Crystals + Energy Tethers to Boss!
    for (const c of this.debtCrystals) {
      if (!c.alive) continue;
      const bob = Math.sin(time * 3 + c.pos[0]) * 0.25;
      renderer.draw({
        mesh: this.meshes.get('crystal'),
        modelMat: this._nextMat([c.pos[0], c.pos[1] + bob, c.pos[2]], [0, time * 1.8, 0], [1.6, 1.8, 1.6]),
        mat: { maps: mats.eldritchObsidian, emissive: [0.4 + c.hitFlash * 3, 2.4 + c.hitFlash * 2, 1.85], roughness: 0.15, metallic: 0.8 },
      });
      // Tether beam from crystal to boss
      const mid = [(c.pos[0] + bp[0]) * 0.5, (c.pos[1] + bp[1]) * 0.5, (c.pos[2] + bp[2]) * 0.5];
      const len = vec3.dist(c.pos, bp);
      const yaw = Math.atan2(bp[0] - c.pos[0], bp[2] - c.pos[2]);
      renderer.draw({
        mesh: this.meshes.get('box'),
        modelMat: this._nextMat(mid, [0, yaw, 0], [0.16, 0.16, len]),
        mat: { unlit: true, baseColor: [0.3, 1, 0.85], emissive: [0.3, 2.4, 1.8], opacity: 0.65, additive: true, castShadow: false },
      });
    }

    // Expanding Floor Shockwave Rings
    for (const sw of this.shockwaves) {
      renderer.draw({
        mesh: this.meshes.get('torusThin'),
        modelMat: this._nextMat([bp[0], 0.35, bp[2]], [0, 0, 0], [sw.radius * 2, 4.5, sw.radius * 2]),
        mat: { unlit: true, baseColor: [1, 0.45, 0.3], emissive: [3.2, 0.65, 0.25], castShadow: false },
      });
    }

    // Boss Projectiles
    for (const b of this.bolts) {
      renderer.draw({
        mesh: this.meshes.get('crystal'),
        modelMat: this._nextMat(b.pos, [time * 6, time * 5, 0], [0.55, 0.45, 0.55]),
        mat: { unlit: true, baseColor: [1, 0.9, 0.6], emissive: b.color, castShadow: false },
      });
    }

    // First-person Resonance Weapon & Player Bolts
    this.player.renderViewmodel(renderer, time, state);
  }

  // Render Boss HUD (HP Bar, Phase Banner, Crosshair + Calibration Charge Ring, Phase 4 Stamp Finisher!)
  renderOverlay(ctx, width, height, state) {
    ctx.save();
    const cx = width * 0.5, cy = height * 0.5;

    // Crosshair + Shift-Calibration Charge Ring in Center!
    if (this.phase < 4) {
      const ch = this.player.chargeVal;
      const inSweet = this.player.charging && ch >= 0.56 && ch <= 0.90;

      // Crosshair dot
      ctx.fillStyle = inSweet ? '#ffd25a' : '#e8f5ee';
      ctx.beginPath();
      ctx.arc(cx, cy, inSweet ? 4.5 : 3, 0, Math.PI * 2);
      ctx.fill();

      // Subtle crosshair brackets
      ctx.strokeStyle = inSweet ? '#ffd25a' : 'rgba(230, 240, 232, 0.65)';
      ctx.lineWidth = 2;
      const g = 11, l = 8;
      ctx.beginPath();
      ctx.moveTo(cx - g - l, cy); ctx.lineTo(cx - g, cy);
      ctx.moveTo(cx + g, cy); ctx.lineTo(cx + g + l, cy);
      ctx.moveTo(cx, cy - g - l); ctx.lineTo(cx, cy - g);
      ctx.moveTo(cx, cy + g); ctx.lineTo(cx, cy + g + l);
      ctx.stroke();

      // Charging golden calibration ring (just like desk shift!)
      if (this.player.charging) {
        const outerR = 46;
        const curR = lerp(outerR, 14, clamp(ch, 0, 1));
        // Sweet spot gold ring
        ctx.beginPath();
        ctx.arc(cx, cy, lerp(outerR, 14, 0.73), 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(242, 189, 73, 0.6)';
        ctx.lineWidth = 7;
        ctx.stroke();
        // Shrinking indicator ring
        ctx.beginPath();
        ctx.arc(cx, cy, curR, 0, Math.PI * 2);
        ctx.strokeStyle = inSweet ? '#fff3a8' : '#3ff2c0';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
    }

    // Phase 4: GIANT FINAL CALIBRATION STAMP RING!
    if (this.phase === 4 && !this.finisherDone) {
      const rad = Math.min(width, height) * 0.2;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(10, 16, 18, 0.78)';
      ctx.lineWidth = 22;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, rad, this.finisherZone - 0.48, this.finisherZone + 0.48);
      ctx.strokeStyle = '#ffd25a';
      ctx.lineWidth = 20;
      ctx.shadowColor = '#ffd25a';
      ctx.shadowBlur = 22;
      ctx.stroke();
      ctx.shadowBlur = 0;

      const a = this.finisherRingAngle;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (rad - 24), cy + Math.sin(a) * (rad - 24));
      ctx.lineTo(cx + Math.cos(a) * (rad + 22), cy + Math.sin(a) * (rad + 22));
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 6;
      ctx.stroke();

      ctx.font = 'bold 20px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#ffd25a';
      ctx.textAlign = 'center';
      ctx.fillText('ПОСТАВЬ ПЕЧАТЬ «УВОЛЕН» — КЛИК / ПРОБЕЛ В ЗОЛОТО!', cx, cy + rad + 44);
    }

    ctx.restore();
  }
}
