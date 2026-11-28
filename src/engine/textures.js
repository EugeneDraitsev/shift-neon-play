// Procedural PBR Texture Generator (Albedo + Normal + Roughness/Metallic + Dynamic Canvas Textures)
import { tileableFbm2D, clamp, lerp } from './math.js';

function uploadTexture(gl, source, { wrap = gl.REPEAT, filter = gl.LINEAR, mipmap = true, aniso = 4, extAniso = null } = {}) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  if (mipmap) {
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  } else {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  }
  if (extAniso && aniso > 1) {
    gl.texParameterf(gl.TEXTURE_2D, extAniso.TEXTURE_MAX_ANISOTROPY_EXT, aniso);
  }
  return tex;
}

function uploadRGBA(gl, width, height, data, opts = {}) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  const wrap = opts.wrap ?? gl.REPEAT;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  if (opts.extAniso) {
    gl.texParameterf(gl.TEXTURE_2D, opts.extAniso.TEXTURE_MAX_ANISOTROPY_EXT, opts.aniso || 4);
  }
  return tex;
}

// Convert scalar heightfield [0..1] to tangent-space Normal Map RGBA via Sobel operator
function heightToNormalRGBA(heights, size, strength = 2.8) {
  const out = new Uint8Array(size * size * 4);
  const at = (x, y) => heights[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = at(x - 1, y - 1), t = at(x, y - 1), tr = at(x + 1, y - 1);
      const l = at(x - 1, y), r = at(x + 1, y);
      const bl = at(x - 1, y + 1), b = at(x, y + 1), br = at(x + 1, y + 1);
      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);
      let nx = -dx * strength;
      let ny = -dy * strength;
      let nz = 1.0;
      const inv = 1 / Math.hypot(nx, ny, nz);
      nx *= inv; ny *= inv; nz *= inv;
      const idx = (y * size + x) * 4;
      out[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }
  return out;
}

function buildPBRSet(glCtx, size, evalPixel, normalStrength = 2.6) {
  const gl = glCtx.gl;
  const albedo = new Uint8Array(size * size * 4);
  const rough = new Uint8Array(size * size * 4);
  const emissive = new Uint8Array(size * size * 4);
  const heights = new Float32Array(size * size);
  let hasEmissive = false;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const p = evalPixel(u, v, x, y, size);
      const i = y * size + x;
      const idx = i * 4;
      albedo[idx] = clamp(Math.round(p.r * 255), 0, 255);
      albedo[idx + 1] = clamp(Math.round(p.g * 255), 0, 255);
      albedo[idx + 2] = clamp(Math.round(p.b * 255), 0, 255);
      albedo[idx + 3] = 255;

      heights[i] = p.h;
      rough[idx] = clamp(Math.round((p.rough ?? 0.5) * 255), 0, 255);
      rough[idx + 1] = clamp(Math.round((p.metal ?? 0.2) * 255), 0, 255);
      rough[idx + 2] = 255;
      rough[idx + 3] = 255;

      const er = p.er ?? 0, eg = p.eg ?? 0, eb = p.eb ?? 0;
      if (er > 0.01 || eg > 0.01 || eb > 0.01) hasEmissive = true;
      emissive[idx] = clamp(Math.round(er * 255), 0, 255);
      emissive[idx + 1] = clamp(Math.round(eg * 255), 0, 255);
      emissive[idx + 2] = clamp(Math.round(eb * 255), 0, 255);
      emissive[idx + 3] = 255;
    }
  }
  const normal = heightToNormalRGBA(heights, size, normalStrength);
  const opts = { extAniso: glCtx.extAniso, aniso: Math.min(8, glCtx.maxAniso) };
  return {
    albedo: uploadRGBA(gl, size, size, albedo, opts),
    normal: uploadRGBA(gl, size, size, normal, opts),
    rough: uploadRGBA(gl, size, size, rough, opts),
    emissive: hasEmissive ? uploadRGBA(gl, size, size, emissive, opts) : null,
  };
}

export class TextureLibrary {
  constructor(glCtx) {
    this.glCtx = glCtx;
    this.gl = glCtx.gl;
    this.materials = {};
    this._generateAll();
    this._initDynamicCanvases();
  }

  _generateAll() {
    const g = this.glCtx;

    // 1. Brushed Dark Industrial Steel (Desk surface & heavy machinery)
    this.materials.steel = buildPBRSet(g, 256, (u, v) => {
      const grain = tileableFbm2D(u * 0.25, v * 3.0, 16, 3, 1.1);
      const grime = tileableFbm2D(u, v, 6, 4, 7.3);
      const scratch = Math.pow(tileableFbm2D(u * 0.5, v * 4.0, 16, 2, 13.7), 4);
      const seamX = (Math.abs(u - 0.5) < 0.006 || u < 0.008 || u > 0.992) ? -0.35 : 0;
      const seamY = (Math.abs(v - 0.5) < 0.006 || v < 0.008 || v > 0.992) ? -0.35 : 0;
      const base = 0.24 + grain * 0.09 - grime * 0.07 + scratch * 0.12 + (seamX + seamY) * 0.14;
      return {
        r: base * 0.95, g: base * 1.01, b: base * 1.06,
        h: 0.5 + grain * 0.2 + scratch * 0.2 + seamX + seamY,
        rough: clamp(0.28 + grime * 0.42 - scratch * 0.18, 0.12, 0.88),
        metal: 0.82,
      };
    }, 2.4);

    // 2. Brutalist Ribbed Concrete (Walls & Hall Pillars)
    this.materials.concrete = buildPBRSet(g, 256, (u, v) => {
      const n = tileableFbm2D(u, v, 8, 4, 21.4);
      const fine = tileableFbm2D(u, v, 32, 2, 42.1);
      const ribs = Math.sin(u * Math.PI * 16) * 0.5 + 0.5;
      const panel = (v % 0.5 < 0.015) ? -0.35 : 0;
      const damp = tileableFbm2D(u, v, 4, 3, 55.2);
      const c = 0.22 + n * 0.14 + fine * 0.05 - damp * 0.08 + panel * 0.15;
      return {
        r: c * 0.96, g: c * 1.0, b: c * 0.98,
        h: 0.5 + n * 0.35 + ribs * 0.12 + panel,
        rough: clamp(0.72 - damp * 0.25 + fine * 0.18, 0.35, 0.96),
        metal: 0.05,
      };
    }, 3.2);

    // 3. Industrial Wet Checkered Floor Tiles (Reflects neon & emergency lights!)
    this.materials.floorTile = buildPBRSet(g, 256, (u, v) => {
      const tx = (u * 4) % 1;
      const ty = (v * 4) % 1;
      const grout = (tx < 0.045 || ty < 0.045 || tx > 0.955 || ty > 0.955) ? 1 : 0;
      const checker = ((Math.floor(u * 4) + Math.floor(v * 4)) & 1) ? 0.04 : -0.02;
      const wear = tileableFbm2D(u, v, 6, 4, 9.2);
      const puddle = smoothstepLocal(0.54, 0.72, tileableFbm2D(u, v, 4, 3, 81.4));
      const base = grout ? 0.08 : (0.19 + checker + wear * 0.08 - puddle * 0.04);
      return {
        r: base * 0.92, g: base * 1.02, b: base * 1.05,
        h: grout ? 0.1 : (0.65 + wear * 0.15 - puddle * 0.1),
        rough: grout ? 0.92 : lerp(0.42 + wear * 0.22, 0.08, puddle),
        metal: puddle * 0.35 + 0.15,
      };
    }, 3.4);

    // 4. Warm Aged Bakelite / Desk Mat Leatherette
    this.materials.deskMat = buildPBRSet(g, 256, (u, v) => {
      const n = tileableFbm2D(u, v, 24, 3, 33.8);
      const worn = tileableFbm2D(u, v, 4, 3, 12.1);
      const edge = (u < 0.03 || u > 0.97 || v < 0.03 || v > 0.97) ? 0.18 : 0;
      return {
        r: 0.14 + worn * 0.06 + edge * 0.28,
        g: 0.17 + worn * 0.07 + edge * 0.22,
        b: 0.15 + worn * 0.05 + edge * 0.12,
        h: 0.5 + n * 0.18 + edge * 0.3,
        rough: clamp(0.55 + n * 0.25 - worn * 0.15, 0.25, 0.9),
        metal: edge > 0 ? 0.6 : 0.08,
      };
    }, 1.8);

    // 5. Tarnished Brass / Gold Hardware (Relics, Lamp, Clock, Boss Dial)
    this.materials.brass = buildPBRSet(g, 256, (u, v) => {
      const n = tileableFbm2D(u, v, 10, 4, 61.5);
      const patina = smoothstepLocal(0.58, 0.82, tileableFbm2D(u, v, 6, 3, 77.1));
      const r = lerp(0.76 + n * 0.12, 0.18, patina * 0.7);
      const gr = lerp(0.58 + n * 0.10, 0.48, patina * 0.7);
      const b = lerp(0.24 + n * 0.06, 0.40, patina * 0.7);
      return {
        r, g: gr, b,
        h: 0.55 + n * 0.25 - patina * 0.15,
        rough: lerp(0.22 + n * 0.18, 0.78, patina),
        metal: lerp(0.92, 0.25, patina),
      };
    }, 2.2);

    // 6. Eldritch Obsidian with Glowing Bioluminescent Jade/Gold Veins (True Shift & Boss!)
    this.materials.eldritchObsidian = buildPBRSet(g, 256, (u, v) => {
      const n1 = tileableFbm2D(u, v, 6, 4, 101.3);
      const n2 = tileableFbm2D(u + n1 * 0.12, v - n1 * 0.12, 8, 4, 204.7);
      const vein = smoothstepLocal(0.47, 0.51, n2) * smoothstepLocal(0.56, 0.51, n2);
      const rune = smoothstepLocal(0.72, 0.76, tileableFbm2D(u, v, 16, 2, 309.1));
      const glow = clamp(vein * 2.2 + rune * 0.7, 0, 1);
      return {
        r: 0.05 + n1 * 0.06 + glow * 0.18,
        g: 0.07 + n1 * 0.08 + glow * 0.45,
        b: 0.08 + n1 * 0.09 + glow * 0.38,
        h: 0.6 + n1 * 0.28 - vein * 0.35,
        rough: clamp(0.18 + n1 * 0.26, 0.08, 0.65),
        metal: 0.55,
        er: glow * 0.28 + rune * 0.75,
        eg: glow * 0.92 + rune * 0.58,
        eb: glow * 0.74 + rune * 0.18,
      };
    }, 3.6);

    // 7. Eldritch Chitin / Tentacle Flesh (Dark iridescent slick organic carapace)
    this.materials.chitin = buildPBRSet(g, 256, (u, v) => {
      const bands = Math.sin(v * Math.PI * 14 + tileableFbm2D(u, v, 6, 3, 88.2) * 3.0) * 0.5 + 0.5;
      const pores = tileableFbm2D(u, v, 18, 3, 94.5);
      const vein = smoothstepLocal(0.64, 0.75, pores);
      return {
        r: 0.12 + bands * 0.08 + vein * 0.15,
        g: 0.09 + bands * 0.10 + vein * 0.24,
        b: 0.10 + bands * 0.09 + vein * 0.18,
        h: 0.35 + bands * 0.45 + pores * 0.2,
        rough: clamp(0.16 + (1 - bands) * 0.22, 0.1, 0.5),
        metal: 0.25,
        er: vein * 0.22,
        eg: vein * 0.68,
        eb: vein * 0.52,
      };
    }, 3.8);

    // 8. Eldritch Watching Eye Texture (Golden Abyssal Iris + Slit Pupil + Veins)
    this.materials.eye = this._buildEyeTexture(256);

    // 9. Industrial Hazard Stripes (Yellow/Black worn caution trim)
    this.materials.hazard = buildPBRSet(g, 256, (u, v) => {
      const s = ((u * 6 + v * 6) % 1) < 0.5;
      const grime = tileableFbm2D(u, v, 10, 3, 19.8);
      const chip = grime > 0.68 ? 1 : 0;
      const r = chip ? 0.22 : (s ? 0.85 : 0.08);
      const gr = chip ? 0.23 : (s ? 0.60 : 0.08);
      const b = chip ? 0.24 : (s ? 0.12 : 0.09);
      return {
        r: r * (0.75 + grime * 0.35),
        g: gr * (0.75 + grime * 0.35),
        b: b * (0.75 + grime * 0.35),
        h: chip ? 0.3 : 0.65 + grime * 0.15,
        rough: chip ? 0.35 : 0.55 + grime * 0.25,
        metal: chip ? 0.75 : 0.15,
      };
    }, 2.0);
  }

  _buildEyeTexture(size) {
    const c = document.createElement('canvas');
    c.width = size; c.height = size;
    const ctx = c.getContext('2d');
    const cx = size / 2, cy = size / 2;

    // Sclera (aged parchment / bruised obsidian white)
    const bg = ctx.createRadialGradient(cx, cy, size * 0.1, cx, cy, size * 0.5);
    bg.addColorStop(0, '#ebe0c5');
    bg.addColorStop(0.65, '#b8a287');
    bg.addColorStop(1, '#3a1a1d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);

    // Blood/ichor capillaries
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2 + (i % 3) * 0.1;
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(40,180,145,0.45)' : 'rgba(155,25,35,0.55)';
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * size * 0.48, cy + Math.sin(a) * size * 0.48);
      ctx.quadraticCurveTo(
        cx + Math.cos(a + 0.18) * size * 0.34,
        cy + Math.sin(a + 0.18) * size * 0.34,
        cx + Math.cos(a) * size * 0.24,
        cy + Math.sin(a) * size * 0.24
      );
      ctx.stroke();
    }

    // Golden-Amber Abyssal Iris
    const iris = ctx.createRadialGradient(cx, cy, size * 0.05, cx, cy, size * 0.24);
    iris.addColorStop(0, '#fff2a6');
    iris.addColorStop(0.45, '#e8a224');
    iris.addColorStop(0.82, '#1c8c72');
    iris.addColorStop(1, '#081a18');
    ctx.fillStyle = iris;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.24, 0, Math.PI * 2);
    ctx.fill();

    // Iris radial fibers
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      ctx.strokeStyle = i % 2 ? 'rgba(255,240,160,0.4)' : 'rgba(8,30,28,0.45)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * size * 0.08, cy + Math.sin(a) * size * 0.08);
      ctx.lineTo(cx + Math.cos(a) * size * 0.23, cy + Math.sin(a) * size * 0.23);
      ctx.stroke();
    }

    // Slit vertical pupil
    ctx.fillStyle = '#050406';
    ctx.beginPath();
    ctx.ellipse(cx, cy, size * 0.055, size * 0.17, 0, 0, Math.PI * 2);
    ctx.fill();

    // Specular catchlight
    ctx.fillStyle = 'rgba(255,250,235,0.85)';
    ctx.beginPath();
    ctx.arc(cx - size * 0.07, cy - size * 0.08, size * 0.032, 0, Math.PI * 2);
    ctx.fill();

    const tex = uploadTexture(this.gl, c, { wrap: this.gl.CLAMP_TO_EDGE, extAniso: this.glCtx.extAniso });
    return { albedo: tex, normal: null, rough: null, emissive: null };
  }

  _initDynamicCanvases() {
    // 1. Dynamic CRT Monitor Texture (512x384)
    this.crtCanvas = document.createElement('canvas');
    this.crtCanvas.width = 512;
    this.crtCanvas.height = 384;
    this.crtCtx = this.crtCanvas.getContext('2d');
    this.crtTex = uploadTexture(this.gl, this.crtCanvas, { wrap: this.gl.CLAMP_TO_EDGE, mipmap: false });

    // 2. Dynamic Task Form / Part Surface Texture (512x512)
    this.taskCanvas = document.createElement('canvas');
    this.taskCanvas.width = 512;
    this.taskCanvas.height = 512;
    this.taskCtx = this.taskCanvas.getContext('2d');
    this.taskTex = uploadTexture(this.gl, this.taskCanvas, { wrap: this.gl.CLAMP_TO_EDGE, mipmap: false });

    // 3. Dynamic Wall Clock Texture (512x512)
    this.clockCanvas = document.createElement('canvas');
    this.clockCanvas.width = 512;
    this.clockCanvas.height = 512;
    this.clockCtx = this.clockCanvas.getContext('2d');
    this.clockTex = uploadTexture(this.gl, this.clockCanvas, { wrap: this.gl.CLAMP_TO_EDGE, mipmap: false });
  }

  uploadDynamic(tex, canvas) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  }

  // Render live CRT terminal screen with corporate data that glitches into eldritch whispers
  renderCRT({ day, money, rentDue, daysToRent, insight, isOvertime, clockStr, deptName, message, time }) {
    const ctx = this.crtCtx;
    const w = 512, h = 384;
    const ins = insight / 100;

    ctx.fillStyle = ins > 0.55 ? '#030b09' : '#050b08';
    ctx.fillRect(0, 0, w, h);

    // Subtle phosphor vignette
    const grad = ctx.createRadialGradient(w / 2, h / 2, 40, w / 2, h / 2, w * 0.65);
    grad.addColorStop(0, ins > 0.5 ? 'rgba(32, 210, 165, 0.12)' : 'rgba(230, 175, 70, 0.10)');
    grad.addColorStop(1, 'rgba(0,0,0,0.82)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const accent = ins > 0.6 ? '#3ff2c0' : (isOvertime ? '#ff6b4a' : '#f2b84b');
    const dim = ins > 0.6 ? '#1f7a64' : '#7a6838';

    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(14, 14, w - 28, h - 28);

    ctx.fillStyle = accent;
    ctx.font = 'bold 20px monospace';
    ctx.fillText(`КОМБИНАТ «СМЕНА» // ${deptName}`, 28, 46);

    ctx.fillStyle = dim;
    ctx.fillRect(28, 56, w - 56, 2);

    ctx.fillStyle = '#e7ebd8';
    ctx.font = 'bold 34px monospace';
    ctx.fillText(`ДЕНЬ ${day}   ${clockStr}`, 28, 102);

    ctx.font = '20px monospace';
    ctx.fillStyle = accent;
    ctx.fillText(`БАЛАНС:    ${Math.floor(money)} ¤`, 28, 144);
    ctx.fillStyle = '#d8b46e';
    ctx.fillText(`ЖИЗНЬ:     -100 ¤ / ДЕНЬ`, 28, 174);
    ctx.fillStyle = daysToRent <= 1 ? '#ff574d' : '#d8b46e';
    ctx.fillText(`АРЕНДА:    -${rentDue} ¤ (ЧЕРЕЗ ${daysToRent} ДН.)`, 28, 204);

    // Insight bar
    ctx.fillStyle = dim;
    ctx.fillRect(28, 224, w - 56, 2);
    ctx.fillStyle = ins > 0.2 ? '#3ff2c0' : '#6c7c72';
    ctx.font = 'bold 18px monospace';
    const label = ins < 0.2 ? 'ВОСПРИЯТИЕ: НОРМА' : `ОЗАРЕНИЕ: ${Math.floor(insight)}%`;
    ctx.fillText(label, 28, 254);

    ctx.strokeStyle = ins > 0.2 ? '#3ff2c0' : '#4a5a52';
    ctx.strokeRect(28, 266, w - 56, 18);
    ctx.fillStyle = ins >= 1.0 ? '#ffd052' : '#2ee0ad';
    ctx.fillRect(30, 268, (w - 60) * clamp(ins, 0, 1), 14);

    // Bottom live message / eldritch whisper
    ctx.fillStyle = ins > 0.5 ? '#ffdf78' : '#b7d4c0';
    ctx.font = ins > 0.65 ? 'italic bold 19px serif' : '17px monospace';
    const msg = message || (isOvertime ? 'РЕЖИМ ОВЕРТАЙМА: x1.9 ОПЛАТА' : 'ВЫПОЛНЯЙТЕ КВОТУ БЕЗ ЗАДЕРЖЕК');
    ctx.fillText(msg.slice(0, 42), 28, 326);
    if (msg.length > 42) ctx.fillText(msg.slice(42, 84), 28, 350);

    // Glitch horizontal tearing on high insight
    if (ins > 0.35 && Math.sin(time * 7.3) > 0.84) {
      const gy = Math.floor(((Math.sin(time * 31.1) * 0.5 + 0.5) * h));
      ctx.fillStyle = 'rgba(55, 240, 190, 0.22)';
      ctx.fillRect(14, gy, w - 28, 6);
    }

    // Scanlines
    ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
    for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1.5);

    this.uploadDynamic(this.crtTex, this.crtCanvas);
  }

  // Render live 3D wall clock face (strictly circular with alpha outside rim!)
  renderClock(hourFloat, insight, time) {
    const ctx = this.clockCtx;
    const s = 512, cx = 256, cy = 256, r = 236;
    const ins = insight / 100;

    ctx.clearRect(0, 0, s, s);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = ins > 0.6 ? '#0c1514' : '#cfc5ad';
    ctx.fill();

    // Rim
    ctx.strokeStyle = ins > 0.5 ? '#c79b3b' : '#2a2c2b';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    // Inner rune ring at high insight
    if (ins > 0.35) {
      ctx.strokeStyle = `rgba(44, 230, 180, ${(ins - 0.35) * 0.9})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.68, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Hour numerals (12 normal, 13th eldritch XIII appears on high insight!)
    const count = ins > 0.72 ? 13 : 12;
    const romans = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XIII'];
    ctx.fillStyle = ins > 0.6 ? '#f0c451' : '#1b1d1c';
    ctx.font = 'bold 30px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 - Math.PI / 2;
      const tx = cx + Math.cos(a) * (r * 0.8);
      const ty = cy + Math.sin(a) * (r * 0.8);
      ctx.fillText(romans[i % romans.length], tx, ty);
    }

    // Hands
    const hAngle = ((hourFloat % 12) / 12) * Math.PI * 2 - Math.PI / 2;
    const mAngle = ((hourFloat % 1) * Math.PI * 2) - Math.PI / 2;
    const secSign = ins > 0.8 ? -1 : 1;
    const sAngle = (time * 0.8 * secSign) - Math.PI / 2;

    // Hour hand
    ctx.strokeStyle = ins > 0.6 ? '#f0c451' : '#181a1a';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(hAngle) * 115, cy + Math.sin(hAngle) * 115);
    ctx.stroke();

    // Minute hand
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(mAngle) * 165, cy + Math.sin(mAngle) * 165);
    ctx.stroke();

    // Red / Jade second hand
    ctx.strokeStyle = ins > 0.55 ? '#2ce6b5' : '#c9382b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(sAngle) * 185, cy + Math.sin(sAngle) * 185);
    ctx.stroke();

    ctx.fillStyle = '#c89d4e';
    ctx.beginPath();
    ctx.arc(cx, cy, 14, 0, Math.PI * 2);
    ctx.fill();

    this.uploadDynamic(this.clockTex, this.clockCanvas);
  }

  // Render live surface of current Task Object (Office Form OR Factory Core Plate!)
  renderTaskSurface({ dept, title, code, lines, isAnomalous, isDefect, insight, stamped, stampText, progress }) {
    const ctx = this.taskCtx;
    const s = 512;
    const ins = insight / 100;

    if (dept === 'office') {
      // Aged archival dossier paper (darkens/veins when anomalous!)
      ctx.fillStyle = isAnomalous ? '#d8ceb2' : '#e8dec5';
      ctx.fillRect(0, 0, s, s);

      // Subtle paper fiber lines & coffee/ichor stain
      ctx.strokeStyle = 'rgba(60, 50, 35, 0.08)';
      ctx.lineWidth = 1;
      for (let y = 0; y < s; y += 16) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(s, y); ctx.stroke();
      }
      if (isAnomalous) {
        const stain = ctx.createRadialGradient(380, 360, 12, 380, 360, 150);
        stain.addColorStop(0, 'rgba(18, 95, 78, 0.42)');
        stain.addColorStop(0.6, 'rgba(20, 45, 42, 0.18)');
        stain.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = stain;
        ctx.fillRect(0, 0, s, s);
      }

      // Header frame
      ctx.strokeStyle = isAnomalous ? '#145a4c' : '#2b2823';
      ctx.lineWidth = 5;
      ctx.strokeRect(24, 24, s - 48, s - 48);
      ctx.fillStyle = isAnomalous ? '#143b35' : '#24221f';
      ctx.fillRect(24, 24, s - 48, 66);

      ctx.fillStyle = isAnomalous ? '#5af2c8' : '#e8dec5';
      ctx.font = 'bold 24px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(title, 42, 65);

      ctx.fillStyle = isDefect ? '#b52822' : (isAnomalous ? '#186b59' : '#3a352c');
      ctx.font = 'bold 20px monospace';
      ctx.fillText(`КОД: ${code}`, 42, 126);

      ctx.fillStyle = '#25221d';
      ctx.font = '19px monospace';
      lines.forEach((ln, idx) => {
        ctx.fillStyle = (isAnomalous && idx >= 2) ? '#0f5c4a' : '#25221d';
        ctx.fillText(ln, 42, 174 + idx * 36);
      });

      // Signature / Seal / Eldritch Sigil box at bottom
      ctx.strokeStyle = isDefect ? '#b52822' : '#4a4337';
      ctx.lineWidth = 2;
      ctx.strokeRect(42, 338, 428, 122);

      if (isAnomalous) {
        // Draw occult eye sigil on the form!
        ctx.strokeStyle = '#11755f';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(256, 399, 78, 34, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(256, 399, 22, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#11755f';
        ctx.beginPath();
        ctx.ellipse(256, 399, 7, 18, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (isDefect) {
        // Red tear / invalid barcode
        ctx.strokeStyle = '#b52822';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(75, 360); ctx.lineTo(435, 440);
        ctx.moveTo(435, 360); ctx.lineTo(75, 440);
        ctx.stroke();
      } else {
        // Clean barcode
        ctx.fillStyle = '#24221f';
        for (let i = 0; i < 34; i++) {
          const bw = ((i * 7 + 3) % 5) + 2;
          ctx.fillRect(68 + i * 11, 366, bw, 64);
        }
      }
    } else {
      // FACTORY: Brushed machined core housing plate with schematics & status LEDs
      ctx.fillStyle = isAnomalous ? '#142624' : '#262d32';
      ctx.fillRect(0, 0, s, s);

      ctx.strokeStyle = isAnomalous ? '#2ee6b5' : (isDefect ? '#d93d32' : '#d49e3d');
      ctx.lineWidth = 8;
      ctx.strokeRect(20, 20, s - 40, s - 40);

      // Corner bolts
      ctx.fillStyle = '#7c8890';
      for (const [bx, by] of [[44, 44], [s - 44, 44], [44, s - 44], [s - 44, s - 44]]) {
        ctx.beginPath(); ctx.arc(bx, by, 14, 0, Math.PI * 2); ctx.fill();
      }

      ctx.fillStyle = isAnomalous ? '#4cf5c7' : '#f0c451';
      ctx.font = 'bold 24px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(title, 44, 88);

      ctx.fillStyle = isDefect ? '#ff5c4d' : '#c6d4d8';
      ctx.font = 'bold 20px monospace';
      ctx.fillText(`СЕРИЯ // ${code}`, 44, 128);

      ctx.font = '18px monospace';
      lines.forEach((ln, idx) => {
        ctx.fillStyle = isAnomalous && idx >= 2 ? '#4cf5c7' : '#a9bcc2';
        ctx.fillText(ln, 44, 174 + idx * 34);
      });

      // Central schematic ring / bio-core
      ctx.strokeStyle = isAnomalous ? '#2ee6b5' : (isDefect ? '#d93d32' : '#d49e3d');
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(256, 378, 72, 0, Math.PI * 2);
      ctx.stroke();
      if (isAnomalous) {
        // Organic pulsing veins inside the metal plate
        ctx.fillStyle = 'rgba(46, 230, 181, 0.28)';
        ctx.beginPath(); ctx.arc(256, 378, 56, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#f0c451';
        ctx.beginPath(); ctx.ellipse(256, 378, 12, 34, 0, 0, Math.PI * 2); ctx.fill();
      } else {
        // Precision gear spokes
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(256 + Math.cos(a) * 24, 378 + Math.sin(a) * 24);
          ctx.lineTo(256 + Math.cos(a) * 68, 378 + Math.sin(a) * 68);
          ctx.stroke();
        }
      }
    }

    // Progress bar on object itself
    if (progress > 0 && progress < 1) {
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(42, 474, 428, 14);
      ctx.fillStyle = isAnomalous ? '#2ee6b5' : '#f0b840';
      ctx.fillRect(42, 474, 428 * progress, 14);
    }

    // Stamp mark if stamped!
    if (stamped) {
      ctx.save();
      ctx.translate(275, 290);
      ctx.rotate(-0.22);
      const col = stampText === 'БРАК' ? '#c92a24' : (stampText === 'БЕЗДНА' ? '#20e3b2' : '#1d8a55');
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = 8;
      ctx.strokeRect(-145, -42, 290, 84);
      ctx.font = 'bold 42px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(stampText || 'ПРИНЯТО', 0, 2);
      ctx.restore();
    }

    // Subtle insight ink bleed on normal forms at high insight
    if (ins > 0.55 && !isAnomalous) {
      ctx.fillStyle = `rgba(20, 120, 95, ${(ins - 0.55) * 0.25})`;
      ctx.font = 'italic 16px serif';
      ctx.textAlign = 'right';
      ctx.fillText('...время истекает...', s - 36, s - 34);
    }

    this.uploadDynamic(this.taskTex, this.taskCanvas);
  }
}

function smoothstepLocal(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}
