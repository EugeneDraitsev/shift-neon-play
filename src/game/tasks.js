// Core-Loop Task Generator & 4 Mutating Tactile Minigames (Dredge / Dave the Diver / Papers Please inspired)
import { mat4, vec3, clamp, lerp, randRange, randInt, projectToScreen, screenToRay, rayIntersectPlaneY, Spring } from '../engine/math.js';

export class TaskController {
  constructor(meshes, textures, particles, audio, deskScene) {
    this.meshes = meshes;
    this.textures = textures;
    this.particles = particles;
    this.audio = audio;
    this.deskScene = deskScene;

    this.currentTask = null;
    this.hoveredTray = null; // 'defect' | 'normal' | 'abyss' | null
    this.stampPos = [0.54, 0.58, -0.14];

    // 3D spring animation for the active item on the desk
    this.itemX = new Spring(-1.6, 200, 18);
    this.itemY = new Spring(0.35, 220, 16);
    this.itemZ = new Spring(-0.35, 200, 18);
    this.itemRotY = new Spring(-0.6, 180, 15);
    this.itemScale = new Spring(1.0, 260, 16);

    // Exiting item fly-out animation
    this.flyOut = null;

    // Input tracking
    this.mousePx = [0, 0];
    this.mouseDown = false;
    this.lastType = null;

    // Callbacks injected by main game controller
    this.onJuice = null; // ({ hitstop, flash, damage, floatingText, worldPos, color })
  }

  clear() {
    this.currentTask = null;
    this.flyOut = null;
    this.hoveredTray = null;
    this.mouseDown = false;
  }

  spawnNext(state) {
    const ins = state.insight / 100;
    const dept = state.dept;

    // Anomaly chance ramps smoothly with Insight and Overtime!
    const anomalyChance = state.isOvertime
      ? clamp(0.24 + ins * 0.52, 0.24, 0.78)
      : clamp(ins * 0.48 - 0.04, 0, 0.48);
    const isAnomalous = (state.insight >= 16 || state.isOvertime) && Math.random() < anomalyChance;
    const isDefect = !isAnomalous && Math.random() < 0.34;

    // Choose minigame type (varied, and QUELL unlocks as Insight/Overtime begins!)
    const pool = ['ring', 'trace', 'pressure'];
    if (isAnomalous && (state.insight >= 15 || state.isOvertime)) {
      pool.push('quell', 'quell');
    }
    let type = pool[randInt(0, pool.length - 1)];
    if (type === this.lastType && pool.length > 1) {
      type = pool[(pool.indexOf(type) + 1) % pool.length];
    }
    this.lastType = type;

    const titles = isAnomalous ? dept.anomalyTitles : (isDefect ? dept.defectTitles : dept.normalTitles);
    const linePool = isAnomalous ? dept.anomalyLines : (isDefect ? dept.defectLines : dept.normalLines);
    const title = titles[randInt(0, titles.length - 1)];
    const lines = linePool[randInt(0, linePool.length - 1)];
    const code = `${isAnomalous ? 'XIII' : (dept.id === 'office' ? 'АРХ' : 'ЦЕХ')}-${randInt(104, 988)}`;

    // Economy calibration:
    // Day shift (~58s, ~5-6 tasks): base 11-15 CR -> ~75-88 CR (< 100 CR living cost!)
    // Overtime (~46s, x1.9 pay + anomalies): ~115-165 CR -> pays rent & buys relics!
    const basePay = isAnomalous ? 23 : 13;

    const task = {
      type,
      dept: dept.id,
      title,
      code,
      lines,
      isAnomalous,
      isDefect,
      basePay,
      progress: 0,
      stamped: false,
      stampText: '',
      perfection: 1.0, // tracks quality 0.5..1.4
      stage: 'work',   // 'work' | 'sort' (used by pressure/trace/etc.)
      elapsed: 0,
    };

    // Initialize minigame-specific mechanics (with Insight mutations!)
    if (type === 'ring') {
      const hitsNeeded = isAnomalous ? 3 : 2;
      const wide = state.hasRelic('metronome') ? 1.35 : 1.0;
      const slow = state.hasRelic('eye_jar') ? 0.82 : 1.0;
      task.ring = {
        angle: Math.random() * Math.PI * 2,
        speed: (2.35 + ins * 0.95 + (state.isOvertime ? 0.45 : 0)) * slow,
        dir: 1,
        hits: 0,
        hitsNeeded,
        zones: this._makeRingZones(hitsNeeded, ins, isAnomalous, wide),
        dangerBlink: 0, // Red observer eye lock at Insight 55%+
        dangerActive: false,
      };
    } else if (type === 'trace') {
      // Build 5-6 path points in normalized local space (-1..1) over the desk item
      const pts = [];
      if (isAnomalous || ins > 0.45) {
        // Occult chevron / sigil star trace!
        const shapes = [
          [[-0.65, 0.5], [0.0, -0.62], [0.65, 0.5], [-0.58, -0.12], [0.58, -0.12]],
          [[-0.62, -0.45], [0.0, 0.55], [0.62, -0.45], [0.0, -0.15], [0.0, 0.62]],
          [[-0.65, 0.25], [-0.25, -0.52], [0.25, 0.48], [0.65, -0.32], [0.0, 0.0]],
        ];
        const chosen = shapes[randInt(0, shapes.length - 1)];
        chosen.forEach(([x, y]) => pts.push({ x, y, hit: false }));
      } else {
        // Clean straight/angled signature or weld seam
        const startY = randRange(-0.35, 0.35);
        const endY = randRange(-0.35, 0.35);
        const midY = randRange(-0.48, 0.48);
        const raw = [[-0.68, startY], [-0.24, midY], [0.24, -midY * 0.6], [0.68, endY]];
        raw.forEach(([x, y]) => pts.push({ x, y, hit: false }));
      }
      task.trace = {
        points: pts,
        currentIndex: 0,
        tracing: false,
        sparkTimer: 0,
      };
    } else if (type === 'pressure') {
      const wide = state.hasRelic('metronome') ? 0.08 : 0;
      const targetCenter = randRange(0.56, 0.78);
      const halfSpan = (isAnomalous ? 0.10 : 0.13) + wide;
      task.pressure = {
        value: 0,
        charging: false,
        released: false,
        minOk: clamp(targetCenter - halfSpan, 0.25, 0.85),
        maxOk: clamp(targetCenter + halfSpan, 0.35, 0.94),
        speed: 0.95 + ins * 0.35,
      };
    } else if (type === 'quell') {
      // 3-5 living 3D eyes erupting on the anomalous object!
      const count = ins > 0.6 ? 5 : (ins > 0.35 ? 4 : 3);
      const eyes = [];
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + randRange(-0.3, 0.3);
        const rad = randRange(0.16, 0.34);
        eyes.push({
          ox: Math.cos(ang) * rad,
          oz: Math.sin(ang) * rad * 0.85,
          scale: 0.01,
          targetScale: randRange(0.11, 0.15),
          alive: true,
          pulsePhase: Math.random() * 6,
          screenPos: null,
        });
      }
      task.quell = {
        eyes,
        threat: 0, // rises slowly; if 1.0 -> sanity slap & reset threat
      };
      this.audio.playAnomaly();
    }

    this.currentTask = task;

    // Launch item onto the desk from left chute with juicy spring physics!
    this.itemX.value = -1.55; this.itemX.target = 0.0; this.itemX.vel = 3.2;
    this.itemY.value = 0.38;  this.itemY.target = 0.045; this.itemY.vel = 1.4;
    this.itemZ.value = -0.35; this.itemZ.target = 0.04; this.itemZ.vel = 1.2;
    this.itemRotY.value = -0.55; this.itemRotY.target = randRange(-0.04, 0.04);
    this.itemScale.value = 0.65; this.itemScale.target = 1.0;

    this._redrawTaskTexture(state);
    this.audio.playClick(isAnomalous ? 0.72 : 1.05);
  }

  _makeRingZones(count, ins, isAnomalous, wideMult) {
    const zones = [];
    const step = (Math.PI * 2) / count;
    const baseOffset = Math.random() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const center = (baseOffset + i * step + randRange(-0.22, 0.22)) % (Math.PI * 2);
      const isAbyss = isAnomalous && i === count - 1;
      zones.push({
        center,
        halfWidth: (isAbyss ? 0.25 : 0.31) * wideMult,
        hit: false,
        isAbyss,
      });
    }
    return zones;
  }

  _redrawTaskTexture(state) {
    if (!this.currentTask) return;
    const t = this.currentTask;
    this.textures.renderTaskSurface({
      dept: t.dept,
      title: t.title,
      code: t.code,
      lines: t.lines,
      isAnomalous: t.isAnomalous,
      isDefect: t.isDefect,
      insight: state.insight,
      stamped: t.stamped,
      stampText: t.stampText,
      progress: t.progress,
    });
  }

  // Triggered by Relic abilities (Geiger / Blood Seal)
  quellAllInstant(state) {
    const t = this.currentTask;
    if (!t) return false;
    if (t.type === 'quell') {
      for (const e of t.quell.eyes) {
        if (e.alive) {
          e.alive = false;
          this.particles.burstIchor([this.itemX.value + e.ox, 0.16, this.itemZ.value + e.oz], 18);
        }
      }
      this.audio.playEyePop();
      this._finishTask(state, 'abyss', true);
      return true;
    }
    return false;
  }

  autoCompleteInstant(state) {
    if (!this.currentTask) return false;
    const t = this.currentTask;
    const tray = t.isAnomalous ? 'abyss' : (t.isDefect ? 'defect' : 'normal');
    this.deskScene.triggerStampSlam();
    this.particles.burstSparks([0, 0.14, 0.04], 42, [2.0, 1.3, 0.35]);
    this.particles.ringShockwave([0, 0.12, 0.04], [2.0, 0.55, 0.35], 0.12, 1.35, 0.45);
    this._finishTask(state, tray, true);
    return true;
  }

  onPointerMove(px, py, ndcX, ndcY, renderer, state) {
    this.mousePx[0] = px;
    this.mousePx[1] = py;

    // Hover detection over 3D sorting trays on the desk plane (y = 0.04)
    const ray = screenToRay(ndcX, ndcY, renderer.viewProjMat);
    const hit = rayIntersectPlaneY(ray, 0.04);
    this.hoveredTray = null;
    if (hit) {
      if (hit[0] < -0.68 && hit[0] > -1.32 && hit[2] > -0.35 && hit[2] < 0.42) {
        this.hoveredTray = 'defect';
      } else if (hit[0] > 0.66 && hit[0] < 1.30 && hit[2] > -0.30 && hit[2] < 0.46) {
        this.hoveredTray = 'normal';
      } else if ((state.insight >= 18 || this.currentTask?.isAnomalous) && Math.hypot(hit[0], hit[2] + 0.58) < 0.38) {
        this.hoveredTray = 'abyss';
      }
    }

    // Handle TRACE dragging
    const t = this.currentTask;
    if (t && t.type === 'trace' && this.mouseDown && t.stage === 'work') {
      this._checkTraceHit(px, py, renderer, state);
    }
  }

  onPointerDown(px, py, ndcX, ndcY, renderer, state) {
    this.mousePx[0] = px;
    this.mousePx[1] = py;
    this.mouseDown = true;

    const t = this.currentTask;
    if (!t) return;

    // If task is in sorting stage -> clicking a tray sorts it!
    if (t.stage === 'sort') {
      if (this.hoveredTray) {
        this._submitSort(state, this.hoveredTray);
      }
      return;
    }

    if (t.type === 'ring') {
      this._triggerRingAction(state);
    } else if (t.type === 'trace') {
      t.trace.tracing = true;
      this._checkTraceHit(px, py, renderer, state);
    } else if (t.type === 'pressure') {
      if (!t.pressure.released) {
        t.pressure.charging = true;
        this.audio.playClick(0.9);
      }
    } else if (t.type === 'quell') {
      // Check click against projected 3D eyes
      let popped = false;
      for (const e of t.quell.eyes) {
        if (!e.alive || !e.screenPos) continue;
        const d = Math.hypot(px - e.screenPos.x, py - e.screenPos.y);
        if (d < 54) {
          e.alive = false;
          popped = true;
          const wp = [this.itemX.value + e.ox, 0.16, this.itemZ.value + e.oz];
          this.particles.burstIchor(wp, 26);
          this.particles.ringShockwave(wp, [0.35, 2.0, 1.55], 0.06, 0.65, 0.3);
          this.audio.playEyePop();
          this.deskScene.addTrauma(0.28);
          this.itemScale.impulse(-1.4);
          this._emitJuice({ hitstop: 0.038, flash: 0.35, floatingText: 'УСМИРЕНО!', worldPos: wp, color: '#3ff2c0' });
          break;
        }
      }
      if (popped) {
        const left = t.quell.eyes.filter(e => e.alive).length;
        t.progress = 1 - left / t.quell.eyes.length;
        if (left === 0) {
          this._finishTask(state, 'abyss', true);
        }
      }
    }
  }

  onPointerUp(state) {
    this.mouseDown = false;
    const t = this.currentTask;
    if (!t) return;
    if (t.type === 'trace') {
      t.trace.tracing = false;
    } else if (t.type === 'pressure' && t.pressure.charging && t.stage === 'work') {
      t.pressure.charging = false;
      this._evaluatePressureRelease(state);
    }
  }

  onKeyAction(code, state) {
    const t = this.currentTask;
    if (!t) return;
    if (code === 'Space') {
      if (t.type === 'ring' && t.stage === 'work') {
        this._triggerRingAction(state);
      } else if (t.type === 'pressure' && t.stage === 'work' && !t.pressure.charging) {
        t.pressure.charging = true;
        this.audio.playClick(0.9);
      } else if (t.type === 'quell') {
        // Space pops closest living eye for accessibility / fast flow!
        const alive = t.quell.eyes.find(e => e.alive);
        if (alive) {
          alive.alive = false;
          const wp = [this.itemX.value + alive.ox, 0.16, this.itemZ.value + alive.oz];
          this.particles.burstIchor(wp, 24);
          this.audio.playEyePop();
          this.deskScene.addTrauma(0.24);
          this._emitJuice({ hitstop: 0.032, flash: 0.3, floatingText: 'УСМИРЕНО!', worldPos: wp, color: '#3ff2c0' });
          const left = t.quell.eyes.filter(e => e.alive).length;
          t.progress = 1 - left / t.quell.eyes.length;
          if (left === 0) this._finishTask(state, 'abyss', true);
        }
      }
    }
    if (t.stage === 'sort') {
      if (code === 'KeyA' || code === 'ArrowLeft') this._submitSort(state, 'defect');
      if (code === 'KeyD' || code === 'ArrowRight') this._submitSort(state, 'normal');
      if ((code === 'KeyW' || code === 'ArrowUp') && (state.insight >= 18 || t.isAnomalous)) {
        this._submitSort(state, 'abyss');
      }
    }
  }

  onKeyUp(code, state) {
    const t = this.currentTask;
    if (code === 'Space' && t && t.type === 'pressure' && t.pressure.charging && t.stage === 'work') {
      t.pressure.charging = false;
      this._evaluatePressureRelease(state);
    }
  }

  _triggerRingAction(state) {
    const t = this.currentTask;
    const r = t.ring;
    const autoPerf = state.activeBuffs.autoPerfect > 0;

    // Danger eye trap check at high Insight
    if (r.dangerActive && !autoPerf && state.activeBuffs.shield <= 0) {
      state.combo = 0;
      t.perfection = Math.max(0.55, t.perfection - 0.25);
      this.audio.playError();
      this.deskScene.addTrauma(0.45);
      this._emitJuice({ damage: 0.55, floatingText: 'ОЖОГ ВЗГЛЯДА!', worldPos: [0, 0.2, 0], color: '#ff4f45' });
      return;
    }

    // Find closest unhit zone
    const a = ((r.angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    let matched = null;
    for (const z of r.zones) {
      if (z.hit) continue;
      let diff = Math.abs(a - z.center);
      diff = Math.min(diff, Math.PI * 2 - diff);
      if (diff <= z.halfWidth || autoPerf) {
        matched = z;
        break;
      }
    }

    // Slam 3D Stamp onto the desk!
    this.stampPos = [this.itemX.value, 0.56, this.itemZ.value];
    this.deskScene.triggerStampSlam();
    this.itemScale.impulse(-1.6);

    if (matched) {
      matched.hit = true;
      r.hits++;
      state.combo++;
      state.maxCombo = Math.max(state.maxCombo, state.combo);
      t.progress = r.hits / r.hitsNeeded;

      // Insight mutation: reverse ring rotation after a hit!
      if (state.insight >= 25) r.dir *= -1;

      const wp = [this.itemX.value, 0.14, this.itemZ.value];
      const col = matched.isAbyss ? [0.3, 2.0, 1.55] : [2.1, 1.45, 0.38];
      this.particles.burstSparks(wp, matched.isAbyss ? 36 : 26, col);
      this.particles.ringShockwave(wp, col, 0.08, 0.85, 0.34);
      this.audio.playStamp(true, state.combo);
      this.deskScene.addTrauma(0.32);

      if (matched.isAbyss) {
        state.addInsight(5);
        t.perfection += 0.35;
      }

      this._emitJuice({
        hitstop: 0.044,
        flash: 0.38,
        floatingText: matched.isAbyss ? 'РЕЗОНАНС БЕЗДНЫ!' : (state.combo >= 3 ? `ИДЕАЛЬНО! x${state.combo}` : 'ТОЧНО!'),
        worldPos: wp,
        color: matched.isAbyss ? '#3ff2c0' : '#ffd25a',
      });

      if (r.hits >= r.hitsNeeded) {
        const tray = t.isAnomalous ? 'abyss' : (t.isDefect ? 'defect' : 'normal');
        this._finishTask(state, tray, true);
      } else {
        this._redrawTaskTexture(state);
      }
    } else {
      // Miss
      if (state.activeBuffs.shield > 0) {
        this._emitJuice({ floatingText: 'ЩИТ!', worldPos: [0, 0.2, 0], color: '#ffd25a' });
        return;
      }
      state.combo = 0;
      t.perfection = Math.max(0.55, t.perfection - 0.18);
      this.audio.playError();
      this.deskScene.addTrauma(0.36);
      this._emitJuice({ damage: 0.35, floatingText: 'МИМО', worldPos: [0, 0.18, 0], color: '#ff5c4d' });
    }
  }

  _checkTraceHit(px, py, renderer, state) {
    const t = this.currentTask;
    const tr = t.trace;
    if (tr.currentIndex >= tr.points.length) return;
    const pt = tr.points[tr.currentIndex];
    const wp = this._tracePointWorld(pt, t.elapsed, state.insight / 100, t.isAnomalous);
    const sp = projectToScreen(wp, renderer.viewProjMat, renderer.glCtx.width / renderer.glCtx.dpr, renderer.glCtx.height / renderer.glCtx.dpr);
    if (!sp) return;

    const hitRadius = state.hasRelic('metronome') ? 54 : 42;
    if (Math.hypot(px - sp.x, py - sp.y) < hitRadius) {
      pt.hit = true;
      tr.currentIndex++;
      t.progress = tr.currentIndex / tr.points.length;

      const col = t.isAnomalous ? [0.3, 2.0, 1.55] : [2.2, 1.35, 0.35];
      this.particles.burstSparks(wp, 16, col);
      this.audio.playSpark();
      this.audio.playClick(0.9 + tr.currentIndex * 0.14);
      this.deskScene.addTrauma(0.14);

      if (tr.currentIndex >= tr.points.length) {
        state.combo++;
        state.maxCombo = Math.max(state.maxCombo, state.combo);
        this.deskScene.triggerStampSlam();
        this.audio.playStamp(true, state.combo);
        this.particles.ringShockwave([0, 0.12, 0.04], col, 0.1, 1.0, 0.38);
        this._emitJuice({
          hitstop: 0.045,
          flash: 0.35,
          floatingText: t.isAnomalous ? 'СИГИЛ ЗАПЕЧАТАН!' : 'ШОВ ИДЕАЛЕН!',
          worldPos: [0, 0.2, 0.04],
          color: t.isAnomalous ? '#3ff2c0' : '#ffd25a',
        });
        const tray = t.isAnomalous ? 'abyss' : (t.isDefect ? 'defect' : 'normal');
        this._finishTask(state, tray, true);
      }
    }
  }

  _tracePointWorld(pt, elapsed, ins, isAnomalous) {
    // At high insight / anomalous items, the trace gently breathes!
    const sway = (isAnomalous || ins > 0.45) ? Math.sin(elapsed * 2.8 + pt.x * 4) * 0.032 : 0;
    return [
      this.itemX.value + pt.x * 0.36 + sway,
      0.095,
      this.itemZ.value + pt.y * 0.34,
    ];
  }

  _evaluatePressureRelease(state) {
    const t = this.currentTask;
    const p = t.pressure;
    const autoPerf = state.activeBuffs.autoPerfect > 0;
    const ok = autoPerf || (p.value >= p.minOk && p.value <= p.maxOk);

    this.stampPos = [this.itemX.value, 0.56, this.itemZ.value];
    this.deskScene.triggerStampSlam();
    this.itemScale.impulse(-1.4);

    if (ok) {
      p.released = true;
      t.progress = 0.65;
      t.stage = 'sort';
      state.combo++;
      state.maxCombo = Math.max(state.maxCombo, state.combo);
      this.audio.playStamp(true, state.combo);
      this.particles.burstSparks([0, 0.14, 0.04], 24, [2.0, 1.45, 0.4]);
      this.deskScene.addTrauma(0.28);
      this._emitJuice({
        hitstop: 0.036,
        flash: 0.3,
        floatingText: 'ДАВЛЕНИЕ В НОРМЕ — В ЛОТОК!',
        worldPos: [0, 0.2, 0.04],
        color: '#ffd25a',
      });
    } else {
      // Retry pressure with small penalty
      const wasOver = p.value > p.maxOk;
      p.value = 0;
      if (state.activeBuffs.shield <= 0) {
        state.combo = 0;
        t.perfection = Math.max(0.6, t.perfection - 0.18);
      }
      this.audio.playError();
      this.deskScene.addTrauma(0.32);
      this._emitJuice({
        damage: 0.3,
        floatingText: wasOver ? 'ПЕРЕГРУЗ!' : 'НЕДОЖАЛ!',
        worldPos: [0, 0.18, 0.04],
        color: '#ff5c4d',
      });
    }
  }

  _submitSort(state, chosenTray) {
    const t = this.currentTask;
    if (!t) return;
    let correct = false;
    let bonusAbyss = false;
    if (t.isAnomalous) {
      if (chosenTray === 'abyss') { correct = true; bonusAbyss = true; }
      else if (chosenTray === 'defect') { correct = true; t.perfection *= 0.65; } // safe low pay
    } else if (t.isDefect) {
      correct = chosenTray === 'defect';
    } else {
      correct = chosenTray === 'normal';
    }

    if (correct) {
      if (bonusAbyss) t.perfection += 0.4;
      this._finishTask(state, chosenTray, true);
    } else {
      state.combo = 0;
      t.perfection *= 0.45;
      this.audio.playError();
      this.deskScene.addTrauma(0.38);
      this._emitJuice({ damage: 0.42, floatingText: 'НЕ ТОТ ЛОТОК!', worldPos: [0, 0.22, 0], color: '#ff4f45' });
      this._finishTask(state, chosenTray, false);
    }
  }

  _finishTask(state, tray, success) {
    const t = this.currentTask;
    if (!t) return;

    t.stamped = true;
    t.stampText = tray === 'defect' ? 'БРАК' : (tray === 'abyss' ? 'БЕЗДНА' : 'ПРИНЯТО');
    t.progress = 1;
    this._redrawTaskTexture(state);

    // Compute payout with Overtime multiplier, combo & relics!
    const otMult = state.isOvertime ? (state.hasRelic('blood_seal') ? 2.35 : 1.92) : 1.0;
    const speedMult = state.hasRelic('thermos') ? 1.2 : 1.0;
    const anomMult = (t.isAnomalous && state.hasRelic('geiger')) ? 1.35 : 1.0;
    const comboBonus = Math.min(state.combo, 8) * 0.06;
    let pay = Math.round(t.basePay * t.perfection * otMult * speedMult * anomMult * (1 + comboBonus));

    // Brass Idol bonus every 3 combo!
    if (success && state.hasRelic('brass_idol') && state.combo > 0 && state.combo % 3 === 0) {
      pay += 10;
    }

    state.addMoney(pay);
    state.tasksCompleted++;

    let insGain = 0;
    if (t.isAnomalous && tray === 'abyss') {
      state.anomaliesAccepted++;
      insGain = Math.round(state.addInsight(state.isOvertime ? 8 : 6));
    } else if (state.isOvertime) {
      insGain = Math.round(state.addInsight(2.5));
    }

    const dest = tray === 'defect' ? [-1.05, 0.14, 0.04]
      : (tray === 'abyss' ? [0.0, 0.16, -0.62] : [1.02, 0.14, 0.12]);

    this.flyOut = {
      from: [this.itemX.value, this.itemY.value, this.itemZ.value],
      to: dest,
      t: 0,
      isAnomalous: t.isAnomalous,
      dept: t.dept,
    };

    const pCol = tray === 'abyss' ? [0.3, 2.0, 1.55] : [2.1, 1.55, 0.35];
    this.particles.burstSparks(dest, 28, pCol);
    this.audio.playCoin(tray === 'abyss' ? 5 : 3);

    const txt = insGain > 0 ? `+${pay} ¤  |+${insGain}% ОЗАРЕНИЯ` : `+${pay} ¤`;
    this._emitJuice({
      floatingText: txt,
      worldPos: [dest[0], dest[1] + 0.18, dest[2]],
      color: tray === 'abyss' ? '#3ff2c0' : '#ffd25a',
    });

    this.currentTask = null;
    // Brief snappy pause before next item slides out
    this._nextDelay = 0.28;
  }

  _emitJuice(payload) {
    if (this.onJuice) this.onJuice(payload);
  }

  update(dt, time, state) {
    const slowMult = state.activeBuffs.chronoSlow > 0 ? 0.38 : 1.0;
    const effDt = dt * slowMult;

    this.itemX.update(dt);
    this.itemY.update(dt);
    this.itemZ.update(dt);
    this.itemRotY.update(dt);
    this.itemScale.update(dt);

    if (this.flyOut) {
      this.flyOut.t += dt * 3.2;
      if (this.flyOut.t >= 1) this.flyOut = null;
    }

    if (!this.currentTask) {
      if (this._nextDelay > 0) {
        this._nextDelay -= dt;
        if (this._nextDelay <= 0 && state.phase === 'SHIFT') {
          this.spawnNext(state);
        }
      }
      return;
    }

    const t = this.currentTask;
    t.elapsed += effDt;

    if (t.type === 'ring' && t.stage === 'work') {
      const r = t.ring;
      r.angle += r.speed * r.dir * effDt;

      // Observer red eye danger pulse at Insight 58%+
      if (state.insight >= 58) {
        r.dangerBlink += effDt;
        const cycle = r.dangerBlink % 4.4;
        r.dangerActive = cycle > 3.45;
      } else {
        r.dangerActive = false;
      }
    } else if (t.type === 'pressure' && t.stage === 'work') {
      const p = t.pressure;
      if (p.charging) {
        p.value += p.speed * effDt;
        // Subtle rumble & sparks while holding pressure
        this.deskScene.addTrauma(0.015);
        if (p.value >= 1.0) {
          p.charging = false;
          this._evaluatePressureRelease(state);
        }
      } else if (p.value > 0) {
        p.value = Math.max(0, p.value - dt * 1.4);
      }
    } else if (t.type === 'quell') {
      const q = t.quell;
      for (const e of q.eyes) {
        if (e.alive) e.scale = lerp(e.scale, e.targetScale, 1 - Math.exp(-9 * dt));
      }
      q.threat += effDt * (0.14 + (state.insight / 100) * 0.08);
      if (q.threat >= 1.0) {
        q.threat = 0;
        if (state.activeBuffs.shield <= 0) {
          state.combo = 0;
          t.perfection = Math.max(0.6, t.perfection - 0.2);
          this.audio.playError();
          this.deskScene.addTrauma(0.5);
          this._emitJuice({ damage: 0.5, floatingText: 'ВЗГЛЯД ДАВИТ!', worldPos: [0, 0.24, 0], color: '#ff4f45' });
        }
      }
    }
  }

  // Render 3D task object (Document/Dossier OR Machined Factory Core + erupting 3D Eyes!)
  render3D(renderer, time, state) {
    const mats = this.textures.materials;

    // Render flying-out completed item
    if (this.flyOut) {
      const f = this.flyOut;
      const u = clamp(f.t, 0, 1);
      const px = lerp(f.from[0], f.to[0], u);
      const pz = lerp(f.from[2], f.to[2], u);
      const py = lerp(f.from[1], f.to[1], u) + Math.sin(u * Math.PI) * 0.32;
      const m = mat4.fromTRS(mat4.create(), [px, py, pz], [0, u * 1.6, 0], [0.78 * (1 - u * 0.4), f.dept === 'office' ? 0.025 : 0.12, 0.78 * (1 - u * 0.4)]);
      renderer.draw({
        mesh: this.meshes.get('rbox'),
        modelMat: m,
        mat: {
          albedoTex: this.textures.taskTex,
          emissive: f.isAnomalous ? [0.15, 0.65, 0.52] : [0.05, 0.04, 0.02],
          roughness: f.dept === 'office' ? 0.85 : 0.35,
          metallic: f.dept === 'office' ? 0.0 : 0.65,
        },
      });
    }

    const t = this.currentTask;
    if (!t) return;

    const breathe = t.isAnomalous ? Math.sin(time * 4.5) * 0.022 : 0;
    const sc = this.itemScale.value * (1 + breathe);
    const pos = [this.itemX.value, this.itemY.value, this.itemZ.value];

    if (t.dept === 'office') {
      // Thick Archival Folder Base + Printed Dossier Sheet on top
      const folderMat = mat4.fromTRS(mat4.create(), [pos[0], pos[1] - 0.012, pos[2]], [0, this.itemRotY.value, 0], [0.84 * sc, 0.022, 0.84 * sc]);
      renderer.draw({
        mesh: this.meshes.get('rbox'),
        modelMat: folderMat,
        mat: {
          maps: t.isAnomalous ? mats.eldritchObsidian : mats.deskMat,
          baseColor: t.isAnomalous ? [0.25, 0.55, 0.48] : [0.68, 0.56, 0.38],
          emissive: t.isAnomalous ? [0.08, 0.35, 0.28] : [0, 0, 0],
          roughness: 0.75, metallic: 0.08,
        },
      });
      const sheetMat = mat4.fromTRS(mat4.create(), [pos[0], pos[1] + 0.005, pos[2]], [0, this.itemRotY.value, 0], [0.76 * sc, 1, 0.76 * sc]);
      renderer.draw({
        mesh: this.meshes.get('plane'),
        modelMat: sheetMat,
        mat: {
          albedoTex: this.textures.taskTex,
          emissive: t.isAnomalous ? [0.06, 0.22, 0.18] : [0.04, 0.035, 0.025],
          roughness: 0.85, metallic: 0.0,
        },
      });
    } else {
      // Heavy Machined Factory Core Housing + Schematic Plate on top
      const bodyMat = mat4.fromTRS(mat4.create(), [pos[0], pos[1] + 0.04, pos[2]], [0, this.itemRotY.value, 0], [0.82 * sc, 0.11, 0.82 * sc]);
      renderer.draw({
        mesh: this.meshes.get('rbox'),
        modelMat: bodyMat,
        mat: {
          maps: t.isAnomalous ? mats.eldritchObsidian : mats.steel,
          baseColor: t.isDefect ? [0.65, 0.34, 0.3] : [0.85, 0.88, 0.9],
          emissive: t.isAnomalous ? [0.1, 0.5, 0.4] : [0, 0, 0],
          roughness: 0.34, metallic: 0.78,
        },
      });
      const plateMat = mat4.fromTRS(mat4.create(), [pos[0], pos[1] + 0.098, pos[2]], [0, this.itemRotY.value, 0], [0.74 * sc, 1, 0.74 * sc]);
      renderer.draw({
        mesh: this.meshes.get('plane'),
        modelMat: plateMat,
        mat: {
          albedoTex: this.textures.taskTex,
          emissiveTex: t.isAnomalous ? this.textures.taskTex : null,
          emissive: t.isAnomalous ? [0.1, 0.3, 0.25] : [0.06, 0.06, 0.05],
          roughness: 0.32, metallic: 0.55,
        },
      });
    }

    // Erupting 3D Watching Eyes during QUELL minigame!
    if (t.type === 'quell') {
      const topY = t.dept === 'office' ? 0.11 : 0.17;
      for (const e of t.quell.eyes) {
        if (!e.alive) continue;
        const pulse = 1 + 0.12 * Math.sin(time * 7 + e.pulsePhase);
        const s = e.scale * pulse;
        const ep = [pos[0] + e.ox, pos[1] + topY, pos[2] + e.oz];
        const m = mat4.fromTRS(mat4.create(), ep, [0.82, Math.PI + Math.sin(time * 2.2 + e.pulsePhase) * 0.28, 0], [s, s, s]);
        renderer.draw({
          mesh: this.meshes.get('sphere'),
          modelMat: m,
          mat: {
            maps: mats.eye,
            emissive: [0.16, 0.22, 0.10],
            roughness: 0.12, metallic: 0.08,
          },
        });
      }
    }
  }

  // Crisp Diegetic 2D Canvas Overlay projected straight onto the 3D Task Object!
  renderOverlay(ctx, width, height, renderer, time, state) {
    const t = this.currentTask;
    if (!t) return;

    const itemTopY = t.dept === 'office' ? 0.08 : 0.15;
    const center = projectToScreen([this.itemX.value, this.itemY.value + itemTopY, this.itemZ.value], renderer.viewProjMat, width, height);
    if (!center) return;

    ctx.save();

    // Sort stage tray highlights projected directly onto the 3D desk trays!
    if (t.stage === 'sort') {
      const trays = [
        { id: 'defect', pos: [-0.98, 0.14, 0.04], label: '[A] БРАК', color: '#ff5c4d' },
        { id: 'normal', pos: [0.96, 0.14, 0.12], label: '[D] НОРМА', color: '#4ee696' },
      ];
      if (state.insight >= 18 || t.isAnomalous) {
        trays.push({ id: 'abyss', pos: [0.0, 0.16, -0.58], label: '[W] ПРИНЯТЬ В БЕЗДНУ', color: '#3ff2c0' });
      }
      for (const tr of trays) {
        const sp = projectToScreen(tr.pos, renderer.viewProjMat, width, height);
        if (!sp) continue;
        const hov = this.hoveredTray === tr.id;
        ctx.font = 'bold 14px "IBM Plex Mono", monospace';
        const tw = ctx.measureText(tr.label).width + 26;
        ctx.fillStyle = hov ? tr.color : 'rgba(12, 16, 18, 0.84)';
        ctx.strokeStyle = tr.color;
        ctx.lineWidth = hov ? 3 : 1.8;
        ctx.beginPath();
        ctx.roundRect(sp.x - tw / 2, sp.y - 18, tw, 36, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = hov ? '#0a0d0e' : tr.color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tr.label, sp.x, sp.y);
      }

      // Hint badge above item
      ctx.font = 'bold 13px "IBM Plex Mono", monospace';
      ctx.fillStyle = 'rgba(10,14,16,0.82)';
      const hint = t.isAnomalous ? 'АНОМАЛИЯ! ОТПРАВЬ В БЕЗДНУ [W] ИЛИ КЛИКНИ ЛЮК' : (t.isDefect ? 'ОБНАРУЖЕН БРАК — НАЖМИ [A] ИЛИ ЛЕВЫЙ ЛОТОК' : 'СООТВЕТСТВУЕТ НОРМЕ — НАЖМИ [D] ИЛИ ПРАВЫЙ ЛОТОК');
      const hw = ctx.measureText(hint).width + 28;
      ctx.fillRect(center.x - hw / 2, center.y - 120, hw, 30);
      ctx.strokeStyle = t.isAnomalous ? '#3ff2c0' : (t.isDefect ? '#ff5c4d' : '#f2c14e');
      ctx.lineWidth = 1.5;
      ctx.strokeRect(center.x - hw / 2, center.y - 120, hw, 30);
      ctx.fillStyle = '#f2ede0';
      ctx.textAlign = 'center';
      ctx.fillText(hint, center.x, center.y - 104);
      ctx.restore();
      return;
    }

    // 1) RING CALIBRATION OVERLAY
    if (t.type === 'ring') {
      const r = t.ring;
      const radius = Math.min(width, height) * 0.135;
      const cx = center.x, cy = center.y;

      // Dark subtle ring track
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.strokeStyle = r.dangerActive ? 'rgba(230, 45, 45, 0.55)' : 'rgba(12, 18, 20, 0.72)';
      ctx.lineWidth = 16;
      ctx.stroke();

      // Target zones
      for (const z of r.zones) {
        if (z.hit) continue;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, z.center - z.halfWidth, z.center + z.halfWidth);
        ctx.strokeStyle = z.isAbyss ? '#2ce6b5' : '#f2bd49';
        ctx.lineWidth = 15;
        ctx.shadowColor = z.isAbyss ? '#2ce6b5' : '#f2bd49';
        ctx.shadowBlur = 14;
        ctx.stroke();
        ctx.shadowBlur = 0;
      }

      // Rotating Needle
      const nx = cx + Math.cos(r.angle) * (radius + 14);
      const ny = cy + Math.sin(r.angle) * (radius + 14);
      const ix = cx + Math.cos(r.angle) * (radius - 16);
      const iy = cy + Math.sin(r.angle) * (radius - 16);
      ctx.beginPath();
      ctx.moveTo(ix, iy);
      ctx.lineTo(nx, ny);
      ctx.strokeStyle = r.dangerActive ? '#ff4038' : '#fff8e2';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Instruction prompt
      ctx.font = 'bold 13px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      const label = r.dangerActive
        ? 'НЕ НАЖИМАЙ! ОКО СМОТРИТ!'
        : `КАЛИБРОВКА [${r.hits}/${r.hitsNeeded}] — КЛИК / ПРОБЕЛ В ЗОЛОТО`;
      const lw = ctx.measureText(label).width + 24;
      ctx.fillStyle = r.dangerActive ? 'rgba(155, 22, 22, 0.92)' : 'rgba(12, 16, 18, 0.84)';
      ctx.fillRect(cx - lw / 2, cy + radius + 22, lw, 28);
      ctx.fillStyle = r.dangerActive ? '#fff' : '#f2e8cf';
      ctx.fillText(label, cx, cy + radius + 40);
    }

    // 2) TRACE / WELD CONTOUR OVERLAY
    else if (t.type === 'trace') {
      const tr = t.trace;
      const ins = state.insight / 100;
      const screenPts = tr.points.map(pt =>
        projectToScreen(this._tracePointWorld(pt, t.elapsed, ins, t.isAnomalous), renderer.viewProjMat, width, height)
      );

      // Connecting path
      ctx.beginPath();
      screenPts.forEach((sp, i) => {
        if (!sp) return;
        if (i === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      });
      ctx.strokeStyle = t.isAnomalous ? 'rgba(44, 230, 181, 0.45)' : 'rgba(242, 189, 73, 0.45)';
      ctx.lineWidth = 8;
      ctx.setLineDash([10, 6]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Completed path portion
      if (tr.currentIndex > 0) {
        ctx.beginPath();
        for (let i = 0; i < tr.currentIndex; i++) {
          const sp = screenPts[i];
          if (!sp) continue;
          if (i === 0) ctx.moveTo(sp.x, sp.y);
          else ctx.lineTo(sp.x, sp.y);
        }
        ctx.strokeStyle = t.isAnomalous ? '#3ff2c0' : '#ffd25a';
        ctx.lineWidth = 5;
        ctx.stroke();
      }

      // Nodes
      screenPts.forEach((sp, i) => {
        if (!sp) return;
        const done = tr.points[i].hit;
        const active = i === tr.currentIndex;
        const rad = active ? 17 + Math.sin(time * 9) * 3 : 11;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, rad, 0, Math.PI * 2);
        ctx.fillStyle = done ? '#3ff2c0' : (active ? (t.isAnomalous ? '#2ce6b5' : '#f2bd49') : 'rgba(18, 22, 24, 0.82)');
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#fff5dc';
        ctx.stroke();

        ctx.fillStyle = (done || active) ? '#09100f' : '#e0d8c4';
        ctx.font = 'bold 12px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(i + 1), sp.x, sp.y + 1);
      });

      const label = t.isAnomalous ? 'ЗАЖМИ ЛКМ И ОБВЕДИ СИГИЛ (1 → 5)' : 'ЗАЖМИ ЛКМ И ПРОВЕДИ ШОВ ПО ТОЧКАМ';
      ctx.font = 'bold 13px "IBM Plex Mono", monospace';
      const lw = ctx.measureText(label).width + 24;
      ctx.fillStyle = 'rgba(12, 16, 18, 0.85)';
      ctx.fillRect(center.x - lw / 2, center.y + 108, lw, 28);
      ctx.fillStyle = t.isAnomalous ? '#4df7ca' : '#f2e8cf';
      ctx.textAlign = 'center';
      ctx.fillText(label, center.x, center.y + 123);
    }

    // 3) PRESSURE BAR OVERLAY
    else if (t.type === 'pressure') {
      const p = t.pressure;
      const bw = 270, bh = 22;
      const bx = center.x - bw / 2, by = center.y + 72;

      ctx.fillStyle = 'rgba(10, 14, 16, 0.88)';
      ctx.fillRect(bx - 6, by - 6, bw + 12, bh + 12);
      ctx.strokeStyle = '#6c7678';
      ctx.lineWidth = 2;
      ctx.strokeRect(bx, by, bw, bh);

      // Sweet spot zone
      const zStart = bx + p.minOk * bw;
      const zWidth = (p.maxOk - p.minOk) * bw;
      ctx.fillStyle = t.isAnomalous ? 'rgba(44, 230, 181, 0.45)' : 'rgba(242, 189, 73, 0.45)';
      ctx.fillRect(zStart, by, zWidth, bh);
      ctx.strokeStyle = t.isAnomalous ? '#3ff2c0' : '#ffd25a';
      ctx.strokeRect(zStart, by, zWidth, bh);

      // Current Fill
      const inZone = p.value >= p.minOk && p.value <= p.maxOk;
      ctx.fillStyle = inZone ? '#fff0a8' : '#e08b36';
      ctx.fillRect(bx + 2, by + 2, Math.max(0, p.value * bw - 4), bh - 4);

      ctx.font = 'bold 13px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f2e8cf';
      ctx.fillText('ЗАЖМИ ЛКМ / ПРОБЕЛ И ОТПУСТИ В ЗОЛОТОЙ ЗОНЕ', center.x, by + bh + 22);
    }

    // 4) QUELL ANOMALY EYES OVERLAY
    else if (t.type === 'quell') {
      const q = t.quell;
      const topY = t.dept === 'office' ? 0.11 : 0.17;
      for (const e of q.eyes) {
        if (!e.alive) continue;
        const sp = projectToScreen([this.itemX.value + e.ox, this.itemY.value + topY, this.itemZ.value + e.oz], renderer.viewProjMat, width, height);
        e.screenPos = sp;
        if (!sp) continue;
        const rad = 26 + Math.sin(time * 8 + e.pulsePhase) * 4;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, rad, 0, Math.PI * 2);
        ctx.strokeStyle = '#3ff2c0';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        // Crosshair ticks
        ctx.beginPath();
        ctx.moveTo(sp.x - rad - 6, sp.y); ctx.lineTo(sp.x - rad + 5, sp.y);
        ctx.moveTo(sp.x + rad - 5, sp.y); ctx.lineTo(sp.x + rad + 6, sp.y);
        ctx.stroke();
      }

      // Sanity threat bar
      ctx.font = 'bold 13px "IBM Plex Mono", monospace';
      const label = 'КЛИКАЙ ПО ГЛАЗАМ (ИЛИ ПРОБЕЛ) — УСМИРИ АНОМАЛИЮ!';
      const boxW = Math.max(280, ctx.measureText(label).width + 32);
      const bw = boxW - 24;
      const bx = center.x - bw / 2, by = center.y + 92;
      ctx.fillStyle = 'rgba(10, 14, 16, 0.9)';
      ctx.fillRect(center.x - boxW / 2, by - 12, boxW, 48);
      ctx.strokeStyle = 'rgba(63, 242, 192, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(center.x - boxW / 2, by - 12, boxW, 48);
      ctx.fillStyle = '#3ff2c0';
      ctx.textAlign = 'center';
      ctx.fillText(label, center.x, by + 6);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(bx, by + 18, bw, 8);
      ctx.fillStyle = q.threat > 0.7 ? '#ff463d' : '#2ce6b5';
      ctx.fillRect(bx, by + 18, bw * clamp(q.threat, 0, 1), 8);
    }

    ctx.restore();
  }
}
