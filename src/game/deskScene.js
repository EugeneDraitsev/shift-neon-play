// 3D Desk & Combinat Hall Scene (PBR Industrial Brutalism -> Lovecraftian Cosmic Horror via Insight)
import { mat4, vec3, clamp, lerp, damp, Spring } from '../engine/math.js';

const _m = () => mat4.create();

export class DeskScene {
  constructor(meshes, textures, particles) {
    this.meshes = meshes;
    this.textures = textures;
    this.particles = particles;

    // Smoothly interpolated visual state
    this.camPos = vec3.create(0, 1.52, 2.05);
    this.camTarget = vec3.create(0, 0.42, -0.35);
    this.mouseNdc = [0, 0];
    this.trauma = 0; // Camera shake trauma 0..1

    // Interactive animated parts
    this.stampY = new Spring(0.58, 320, 20);
    this.stampTilt = new Spring(0, 220, 14);
    this.deskLightFlicker = 1.0;
    this.glassIntact = true;
    this.glassCrack = 0; // 0..1

    // Pre-allocated scratch matrices pool to keep 60fps GC-free
    this._matPool = Array.from({ length: 180 }, () => _m());
    this._matIdx = 0;

    // Static pillar / hall layout
    this.pillars = [];
    for (let i = 0; i < 4; i++) {
      const z = -4.2 - i * 4.2;
      this.pillars.push({ x: -3.6, z }, { x: 3.6, z });
    }

    // Watching eyes in the hall (appear progressively as Insight rises!)
    this.hallEyes = [
      { pos: [-2.4, 2.6, -5.6], size: 0.42, minIns: 0.24 },
      { pos: [2.5, 2.3, -6.2], size: 0.48, minIns: 0.32 },
      { pos: [-1.1, 3.5, -8.5], size: 0.65, minIns: 0.44 },
      { pos: [1.6, 3.2, -9.2], size: 0.58, minIns: 0.52 },
      { pos: [-3.1, 1.5, -7.4], size: 0.38, minIns: 0.60 },
      { pos: [3.2, 1.8, -8.1], size: 0.44, minIns: 0.68 },
      { pos: [0.0, 4.4, -11.0], size: 1.05, minIns: 0.78 },
    ];

    // Eldritch tentacles curling around hall pillars
    this.hallTentacles = [
      { pos: [-3.3, -0.5, -4.4], rotY: 0.4, scale: 1.4, minIns: 0.36 },
      { pos: [3.3, -0.5, -4.6], rotY: -0.6, scale: 1.5, minIns: 0.46 },
      { pos: [-2.9, -0.4, -8.3], rotY: 1.1, scale: 1.9, minIns: 0.58 },
      { pos: [2.8, -0.4, -8.5], rotY: -1.2, scale: 1.9, minIns: 0.66 },
      { pos: [-1.8, 3.8, -6.4], rotY: 0.2, rotX: Math.PI, scale: 1.3, minIns: 0.72 },
      { pos: [1.9, 3.9, -6.8], rotY: -0.3, rotX: Math.PI, scale: 1.4, minIns: 0.80 },
    ];

    // Distant coworker silhouettes (normal seated -> levitating elongated figures at high Insight!)
    this.coworkers = [
      { x: -1.9, z: -5.4, phase: 0.2 },
      { x: 1.8, z: -6.8, phase: 1.7 },
      { x: -2.2, z: -9.6, phase: 3.1 },
      { x: 2.1, z: -10.8, phase: 4.5 },
    ];

    // 4 Relic slot world positions along top-front edge of desk
    this.relicSlotPositions = [
      [-1.08, 0.03, 0.34],
      [-0.76, 0.03, 0.44],
      [0.78, 0.03, 0.44],
      [1.10, 0.03, 0.34],
    ];

    // CRT refresh throttle
    this._lastCrtUpdate = -1;
    this._lastClockUpdate = -1;
  }

  _nextMat(pos, rot, scale) {
    if (this._matIdx >= this._matPool.length) {
      this._matPool.push(_m());
    }
    const m = this._matPool[this._matIdx++];
    return mat4.fromTRS(m, pos, rot, scale);
  }

  addTrauma(amount) {
    this.trauma = clamp(this.trauma + amount, 0, 1);
  }

  triggerStampSlam() {
    this.stampY.value = 0.08;
    this.stampY.impulse(-4.5);
    this.stampTilt.impulse((Math.random() - 0.5) * 8);
  }

  shatterGlass() {
    this.glassIntact = false;
    this.particles.burstGlass([0, 1.3, -1.65], 110);
    this.particles.ringShockwave([0, 1.3, -1.65], [0.4, 2.0, 1.6], 0.3, 4.5, 0.65);
    this.addTrauma(0.95);
  }

  update(dt, time, state, taskCtrl, focusZoom = 0) {
    this.stampY.update(dt);
    this.stampTilt.update(dt);
    this.trauma = Math.max(0, this.trauma - dt * 1.85);

    const ins = state.insight / 100;

    // Occasional eerie fluorescent flicker at high insight / overtime
    if ((state.isOvertime || ins > 0.3) && Math.sin(time * 29.7) * Math.sin(time * 7.3) > 0.88) {
      this.deskLightFlicker = lerp(0.42, 0.85, Math.random());
    } else {
      this.deskLightFlicker = damp(this.deskLightFlicker, 1.0, 14, dt);
    }

    // Subtle breathing & mouse-parallax camera framing
    const titleMode = state.phase === 'TITLE' || state.phase === 'DEPT_SELECT';
    const swayX = titleMode ? Math.sin(time * 0.35) * 0.28 : this.mouseNdc[0] * 0.16;
    const swayY = titleMode ? Math.cos(time * 0.25) * 0.06 : this.mouseNdc[1] * 0.09;

    // Zoom slightly toward desk work area during active precision minigames
    const targetEye = [
      swayX,
      lerp(titleMode ? 1.56 : 1.48, 1.24, focusZoom) + swayY + Math.sin(time * 1.4) * 0.012,
      lerp(titleMode ? 2.15 : 1.72, 1.28, focusZoom),
    ];
    const targetLook = [
      swayX * 0.32,
      lerp(titleMode ? 0.82 : 0.34, 0.12, focusZoom),
      lerp(titleMode ? -1.4 : -0.25, -0.05, focusZoom),
    ];

    for (let i = 0; i < 3; i++) {
      this.camPos[i] = damp(this.camPos[i], targetEye[i], 6.5, dt);
      this.camTarget[i] = damp(this.camTarget[i], targetLook[i], 7.0, dt);
    }

    // Ambient floating dust / eldritch spores
    if (Math.random() < (0.28 + ins * 0.5)) {
      const eld = Math.random() < ins;
      this.particles.spawn({
        x: (Math.random() - 0.5) * 5.2,
        y: 0.2 + Math.random() * 2.5,
        z: -0.4 - Math.random() * 6.5,
        vx: (Math.random() - 0.5) * 0.12,
        vy: eld ? 0.14 : -0.05,
        vz: (Math.random() - 0.5) * 0.12,
        size: eld ? 0.045 : 0.025,
        endSize: 0.005,
        r: eld ? 0.35 : 1.0,
        g: eld ? 1.65 : 0.86,
        b: eld ? 1.25 : 0.55,
        a: 0.55,
        life: 2.2 + Math.random() * 1.8,
        gravity: 0,
        drag: 0.2,
      });
    }

    // Periodic dynamic texture updates (12 Hz for silky CRT & clock without overhead)
    if (time - this._lastCrtUpdate > 0.085) {
      this._lastCrtUpdate = time;
      this.textures.renderCRT({
        day: state.day,
        money: state.displayMoney,
        rentDue: state.rentAmount,
        daysToRent: state.daysUntilRent,
        insight: state.insight,
        isOvertime: state.isOvertime,
        clockStr: state.getClockString(),
        deptName: state.dept.name,
        message: state.crtMessage,
        time,
      });
    }
    if (time - this._lastClockUpdate > 0.12) {
      this._lastClockUpdate = time;
      this.textures.renderClock(state.getClockFloat(), state.insight, time);
    }
  }

  render(renderer, time, state, taskCtrl) {
    this._matIdx = 0;
    const ins = state.insight / 100;
    const ot = state.isOvertime ? 1 : 0;
    const mats = this.textures.materials;

    // Trauma-based Camera Shake
    const shake = this.trauma * this.trauma;
    const sx = (Math.sin(time * 57.3) * 0.6 + Math.cos(time * 83.1) * 0.4) * shake * 0.11;
    const sy = (Math.cos(time * 63.7) * 0.6 + Math.sin(time * 91.2) * 0.4) * shake * 0.09;
    const roll = Math.sin(time * 41.0) * shake * 0.045;
    const up = [Math.sin(roll), Math.cos(roll), 0];

    renderer.setCamera(
      [this.camPos[0] + sx, this.camPos[1] + sy, this.camPos[2]],
      [this.camTarget[0] + sx * 0.5, this.camTarget[1] + sy * 0.5, this.camTarget[2]],
      up,
      0.86
    );

    // =========================================================================
    // LIGHTING MOOD: Warm Tungsten Corporate -> Crimson Overtime -> Jade/Gold Eldritch
    // =========================================================================
    const L = renderer.lights;
    L.shadowTarget.set([0, 0.25, -0.2]);
    L.shadowOrtho = 4.6;
    L.dirDir.set([-0.32, -0.84, -0.44]);

    // Key directional hall light
    const dirR = lerp(lerp(1.05, 0.72, ot), 0.42, ins);
    const dirG = lerp(lerp(1.02, 0.44, ot), 0.92, ins);
    const dirB = lerp(lerp(0.95, 0.42, ot), 0.80, ins);
    L.dirColor.set([dirR, dirG, dirB]);

    // Warm Desk Lamp SpotLight (hero warm pool on the workspace!)
    L.spotPos.set([-0.82, 1.18, -0.18]);
    L.spotDir.set([0.46, -0.86, 0.18]);
    const fl = this.deskLightFlicker;
    L.spotColor.set([
      lerp(5.2, 4.4, ins) * fl,
      lerp(3.6, 3.8, ins) * fl,
      lerp(1.8, 2.4, ins) * fl,
    ]);
    L.spotCosOuter = Math.cos(0.92);
    L.spotCosInner = Math.cos(0.42);

    // Point Light 0: CRT Monitor Glow on right side of desk
    L.points[0].pos = [1.02, 0.56, -0.16];
    L.points[0].color = ins > 0.45 ? [0.45, 2.4, 1.85] : [2.1, 1.45, 0.55];
    L.points[0].radius = 3.2;

    // Point Light 1: Deep Hall Overhead / Eldritch Core Glow
    L.points[1].pos = [0.0, 2.8, -6.5];
    L.points[1].color = ot && ins < 0.55
      ? [2.8, 0.55, 0.42]
      : [lerp(1.2, 0.45, ins), lerp(1.5, 2.6, ins), lerp(1.4, 2.1, ins)];
    L.points[1].radius = 16.0;

    // Point Light 2: Anomaly / Abyss Slot glow on desk
    const anomPulse = (0.65 + 0.35 * Math.sin(time * 4.0)) * (taskCtrl?.currentTask?.isAnomalous ? 1.8 : ins * 0.9);
    L.points[2].pos = [0.0, 0.35, -0.62];
    L.points[2].color = [0.25 * anomPulse, 2.2 * anomPulse, 1.7 * anomPulse];
    L.points[2].radius = 2.8;

    // Point Light 3: Far Sovereign Halo (wakes up at high Insight)
    L.points[3].pos = [0.0, 3.6, -12.5];
    L.points[3].color = [2.6 * ins, 1.85 * ins, 0.55 * ins];
    L.points[3].radius = 18.0;

    // Ambient & Atmospheric Fog
    L.ambientSky.set([
      lerp(lerp(0.18, 0.12, ot), 0.08, ins),
      lerp(lerp(0.21, 0.10, ot), 0.22, ins),
      lerp(lerp(0.22, 0.11, ot), 0.20, ins),
    ]);
    L.ambientGround.set([0.07, 0.065, 0.065]);
    L.fogColor.set([
      lerp(lerp(0.055, 0.055, ot), 0.024, ins),
      lerp(lerp(0.068, 0.032, ot), 0.062, ins),
      lerp(lerp(0.072, 0.036, ot), 0.060, ins),
    ]);
    L.fogDensity = lerp(0.044, 0.062, ins);

    // =========================================================================
    // 1. WORKSTATION DESK & PROPS
    // =========================================================================
    // Main heavy steel desk slab
    renderer.draw({
      mesh: this.meshes.get('rbox'),
      modelMat: this._nextMat([0, -0.09, 0.02], [0, 0, 0], [3.35, 0.16, 1.68]),
      mat: { maps: mats.steel, baseColor: [0.85, 0.88, 0.9], roughness: 0.42, metallic: 0.75, uvScale: [2.5, 1.4] },
    });
    // Desk front brass trim rail
    renderer.draw({
      mesh: this.meshes.get('rbox'),
      modelMat: this._nextMat([0, -0.02, 0.85], [0, 0, 0], [3.32, 0.045, 0.05]),
      mat: { maps: mats.brass, roughness: 0.3, metallic: 0.9 },
    });
    // Desk leatherette work mat (center)
    renderer.draw({
      mesh: this.meshes.get('rbox'),
      modelMat: this._nextMat([0, 0.004, 0.06], [0, 0, 0], [1.42, 0.016, 0.96]),
      mat: { maps: mats.deskMat, roughness: 0.68, metallic: 0.1, uvScale: [1, 1] },
    });

    // Left Pneumatic Chute / Conveyor Inlet
    renderer.draw({
      mesh: this.meshes.get('rbox'),
      modelMat: this._nextMat([-1.45, 0.12, -0.35], [0, 0.28, 0], [0.52, 0.24, 0.72]),
      mat: { maps: mats.steel, baseColor: [0.7, 0.74, 0.78], roughness: 0.45, metallic: 0.8 },
    });
    renderer.draw({
      mesh: this.meshes.get('box'),
      modelMat: this._nextMat([-1.45, 0.245, -0.35], [0, 0.28, 0], [0.54, 0.03, 0.74]),
      mat: { maps: mats.hazard, roughness: 0.6, metallic: 0.2 },
    });

    // Desk Lamp (Left-Back)
    const lampBase = [-1.18, 0.04, -0.32];
    renderer.draw({
      mesh: this.meshes.get('cylinder'),
      modelMat: this._nextMat(lampBase, [0, 0, 0], [0.34, 0.06, 0.34]),
      mat: { maps: mats.brass, roughness: 0.35, metallic: 0.85 },
    });
    renderer.draw({
      mesh: this.meshes.get('lampNeck'),
      modelMat: this._nextMat([-1.18, 0.06, -0.32], [0, 0.25, 0], [1, 1.05, 1]),
      mat: { maps: mats.brass, roughness: 0.32, metallic: 0.9 },
    });
    renderer.draw({
      mesh: this.meshes.get('lampShade'),
      modelMat: this._nextMat([-0.74, 0.87, -0.18], [0.16, 0.22, -0.32], [0.66, 0.66, 0.66]),
      mat: { maps: mats.steel, baseColor: [0.22, 0.36, 0.31], roughness: 0.28, metallic: 0.65, doubleSided: true },
    });
    // Glowing bulb inside shade
    renderer.draw({
      mesh: this.meshes.get('sphereLow'),
      modelMat: this._nextMat([-0.72, 0.90, -0.17], [0, 0, 0], [0.12, 0.12, 0.12]),
      mat: {
        unlit: true,
        baseColor: [1, 0.92, 0.7],
        emissive: [2.6 * fl, 1.9 * fl, 0.9 * fl],
        castShadow: false,
      },
    });

    // Right 3D CRT Monitor (Live dynamic screen!)
    const crtPos = [1.14, 0.36, -0.26];
    const crtRot = [0.06, -0.48, 0];
    // Stand
    renderer.draw({
      mesh: this.meshes.get('cylinder'),
      modelMat: this._nextMat([1.14, 0.06, -0.26], [0, 0, 0], [0.32, 0.12, 0.32]),
      mat: { maps: mats.steel, baseColor: [0.42, 0.45, 0.48], roughness: 0.5, metallic: 0.7 },
    });
    // Monitor casing
    renderer.draw({
      mesh: this.meshes.get('rbox'),
      modelMat: this._nextMat(crtPos, crtRot, [0.76, 0.58, 0.54]),
      mat: { maps: mats.steel, baseColor: [0.56, 0.54, 0.48], roughness: 0.55, metallic: 0.35 },
    });
    // CRT Screen Face (crisp high-contrast self-lit display!)
    const screenOffset = [
      crtPos[0] + Math.sin(crtRot[1]) * 0.276,
      crtPos[1] + 0.01,
      crtPos[2] + Math.cos(crtRot[1]) * 0.276,
    ];
    renderer.draw({
      mesh: this.meshes.get('plane'),
      modelMat: this._nextMat(screenOffset, [Math.PI * 0.5 + crtRot[0], crtRot[1], 0], [0.64, 1, 0.46]),
      mat: {
        unlit: true,
        albedoTex: this.textures.crtTex,
        baseColor: [1.15, 1.18, 1.12],
        emissive: [0.0, 0.0, 0.0],
        castShadow: false,
      },
    });

    // Stack of Earned 3D Brass Credit Tokens on Desk (grows with player money!)
    const tokenStacks = Math.min(24, Math.floor(state.displayMoney / 18));
    for (let i = 0; i < tokenStacks; i++) {
      const col = i % 3;
      const tier = Math.floor(i / 3);
      renderer.draw({
        mesh: this.meshes.get('cylinder'),
        modelMat: this._nextMat(
          [1.36 + (col - 1) * 0.11, 0.02 + tier * 0.024, 0.26 + (col === 1 ? -0.08 : 0.02)],
          [0, i * 0.4, 0],
          [0.085, 0.02, 0.085]
        ),
        mat: { maps: mats.brass, roughness: 0.22, metallic: 0.95, emissive: [0.12, 0.08, 0.01] },
      });
    }

    // =========================================================================
    // 2. SORTING TRAYS & ABYSSAL HATCH ON DESK
    // =========================================================================
    const hoverTray = taskCtrl?.hoveredTray || null;
    // Left Tray: DEFECT (Red)
    const leftGlow = hoverTray === 'defect' ? 1.8 : 0.35;
    renderer.draw({
      mesh: this.meshes.get('rbox'),
      modelMat: this._nextMat([-0.98, 0.025, 0.04], [0, 0.08, 0], [0.42, 0.05, 0.56]),
      mat: {
        maps: mats.steel,
        baseColor: [0.42, 0.16, 0.15],
        emissive: [0.95 * leftGlow, 0.15 * leftGlow, 0.12 * leftGlow],
        roughness: 0.42, metallic: 0.6,
      },
    });
    // Right Tray: NORMAL (Emerald/Amber)
    const rightGlow = hoverTray === 'normal' ? 1.8 : 0.35;
    renderer.draw({
      mesh: this.meshes.get('rbox'),
      modelMat: this._nextMat([0.96, 0.025, 0.12], [0, -0.1, 0], [0.42, 0.05, 0.52]),
      mat: {
        maps: mats.steel,
        baseColor: [0.16, 0.38, 0.26],
        emissive: [0.22 * rightGlow, 0.92 * rightGlow, 0.42 * rightGlow],
        roughness: 0.42, metallic: 0.6,
      },
    });
    // Center-Far Abyssal Hatch (Unlocks & glows once Insight >= 18%!)
    if (state.insight >= 18 || taskCtrl?.currentTask?.isAnomalous) {
      const abGlow = (hoverTray === 'abyss' ? 2.4 : 0.85) * (0.7 + 0.3 * Math.sin(time * 4.5));
      renderer.draw({
        mesh: this.meshes.get('torus'),
        modelMat: this._nextMat([0.0, 0.03, -0.58], [0, time * 0.7, 0], [0.56, 0.38, 0.56]),
        mat: {
          maps: mats.eldritchObsidian,
          emissive: [0.18 * abGlow, 1.35 * abGlow, 1.05 * abGlow],
          roughness: 0.2, metallic: 0.8,
        },
      });
      renderer.draw({
        mesh: this.meshes.get('cylinder'),
        modelMat: this._nextMat([0.0, 0.012, -0.58], [0, 0, 0], [0.48, 0.02, 0.48]),
        mat: {
          unlit: true,
          baseColor: [0.02, 0.08, 0.07],
          emissive: [0.08 * abGlow, 0.65 * abGlow, 0.52 * abGlow],
        },
      });
    }

    // Physical 3D Heavy Stamp Tool hovering ready above desk
    const stampPos = [
      taskCtrl?.stampPos?.[0] ?? 0.54,
      this.stampY.value,
      taskCtrl?.stampPos?.[2] ?? -0.14,
    ];
    const hasBloodSeal = state.hasRelic('blood_seal');
    renderer.draw({
      mesh: this.meshes.get('stampHandle'),
      modelMat: this._nextMat(stampPos, [this.stampTilt.value * 0.25, time * 0.2, this.stampTilt.value * 0.15], [0.42, 0.46, 0.42]),
      mat: {
        maps: hasBloodSeal ? mats.eldritchObsidian : mats.brass,
        emissive: hasBloodSeal ? [0.85, 0.22, 0.12] : [0.05, 0.04, 0.01],
        roughness: 0.28, metallic: 0.85,
      },
    });
    renderer.draw({
      mesh: this.meshes.get('rbox'),
      modelMat: this._nextMat([stampPos[0], stampPos[1] - 0.02, stampPos[2]], [0, 0, 0], [0.28, 0.05, 0.18]),
      mat: {
        maps: mats.steel,
        baseColor: hasBloodSeal ? [0.7, 0.15, 0.15] : [0.25, 0.26, 0.28],
        emissive: hasBloodSeal ? [1.2, 0.35, 0.15] : [0, 0, 0],
        roughness: 0.4, metallic: 0.8,
      },
    });

    // =========================================================================
    // 3. EQUIPPED 3D DESK RELICS (Physical interactive 3D objects!)
    // =========================================================================
    this._renderDeskRelics(renderer, time, state);

    // =========================================================================
    // 4. ARMORED OBSERVATION GLASS & STEEL FRAME (Shatters for True Shift!)
    // =========================================================================
    // Window frame posts & lintel
    renderer.draw({
      mesh: this.meshes.get('rbox'),
      modelMat: this._nextMat([-2.35, 1.65, -1.65], [0, 0, 0], [0.26, 3.6, 0.28]),
      mat: { maps: mats.steel, baseColor: [0.32, 0.36, 0.39], roughness: 0.45, metallic: 0.82 },
    });
    renderer.draw({
      mesh: this.meshes.get('rbox'),
      modelMat: this._nextMat([2.35, 1.65, -1.65], [0, 0, 0], [0.26, 3.6, 0.28]),
      mat: { maps: mats.steel, baseColor: [0.32, 0.36, 0.39], roughness: 0.45, metallic: 0.82 },
    });
    renderer.draw({
      mesh: this.meshes.get('rbox'),
      modelMat: this._nextMat([0, 3.32, -1.65], [0, 0, 0], [5.1, 0.32, 0.34]),
      mat: { maps: mats.steel, baseColor: [0.3, 0.34, 0.37], roughness: 0.48, metallic: 0.8 },
    });
    renderer.draw({
      mesh: this.meshes.get('rbox'),
      modelMat: this._nextMat([0, 0.02, -1.65], [0, 0, 0], [5.1, 0.22, 0.32]),
      mat: { maps: mats.hazard, roughness: 0.55, metallic: 0.35 },
    });

    if (this.glassIntact) {
      renderer.draw({
        mesh: this.meshes.get('plane'),
        modelMat: this._nextMat([0, 1.68, -1.65], [Math.PI * 0.5, 0, 0], [4.5, 1, 3.1]),
        mat: {
          baseColor: [lerp(0.65, 0.3, ins), lerp(0.85, 0.9, ins), lerp(0.82, 0.78, ins)],
          emissive: [0.03, 0.08 * ins, 0.07 * ins],
          roughness: 0.08, metallic: 0.2,
          opacity: 0.13 + ins * 0.06,
          castShadow: false, receiveShadow: false, doubleSided: true,
        },
      });
    }

    // =========================================================================
    // 5. THE COMBINAT HALL BEYOND THE GLASS (Transforms with Insight!)
    // =========================================================================
    // Wet industrial tile floor
    renderer.draw({
      mesh: this.meshes.get('plane'),
      modelMat: this._nextMat([0, -1.1, -9.0], [0, 0, 0], [20, 1, 24]),
      mat: { maps: mats.floorTile, roughness: 0.36, metallic: 0.35, uvScale: [7, 8] },
    });

    // Side brutalist walls
    renderer.draw({
      mesh: this.meshes.get('box'),
      modelMat: this._nextMat([-6.5, 2.2, -9.0], [0, 0, 0], [0.5, 7.2, 24]),
      mat: { maps: mats.concrete, roughness: 0.82, metallic: 0.08, uvScale: [6, 2] },
    });
    renderer.draw({
      mesh: this.meshes.get('box'),
      modelMat: this._nextMat([6.5, 2.2, -9.0], [0, 0, 0], [0.5, 7.2, 24]),
      mat: { maps: mats.concrete, roughness: 0.82, metallic: 0.08, uvScale: [6, 2] },
    });

    // Repeating Concrete Pillars -> Morph into breathing Eldritch Obsidian Columns & Rib Arches!
    for (let i = 0; i < this.pillars.length; i++) {
      const p = this.pillars[i];
      const useEld = ins > 0.52;
      renderer.draw({
        mesh: this.meshes.get('rbox'),
        modelMat: this._nextMat([p.x, 2.2, p.z], [0, 0, 0], [0.95, 6.8, 0.95]),
        mat: {
          maps: useEld ? mats.eldritchObsidian : mats.concrete,
          roughness: useEld ? 0.28 : 0.78,
          metallic: useEld ? 0.55 : 0.1,
          uvScale: [1, 3],
          warp: ins > 0.35 ? (ins - 0.35) * 0.9 : 0,
          eldritchPulse: ins > 0.45 ? (ins - 0.45) * 1.4 : 0,
        },
      });
    }

    // Overhead Fluorescent Light Strips (Day: mint-white | Overtime: red alert | High Insight: jade-gold!)
    for (let i = 0; i < 4; i++) {
      const z = -3.8 - i * 4.2;
      const flick = ((i === 1 && ot) || ins > 0.5) ? (0.75 + 0.25 * Math.sin(time * (6 + i * 3))) : 1;
      const em = ot && ins < 0.55
        ? [2.6 * flick, 0.35 * flick, 0.25 * flick]
        : [lerp(1.5, 0.4, ins) * flick, lerp(1.9, 2.2, ins) * flick, lerp(1.75, 1.7, ins) * flick];
      renderer.draw({
        mesh: this.meshes.get('box'),
        modelMat: this._nextMat([0, 4.9, z], [0, 0, 0], [4.2, 0.1, 0.22]),
        mat: { unlit: true, baseColor: [1, 1, 1], emissive: em, castShadow: false },
      });

      // Eldritch Gothic Rib Arches materialize overhead as Insight grows!
      if (ins > 0.4) {
        renderer.draw({
          mesh: this.meshes.get('ribArch'),
          modelMat: this._nextMat([0, -0.8, z], [0, 0, 0], [1.35, 1.05, 1.0]),
          mat: {
            maps: mats.eldritchObsidian,
            roughness: 0.3, metallic: 0.65,
            warp: (ins - 0.4) * 0.7,
            eldritchPulse: (ins - 0.4) * 1.3,
          },
        });
      }
    }

    // Giant Iconic Wall Clock of the Combinat (Center Hall)
    const clockY = 2.65 + (ins > 0.6 ? Math.sin(time * 1.2) * 0.14 : 0);
    renderer.draw({
      mesh: this.meshes.get('cylinder'),
      modelMat: this._nextMat([0, clockY, -10.8], [Math.PI * 0.5, 0, 0], [2.55, 0.18, 2.55]),
      mat: { maps: mats.brass, roughness: 0.32, metallic: 0.88 },
    });
    renderer.draw({
      mesh: this.meshes.get('plane'),
      modelMat: this._nextMat([0, clockY, -10.68], [Math.PI * 0.5, 0, 0], [2.42, 1, 2.42]),
      mat: {
        albedoTex: this.textures.clockTex,
        emissive: [0.16 + ins * 0.14, 0.15 + ins * 0.18, 0.1 + ins * 0.12],
        roughness: 0.28, castShadow: false,
      },
    });

    // Coworker Silhouettes (Normal at low insight -> Levitating elongated horror at high insight!)
    for (const cw of this.coworkers) {
      const levitate = Math.max(0, ins - 0.32) * 2.8;
      const y = -0.15 + levitate + Math.sin(time * 1.5 + cw.phase) * levitate * 0.16;
      const stretchY = 1.0 + Math.max(0, ins - 0.4) * 1.4;
      // Torso
      renderer.draw({
        mesh: this.meshes.get('cylinder'),
        modelMat: this._nextMat([cw.x, y, cw.z], [0, Math.sin(time * 0.4 + cw.phase) * 0.2, 0], [0.34, 1.15 * stretchY, 0.28]),
        mat: { baseColor: [0.06, 0.07, 0.08], roughness: 0.9, metallic: 0.1, rimColor: [0.15 * ins, 0.75 * ins, 0.6 * ins], rimPower: 2.2 },
      });
      // Head
      renderer.draw({
        mesh: this.meshes.get('sphereLow'),
        modelMat: this._nextMat([cw.x, y + 0.72 * stretchY, cw.z], [0, 0, 0], [0.3, 0.36, 0.3]),
        mat: { baseColor: [0.05, 0.06, 0.07], roughness: 0.85, rimColor: [0.8 * ins, 0.65 * ins, 0.2 * ins], rimPower: 2.0 },
      });
    }

    // =========================================================================
    // 6. LOVECRAFTIAN INSIGHT MANIFESTATIONS (Eyes, Tentacles, Sovereign Silhouette!)
    // =========================================================================
    // Giant Watching Eyes in the Hall tracking the player's mouse!
    for (const e of this.hallEyes) {
      if (ins < e.minIns) continue;
      const appear = clamp((ins - e.minIns) / 0.16, 0, 1);
      const sz = e.size * appear * (0.94 + 0.06 * Math.sin(time * 2.8 + e.pos[0]));
      // Look toward camera + mouse cursor offset
      const lookYaw = Math.atan2(this.mouseNdc[0] * 2.5 - e.pos[0], 2.2 - e.pos[2]);
      const lookPitch = -Math.atan2(1.4 + this.mouseNdc[1] * 1.4 - e.pos[1], Math.hypot(e.pos[0], 2.2 - e.pos[2]));
      renderer.draw({
        mesh: this.meshes.get('sphere'),
        modelMat: this._nextMat(e.pos, [lookPitch, lookYaw + Math.PI, 0], [sz, sz, sz]),
        mat: {
          maps: mats.eye,
          emissive: [0.35 * appear, 0.28 * appear, 0.08 * appear],
          roughness: 0.12, metallic: 0.1, castShadow: false,
        },
      });
    }

    // Writhing Tentacles around Hall Columns
    for (const t of this.hallTentacles) {
      if (ins < t.minIns) continue;
      const appear = clamp((ins - t.minIns) / 0.18, 0, 1);
      renderer.draw({
        mesh: this.meshes.get('tentacle'),
        modelMat: this._nextMat(
          t.pos,
          [t.rotX || 0, t.rotY + Math.sin(time * 0.9 + t.pos[2]) * 0.25, Math.sin(time * 1.3 + t.pos[0]) * 0.15],
          [t.scale * appear, t.scale * appear, t.scale * appear]
        ),
        mat: {
          maps: mats.chitin,
          roughness: 0.22, metallic: 0.25,
          warp: 1.15, eldritchPulse: 1.0,
        },
      });
    }

    // Colossal Silhouette of The Chronophage (Shift Sovereign) looming behind the clock at Insight 65%+
    if (ins > 0.62) {
      const sAppear = clamp((ins - 0.62) / 0.35, 0, 1);
      const sz = 2.6 + sAppear * 2.8;
      renderer.draw({
        mesh: this.meshes.get('torusThin'),
        modelMat: this._nextMat([0, 3.0, -14.2], [time * 0.35, time * 0.5, 0.2], [sz, sz, sz]),
        mat: {
          maps: mats.brass,
          emissive: [1.5 * sAppear, 1.05 * sAppear, 0.25 * sAppear],
          roughness: 0.2, metallic: 0.95, castShadow: false,
        },
      });
      renderer.draw({
        mesh: this.meshes.get('torusThin'),
        modelMat: this._nextMat([0, 3.0, -14.2], [-time * 0.42, 0.5, time * 0.3], [sz * 0.74, sz * 0.74, sz * 0.74]),
        mat: {
          maps: mats.eldritchObsidian,
          emissive: [0.25 * sAppear, 1.6 * sAppear, 1.25 * sAppear],
          roughness: 0.2, metallic: 0.9, castShadow: false,
        },
      });
    }
  }

  _renderDeskRelics(renderer, time, state) {
    const mats = this.textures.materials;
    state.relics.forEach((id, idx) => {
      if (idx >= this.relicSlotPositions.length) return;
      const base = this.relicSlotPositions[idx];
      const onCd = (state.relicCooldowns[id] || 0) > 0;
      const pulse = onCd ? 0.2 : (0.75 + 0.25 * Math.sin(time * 4 + idx));

      // Brass pedestal pad
      renderer.draw({
        mesh: this.meshes.get('cylinder'),
        modelMat: this._nextMat(base, [0, 0, 0], [0.22, 0.025, 0.22]),
        mat: { maps: mats.brass, roughness: 0.3, metallic: 0.9 },
      });

      const p = [base[0], base[1] + 0.02, base[2]];
      if (id === 'thermos') {
        renderer.draw({
          mesh: this.meshes.get('vessel'),
          modelMat: this._nextMat(p, [0, time * 0.3, 0], [0.42, 0.52, 0.42]),
          mat: { maps: mats.steel, baseColor: [0.75, 0.26, 0.2], roughness: 0.35, metallic: 0.7 },
        });
      } else if (id === 'metronome') {
        renderer.draw({
          mesh: this.meshes.get('cone'),
          modelMat: this._nextMat([p[0], p[1] + 0.14, p[2]], [0, 0.3, 0], [0.18, 0.28, 0.18]),
          mat: { maps: mats.brass, roughness: 0.28, metallic: 0.9 },
        });
        // Swinging pendulum arm
        renderer.draw({
          mesh: this.meshes.get('box'),
          modelMat: this._nextMat([p[0], p[1] + 0.16, p[2] + 0.07], [0, 0, Math.sin(time * 6.5) * 0.55], [0.018, 0.24, 0.018]),
          mat: { unlit: true, baseColor: [1, 0.9, 0.5], emissive: [1.4 * pulse, 1.0 * pulse, 0.3 * pulse] },
        });
      } else if (id === 'geiger') {
        renderer.draw({
          mesh: this.meshes.get('rbox'),
          modelMat: this._nextMat([p[0], p[1] + 0.09, p[2]], [0, -0.3, 0], [0.18, 0.14, 0.14]),
          mat: { maps: mats.steel, baseColor: [0.25, 0.3, 0.32], roughness: 0.4, metallic: 0.8 },
        });
        renderer.draw({
          mesh: this.meshes.get('sphereLow'),
          modelMat: this._nextMat([p[0], p[1] + 0.19, p[2]], [0, 0, 0], [0.07, 0.07, 0.07]),
          mat: { unlit: true, baseColor: [0.3, 1, 0.85], emissive: [0.3 * pulse, 2.2 * pulse, 1.6 * pulse] },
        });
      } else if (id === 'eye_jar') {
        // Glass jar with floating 3D Eye that literally tracks your cursor!
        const yaw = Math.atan2(this.mouseNdc[0] * 2.0 - p[0], 1.6 - p[2]);
        const pitch = -Math.atan2(1.2 + this.mouseNdc[1] - (p[1] + 0.15), 1.5);
        renderer.draw({
          mesh: this.meshes.get('sphere'),
          modelMat: this._nextMat([p[0], p[1] + 0.14 + Math.sin(time * 3) * 0.015, p[2]], [pitch, yaw + Math.PI, 0], [0.13, 0.13, 0.13]),
          mat: { maps: mats.eye, emissive: [0.2 * pulse, 0.75 * pulse, 0.55 * pulse], roughness: 0.1 },
        });
        renderer.draw({
          mesh: this.meshes.get('cylinder'),
          modelMat: this._nextMat([p[0], p[1] + 0.14, p[2]], [0, 0, 0], [0.19, 0.26, 0.19]),
          mat: { baseColor: [0.4, 0.95, 0.85], roughness: 0.08, metallic: 0.1, opacity: 0.28, castShadow: false },
        });
      } else if (id === 'blood_seal') {
        renderer.draw({
          mesh: this.meshes.get('crystal'),
          modelMat: this._nextMat([p[0], p[1] + 0.17 + Math.sin(time * 3.5) * 0.02, p[2]], [0, time * 1.4, 0], [0.14, 0.16, 0.14]),
          mat: { maps: mats.eldritchObsidian, emissive: [1.8 * pulse, 0.35 * pulse, 0.2 * pulse], roughness: 0.2, metallic: 0.8 },
        });
      } else if (id === 'idol') {
        renderer.draw({
          mesh: this.meshes.get('torusThin'),
          modelMat: this._nextMat([p[0], p[1] + 0.17, p[2]], [time * 1.1, time * 1.7, 0], [0.2, 0.2, 0.2]),
          mat: { maps: mats.brass, emissive: [1.4 * pulse, 1.0 * pulse, 0.25 * pulse], roughness: 0.2, metallic: 0.95 },
        });
        renderer.draw({
          mesh: this.meshes.get('crystal'),
          modelMat: this._nextMat([p[0], p[1] + 0.17, p[2]], [0, -time * 1.2, 0], [0.1, 0.14, 0.1]),
          mat: { maps: mats.brass, emissive: [0.8 * pulse, 0.55 * pulse, 0.1 * pulse], roughness: 0.2, metallic: 0.95 },
        });
      }
    });
  }
}
