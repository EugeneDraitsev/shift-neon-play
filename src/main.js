// SHIFT // NEON — Main Orchestrator, WebGL2 Loop, Hitstop, Relic Activation & Input Router
import { GLContext } from './engine/gl.js';
import { Renderer } from './engine/renderer.js';
import { MeshLibrary } from './engine/mesh.js';
import { TextureLibrary } from './engine/textures.js';
import { ParticleSystem } from './engine/particles.js';
import { AudioEngine } from './engine/audio.js';
import { clamp, damp } from './engine/math.js';

import { GameState } from './game/state.js';
import { getRelicById } from './game/relics.js';
import { DeskScene } from './game/deskScene.js';
import { TaskController } from './game/tasks.js';
import { TrueShiftController } from './game/trueShift.js';
import { BossController } from './game/boss.js';
import { UIController } from './game/ui.js';

class ShiftGame {
  constructor() {
    this.canvas = document.getElementById('gl-canvas');
    this.overlayCanvas = document.getElementById('overlay-canvas');
    this.oCtx = this.overlayCanvas.getContext('2d');

    this.glCtx = new GLContext(this.canvas);
    this.renderer = new Renderer(this.glCtx);
    this.meshes = new MeshLibrary(this.glCtx.gl);
    this.textures = new TextureLibrary(this.glCtx);
    this.particles = new ParticleSystem(this.glCtx.gl);
    this.audio = new AudioEngine();

    this.state = new GameState();
    this.ui = new UIController();
    this.deskScene = new DeskScene(this.meshes, this.textures, this.particles);
    this.tasks = new TaskController(this.meshes, this.textures, this.particles, this.audio, this.deskScene);
    this.trueShift = new TrueShiftController(this.meshes, this.textures, this.particles, this.audio);
    this.boss = new BossController(this.meshes, this.textures, this.particles, this.audio, this.trueShift);

    // Global Juice timers
    this.time = 0;
    this.hitstop = 0;
    this.shatterTransitionTimer = 0;
    this._lastFrame = performance.now();

    // Wire cross-module callbacks
    const handleJuice = (j) => {
      if (j.hitstop) this.hitstop = Math.max(this.hitstop, j.hitstop);
      if (j.flash) this.renderer.post.hitFlash = Math.min(1, this.renderer.post.hitFlash + j.flash);
      if (j.damage) {
        this.renderer.post.damageFlash = Math.min(1, this.renderer.post.damageFlash + j.damage);
        this.renderer.post.chromatic = Math.min(1, this.renderer.post.chromatic + 0.65);
      }
      if (j.floatingText) {
        const w = this.overlayCanvas.width / this.glCtx.dpr;
        const h = this.overlayCanvas.height / this.glCtx.dpr;
        this.ui.spawnFloatingText(j.floatingText, j.worldPos, this.renderer.viewProjMat, w, h, j.color);
      }
    };
    this.tasks.onJuice = handleJuice;
    this.trueShift.onJuice = handleJuice;
    this.boss.onJuice = handleJuice;

    this.trueShift.onEnterBoss = () => this.startBossFight();
    this.boss.onVictory = () => this.openVictoryChoice();

    this._bindEvents();
    this._resizeOverlay();
    this.ui.showScreen('title');
    this.ui.setHudVisible(false);

    // Debug/testing hook for automated headless browser verification
    window.__SHIFT_DEBUG = this;

    requestAnimationFrame((now) => this._loop(now));
  }

  _bindEvents() {
    window.addEventListener('resize', () => this._resizeOverlay());

    // Title -> Dept Select
    document.getElementById('btn-start').addEventListener('click', () => {
      this.audio.init();
      this.audio.playClick(1.1);
      this.state.phase = 'DEPT_SELECT';
      this.ui.showScreen('dept');
    });

    // Dept Select -> Day 1 Shift
    document.querySelectorAll('.dept-option').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.init();
        this.audio.playBellHorn(false);
        this.startNewRun(btn.dataset.dept);
      });
    });

    // Mute toggle
    document.getElementById('btn-mute').addEventListener('click', () => {
      this.audio.init();
      this.audio.setMute(!this.audio.muted);
      document.getElementById('btn-mute').textContent = this.audio.muted ? 'ЗВУК: ВЫКЛ' : 'ЗВУК: ВКЛ';
    });

    // Pointer Events on WebGL Canvas
    this.canvas.addEventListener('mousemove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const ndcX = (px / rect.width) * 2 - 1;
      const ndcY = 1 - (py / rect.height) * 2;
      this.deskScene.mouseNdc[0] = ndcX;
      this.deskScene.mouseNdc[1] = ndcY;

      if (this.state.phase === 'SHIFT') {
        this.tasks.onPointerMove(px, py, ndcX, ndcY, this.renderer, this.state);
      } else if (this.state.phase === 'TRUE_SHIFT_LEVEL' || this.state.phase === 'BOSS_FIGHT') {
        if (document.pointerLockElement === this.canvas) {
          this.trueShift.onMouseMove(e.movementX, e.movementY);
        } else if (e.buttons & 2) {
          this.trueShift.onMouseMove(e.movementX * 1.4, e.movementY * 1.4);
        }
      }
    });

    this.canvas.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      this.audio.init();
      const rect = this.canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const ndcX = (px / rect.width) * 2 - 1;
      const ndcY = 1 - (py / rect.height) * 2;

      if (this.state.phase === 'SHIFT') {
        this.tasks.onPointerDown(px, py, ndcX, ndcY, this.renderer, this.state);
      } else if (this.state.phase === 'TRUE_SHIFT_LEVEL') {
        if (document.pointerLockElement !== this.canvas && this.canvas.requestPointerLock) {
          try { this.canvas.requestPointerLock(); } catch (_) {}
        }
        this.trueShift.onMouseDown();
      } else if (this.state.phase === 'BOSS_FIGHT') {
        if (this.boss.phase === 4) {
          this.boss.tryFinisherStamp();
          return;
        }
        if (document.pointerLockElement !== this.canvas && this.canvas.requestPointerLock) {
          try { this.canvas.requestPointerLock(); } catch (_) {}
        }
        this.trueShift.onMouseDown();
      }
    });

    window.addEventListener('mouseup', () => {
      if (this.state.phase === 'SHIFT') {
        this.tasks.onPointerUp(this.state);
      } else if (this.state.phase === 'TRUE_SHIFT_LEVEL' || this.state.phase === 'BOSS_FIGHT') {
        this.trueShift.onMouseUp(this.state);
      }
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    document.addEventListener('pointerlockchange', () => {
      this.trueShift.pointerLocked = document.pointerLockElement === this.canvas;
    });

    // Keyboard Events
    window.addEventListener('keydown', (e) => {
      this.trueShift.keys[e.code] = true;

      if (e.code === 'KeyM') {
        this.audio.setMute(!this.audio.muted);
        document.getElementById('btn-mute').textContent = this.audio.muted ? 'ЗВУК: ВЫКЛ' : 'ЗВУК: ВКЛ';
      }

      // Relic hotkeys 1-4
      if (['Digit1', 'Digit2', 'Digit3', 'Digit4'].includes(e.code)) {
        const idx = Number(e.code.replace('Digit', '')) - 1;
        const id = this.state.relics[idx];
        if (id && (this.state.phase === 'SHIFT' || this.state.phase === 'TRUE_SHIFT_LEVEL' || this.state.phase === 'BOSS_FIGHT')) {
          this.activateRelic(id);
        }
      }

      if (this.state.phase === 'SHIFT') {
        if (e.code === 'Space') e.preventDefault();
        if (!e.repeat) this.tasks.onKeyAction(e.code, this.state);
      } else if (this.state.phase === 'TRUE_SHIFT_LEVEL' || this.state.phase === 'BOSS_FIGHT') {
        if (e.code === 'Space') {
          e.preventDefault();
          if (this.state.phase === 'BOSS_FIGHT' && this.boss.phase === 4) {
            this.boss.tryFinisherStamp();
          } else if (!e.repeat) {
            this.trueShift.triggerDash(this.state);
          }
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.trueShift.keys[e.code] = false;
      if (this.state.phase === 'SHIFT') {
        this.tasks.onKeyUp(e.code, this.state);
      }
    });
  }

  _resizeOverlay() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    this.overlayCanvas.width = Math.max(2, Math.floor(rect.width * dpr));
    this.overlayCanvas.height = Math.max(2, Math.floor(rect.height * dpr));
    this.oCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // =========================================================================
  // GAME FLOW STATE TRANSITIONS
  // =========================================================================

  startNewRun(deptId) {
    this.state.reset(deptId);
    this.deskScene.glassIntact = true;
    this.boss.phase = 1;
    this.boss.finisherDone = false;
    this.particles.clear();
    this.startDayShift();
  }

  startDayShift() {
    this.state.phase = 'SHIFT';
    this.state.isOvertime = false;
    this.state.shiftDuration = 58;
    this.state.shiftTimer = 58;
    this.state.shiftEarnings = 0;
    this.state.dayEarnings = 0;
    this.state.combo = 0;
    this.state.refreshWhisper();

    this.ui.showScreen(null);
    this.ui.setHudVisible(true, false, false);
    this.tasks.clear();
    this.tasks.spawnNext(this.state);
  }

  startOvertimeShift() {
    this.state.phase = 'SHIFT';
    this.state.isOvertime = true;
    this.state.overtimesDone++;
    this.state.shiftDuration = 46;
    this.state.shiftTimer = 46;
    this.state.shiftEarnings = 0;

    // Staying on Overtime immediately deepens your Insight! (3 overtimes -> guaranteed 100%!)
    const gained = Math.round(this.state.addInsight(30));
    this.audio.playBellHorn(true);
    this.deskScene.addTrauma(0.5);
    this.renderer.post.chromatic = 0.65;

    this.ui.showScreen(null);
    this.ui.setHudVisible(true, false, false);
    this.tasks.clear();
    this.tasks.spawnNext(this.state);

    const w = this.overlayCanvas.width / this.glCtx.dpr;
    const h = this.overlayCanvas.height / this.glCtx.dpr;
    this.ui.spawnFloatingText(`ОВЕРТАЙМ ×1.92  |  +${gained}% ОЗАРЕНИЯ`, [0, 0.5, -0.5], this.renderer.viewProjMat, w, h, '#3ff2c0');
  }

  onShiftTimerEnded() {
    this.tasks.clear();
    this.audio.playBellHorn(this.state.isOvertime);

    if (this.state.isOvertime) {
      // Bonus insight on surviving until midnight 00:00!
      this.state.addInsight(6);
      this.state.phase = 'OVERTIME_CHOICE';
      this.ui.showShiftChoice(this.state, {
        isMidnight: true,
        onGoHome: () => this.resolveNightBills(),
        onTrueShift: () => this.beginTrueShiftTransition(),
      });
    } else {
      this.state.phase = 'OVERTIME_CHOICE';
      this.ui.showShiftChoice(this.state, {
        isMidnight: false,
        onOvertime: () => this.startOvertimeShift(),
        onGoHome: () => this.resolveNightBills(),
      });
    }
  }

  resolveNightBills() {
    const living = this.state.dailyLivingCost;
    const rent = this.state.isRentDay ? this.state.rentAmount : 0;
    const total = living + rent;

    if (this.state.money < total) {
      // EVICTED / GAME OVER!
      this.state.money -= total;
      this.state.phase = 'GAME_OVER';
      this.audio.playError();
      this.ui.showFinalEnding(this.state, 'evicted', () => {
        this.state.phase = 'DEPT_SELECT';
        this.ui.showScreen('dept');
        this.ui.setHudVisible(false);
      });
      return;
    }

    this.state.money -= total;
    this.audio.playCoin(4);
    this.state.phase = 'NIGHT_SUMMARY';
    this.ui.showNightSummary(this.state, {
      paidLiving: living,
      paidRent: rent,
      onBuyRelic: (relic) => {
        if (this.state.money < relic.cost || this.state.relics.length >= 4) return false;
        this.state.money -= relic.cost;
        this.state.relics.push(relic.id);
        this.audio.playStamp(true, 4);
        return true;
      },
      onNextDay: () => {
        this.state.day++;
        this.audio.playBellHorn(false);
        this.startDayShift();
      },
    });
  }

  beginTrueShiftTransition() {
    this.state.phase = 'GLASS_SHATTER';
    this.ui.showScreen(null);
    this.ui.setHudVisible(true, false, false);
    this.deskScene.shatterGlass();
    this.audio.playGlassShatter();
    this.renderer.post.chromatic = 1.0;
    this.renderer.post.hitFlash = 0.65;
    this.shatterTransitionTimer = 1.45;
  }

  enterTrueShiftLevel() {
    this.state.phase = 'TRUE_SHIFT_LEVEL';
    this.boss.phase = 1;
    this.boss.finisherDone = false;
    this.particles.clear();
    this.trueShift.startLevel(this.state);
    this.ui.showScreen(null);
    this.ui.setHudVisible(true, true, false);
    this.audio.playBossRoar();
  }

  startBossFight() {
    this.state.phase = 'BOSS_FIGHT';
    this.particles.clear();
    this.boss.startBoss(this.state);
    this.ui.showScreen(null);
    this.ui.setHudVisible(true, true, true);
  }

  openVictoryChoice() {
    if (document.pointerLockElement) {
      try { document.exitPointerLock(); } catch (_) {}
    }
    this.state.phase = 'ENDING';
    this.ui.setHudVisible(false);
    this.ui.showVictoryChoice(this.state, {
      onEndingBreak: () => this.showEnding('break'),
      onEndingThrone: () => this.showEnding('throne'),
    });
  }

  showEnding(type) {
    this.state.endingType = type;
    this.audio.playBellHorn(type === 'throne');
    this.ui.showFinalEnding(this.state, type, () => {
      this.state.phase = 'DEPT_SELECT';
      this.deskScene.glassIntact = true;
      this.ui.showScreen('dept');
      this.ui.setHudVisible(false);
    });
  }

  // =========================================================================
  // PHYSICAL 3D RELIC ACTIVATION (Works during Shift AND in Boss Fight!)
  // =========================================================================
  activateRelic(id) {
    const r = getRelicById(id);
    if (!r) return;
    if ((this.state.relicCooldowns[id] || 0) > 0) return;

    this.state.relicCooldowns[id] = r.cooldown;
    const inCombat = this.state.phase === 'TRUE_SHIFT_LEVEL' || this.state.phase === 'BOSS_FIGHT';
    const w = this.overlayCanvas.width / this.glCtx.dpr;
    const h = this.overlayCanvas.height / this.glCtx.dpr;

    if (id === 'thermos') {
      this.state.activeBuffs.clockSlow = 7.0;
      if (inCombat) this.state.playerHp = Math.min(this.state.playerMaxHp, this.state.playerHp + 25);
      this.audio.playCoin(3);
      this.ui.spawnFloatingText(inCombat ? 'КОФЕ: +25 HP!' : 'КОФЕ: ЧАСЫ ЗАМЕДЛЕНЫ!', null, null, w, h, '#e6a23c');
    } else if (id === 'metronome') {
      this.state.activeBuffs.autoPerfect = 6.0;
      this.audio.playStamp(true, 6);
      this.ui.spawnFloatingText(inCombat ? 'РИТМ: АВТО-КРИТЫ 6с!' : 'РИТМ: АВТО-ИДЕАЛ 6с!', null, null, w, h, '#ffd36b');
    } else if (id === 'geiger') {
      this.audio.playChrono();
      if (this.state.phase === 'SHIFT') {
        const hit = this.tasks.quellAllInstant(this.state);
        if (!hit) {
          this.state.addInsight(6);
          this.ui.spawnFloatingText('ЭФИР: +6% ОЗАРЕНИЯ!', null, null, w, h, '#3ff2c0');
        }
      } else if (this.state.phase === 'BOSS_FIGHT') {
        this.boss.relicPulseBlast(this.state);
      } else if (this.state.phase === 'TRUE_SHIFT_LEVEL') {
        this.trueShift.enemyBolts = [];
        this.particles.ringShockwave(this.trueShift.pos, [0.3, 2.2, 1.7], 0.4, 12, 0.5);
        this.ui.spawnFloatingText('ЭФИР: СНАРЯДЫ УНИЧТОЖЕНЫ!', null, null, w, h, '#3ff2c0');
      }
    } else if (id === 'eye_jar') {
      this.state.activeBuffs.chronoSlow = 5.5;
      this.audio.playChrono();
      this.ui.spawnFloatingText('ХРОНОСТАЗ — ВРЕМЯ ЗАМЕДЛЕНО!', null, null, w, h, '#52ffd0');
    } else if (id === 'blood_seal') {
      if (this.state.phase === 'SHIFT') {
        this.tasks.autoCompleteInstant(this.state);
      } else if (this.state.phase === 'BOSS_FIGHT') {
        this.boss.relicBloodSealStrike();
      } else {
        this.trueShift.fireWeapon(this.state, true);
      }
    } else if (id === 'brass_idol') {
      this.state.activeBuffs.shield = 6.0;
      this.audio.playStamp(true, 5);
      this.ui.spawnFloatingText('ЗОЛОТОЙ ЩИТ АКТИВЕН (6с)!', null, null, w, h, '#ffd36b');
    }
  }

  // =========================================================================
  // MAIN 60FPS GAME & WEBGL2 RENDER LOOP
  // =========================================================================
  _loop(now) {
    requestAnimationFrame((t) => this._loop(t));
    const rawDt = clamp((now - this._lastFrame) / 1000, 0, 0.05);
    this._lastFrame = now;

    // Hitstop micro-freeze for meaty impact feel!
    if (this.hitstop > 0) {
      this.hitstop = Math.max(0, this.hitstop - rawDt);
      this._renderScene();
      return;
    }

    const dt = rawDt;
    this.time += dt;

    // Smooth rolling UI values
    this.state.displayMoney = damp(this.state.displayMoney, this.state.money, 9, dt);
    this.state.displayInsight = damp(this.state.displayInsight, this.state.insight, 6, dt);
    this.state.updateBuffs(dt);

    // Decay post-FX juice
    const post = this.renderer.post;
    post.insight = this.state.displayInsight / 100;
    post.bossMode = this.state.phase === 'BOSS_FIGHT' ? 1.0 : (this.state.phase === 'TRUE_SHIFT_LEVEL' ? 0.65 : 0.0);
    post.chromatic = damp(post.chromatic, 0, 5.5, dt);
    post.hitFlash = damp(post.hitFlash, 0, 8.5, dt);
    post.damageFlash = damp(post.damageFlash, 0, 5.2, dt);
    post.timeSlow = damp(post.timeSlow, this.state.activeBuffs.chronoSlow > 0 ? 1.0 : 0.0, 6.0, dt);
    post.comboGlow = damp(post.comboGlow, clamp((this.state.combo - 1) / 6, 0, 1), 5.0, dt);

    // Adaptive Procedural Music (Elevator Muzak <-> Dark Dungeon Synth <-> Boss Ritual)
    this.audio.setMusicState({
      insight: this.state.displayInsight / 100,
      overtime: this.state.isOvertime ? 1 : 0,
      bossIntensity: this.state.phase === 'BOSS_FIGHT'
        ? (0.55 + (this.boss.phase - 1) * 0.22)
        : (this.state.phase === 'TRUE_SHIFT_LEVEL' ? 0.42 : 0),
      timeSlow: post.timeSlow,
    });

    // Update active phase
    if (this.state.phase === 'SHIFT') {
      const clockMult = (this.state.activeBuffs.clockSlow > 0 ? 0.45 : 1.0) * (this.state.activeBuffs.chronoSlow > 0 ? 0.35 : 1.0);
      this.state.shiftTimer -= dt * clockMult;
      this.tasks.update(dt, this.time, this.state);
      const focusZoom = this.tasks.currentTask && this.tasks.currentTask.stage === 'work' ? 0.65 : 0.1;
      this.deskScene.update(dt, this.time, this.state, this.tasks, focusZoom);

      if (this.state.shiftTimer <= 0) {
        this.state.shiftTimer = 0;
        this.onShiftTimerEnded();
      }
    } else if (this.state.phase === 'GLASS_SHATTER') {
      this.shatterTransitionTimer -= dt;
      // Fly camera through the shattered glass into the Combinat hall!
      this.deskScene.camPos[2] -= dt * 3.8;
      this.deskScene.camTarget[2] -= dt * 6.5;
      this.deskScene.update(dt * 0.25, this.time, this.state, null, 0);
      if (this.shatterTransitionTimer <= 0) {
        this.enterTrueShiftLevel();
      }
    } else if (this.state.phase === 'TRUE_SHIFT_LEVEL') {
      this.trueShift.updateLevel(dt, this.time, this.state);
      if (this.state.playerHp <= 0) {
        this.state.playerHp = this.state.playerMaxHp;
        this.trueShift.startLevel(this.state);
        this.audio.playBossRoar();
      }
    } else if (this.state.phase === 'BOSS_FIGHT') {
      this.boss.update(dt, this.time, this.state);
      if (this.state.playerHp <= 0) {
        // Generous checkpoint right back into Boss Fight!
        this.state.playerHp = this.state.playerMaxHp;
        this.boss.startBoss(this.state);
      }
    } else {
      // Title / Dept Select / Choice / Night / Ending -> Live atmospheric 3D Desk backdrop!
      this.deskScene.update(dt, this.time, this.state, null, 0);
    }

    this.particles.update(dt);
    this._renderScene();
    this.ui.updateHud(this.state, this.boss, this.trueShift, (id) => this.activateRelic(id));
  }

  _renderScene() {
    this.renderer.beginFrame();

    if (this.state.phase === 'TRUE_SHIFT_LEVEL') {
      this.trueShift.renderLevel(this.renderer, this.time, this.state);
    } else if (this.state.phase === 'BOSS_FIGHT') {
      this.boss.render(this.renderer, this.time, this.state);
    } else {
      this.deskScene.render(this.renderer, this.time, this.state, this.tasks);
      if (this.state.phase === 'SHIFT') {
        this.tasks.render3D(this.renderer, this.time, this.state);
      }
    }

    this.renderer.endFrame(this.time, this.particles);

    // 2D Projected Overlay Canvas (Minigame guides & Boss Crosshair / Finisher Ring)
    const w = this.overlayCanvas.width / this.glCtx.dpr;
    const h = this.overlayCanvas.height / this.glCtx.dpr;
    this.oCtx.clearRect(0, 0, w, h);

    if (this.state.phase === 'SHIFT') {
      this.tasks.renderOverlay(this.oCtx, w, h, this.renderer, this.time, this.state);
    } else if (this.state.phase === 'TRUE_SHIFT_LEVEL' || this.state.phase === 'BOSS_FIGHT') {
      this.boss.renderOverlay(this.oCtx, w, h, this.state);
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  try {
    new ShiftGame();
  } catch (err) {
    console.error(err);
    document.body.innerHTML = `<div style="padding:40px;color:#ece4d2;font-family:monospace;"><h2>Ошибка инициализации WebGL2</h2><pre>${err.message}</pre></div>`;
  }
});
