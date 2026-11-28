// Procedural 3D Mesh Builder with Automatic Tangent Calculation for WebGL2 PBR

function computeTangents(positions, normals, uvs, indices) {
  const vCount = positions.length / 3;
  const tan1 = new Float32Array(vCount * 3);
  const tan2 = new Float32Array(vCount * 3);

  for (let i = 0; i < indices.length; i += 3) {
    const i0 = indices[i], i1 = indices[i + 1], i2 = indices[i + 2];
    const x0 = positions[i0 * 3], y0 = positions[i0 * 3 + 1], z0 = positions[i0 * 3 + 2];
    const x1 = positions[i1 * 3], y1 = positions[i1 * 3 + 1], z1 = positions[i1 * 3 + 2];
    const x2 = positions[i2 * 3], y2 = positions[i2 * 3 + 1], z2 = positions[i2 * 3 + 2];

    const u0 = uvs[i0 * 2], v0 = uvs[i0 * 2 + 1];
    const u1 = uvs[i1 * 2], v1 = uvs[i1 * 2 + 1];
    const u2 = uvs[i2 * 2], v2 = uvs[i2 * 2 + 1];

    const dx1 = x1 - x0, dy1 = y1 - y0, dz1 = z1 - z0;
    const dx2 = x2 - x0, dy2 = y2 - y0, dz2 = z2 - z0;
    const du1 = u1 - u0, dv1 = v1 - v0;
    const du2 = u2 - u0, dv2 = v2 - v0;

    const denom = du1 * dv2 - du2 * dv1;
    const r = Math.abs(denom) > 1e-6 ? 1.0 / denom : 0.0;

    const sx = (dv2 * dx1 - dv1 * dx2) * r;
    const sy = (dv2 * dy1 - dv1 * dy2) * r;
    const sz = (dv2 * dz1 - dv1 * dz2) * r;

    const tx = (du1 * dx2 - du2 * dx1) * r;
    const ty = (du1 * dy2 - du2 * dy1) * r;
    const tz = (du1 * dz2 - du2 * dz1) * r;

    for (const idx of [i0, i1, i2]) {
      tan1[idx * 3] += sx; tan1[idx * 3 + 1] += sy; tan1[idx * 3 + 2] += sz;
      tan2[idx * 3] += tx; tan2[idx * 3 + 1] += ty; tan2[idx * 3 + 2] += tz;
    }
  }

  const tangents = new Float32Array(vCount * 4);
  for (let i = 0; i < vCount; i++) {
    const nx = normals[i * 3], ny = normals[i * 3 + 1], nz = normals[i * 3 + 2];
    let tx = tan1[i * 3], ty = tan1[i * 3 + 1], tz = tan1[i * 3 + 2];

    const ndt = nx * tx + ny * ty + nz * tz;
    tx -= nx * ndt; ty -= ny * ndt; tz -= nz * ndt;
    const len = Math.hypot(tx, ty, tz);
    if (len > 1e-6) {
      tx /= len; ty /= len; tz /= len;
    } else {
      // Fallback orthogonal tangent
      if (Math.abs(ny) < 0.9) {
        tx = nz; ty = 0; tz = -nx;
      } else {
        tx = 1; ty = 0; tz = 0;
      }
      const fl = Math.hypot(tx, ty, tz) || 1;
      tx /= fl; ty /= fl; tz /= fl;
    }
    const cx = ny * tz - nz * ty;
    const cy = nz * tx - nx * tz;
    const cz = nx * ty - ny * tx;
    const w = (cx * tan2[i * 3] + cy * tan2[i * 3 + 1] + cz * tan2[i * 3 + 2]) < 0 ? -1.0 : 1.0;

    tangents[i * 4] = tx;
    tangents[i * 4 + 1] = ty;
    tangents[i * 4 + 2] = tz;
    tangents[i * 4 + 3] = w;
  }
  return tangents;
}

export function uploadMesh(gl, data) {
  const positions = new Float32Array(data.positions);
  const normals = new Float32Array(data.normals);
  const uvs = new Float32Array(data.uvs);
  const indices = (positions.length / 3) > 65535
    ? new Uint32Array(data.indices)
    : new Uint16Array(data.indices);
  const tangents = computeTangents(positions, normals, uvs, indices);

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  const buffers = [];
  const bindAttrib = (loc, arr, size) => {
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    buffers.push(buf);
  };

  bindAttrib(0, positions, 3);
  bindAttrib(1, normals, 3);
  bindAttrib(2, uvs, 2);
  bindAttrib(3, tangents, 4);

  const ibo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  buffers.push(ibo);

  gl.bindVertexArray(null);
  return {
    vao,
    buffers,
    indexCount: indices.length,
    indexType: indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
  };
}

export function createBoxData(w = 1, h = 1, d = 1) {
  const hw = w * 0.5, hh = h * 0.5, hd = d * 0.5;
  const faces = [
    // +Z
    { n: [0, 0, 1], v: [[-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd]] },
    // -Z
    { n: [0, 0, -1], v: [[hw, -hh, -hd], [-hw, -hh, -hd], [-hw, hh, -hd], [hw, hh, -hd]] },
    // +Y
    { n: [0, 1, 0], v: [[-hw, hh, hd], [hw, hh, hd], [hw, hh, -hd], [-hw, hh, -hd]] },
    // -Y
    { n: [0, -1, 0], v: [[-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd], [-hw, -hh, hd]] },
    // +X
    { n: [1, 0, 0], v: [[hw, -hh, hd], [hw, -hh, -hd], [hw, hh, -hd], [hw, hh, hd]] },
    // -X
    { n: [-1, 0, 0], v: [[-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd], [-hw, hh, -hd]] },
  ];
  const positions = [], normals = [], uvs = [], indices = [];
  let base = 0;
  for (const f of faces) {
    for (let i = 0; i < 4; i++) {
      positions.push(...f.v[i]);
      normals.push(...f.n);
    }
    uvs.push(0, 1, 1, 1, 1, 0, 0, 0);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    base += 4;
  }
  return { positions, normals, uvs, indices };
}

// Smooth chamfered/rounded box (catches specular highlights cleanly like AAA assets!)
export function createRoundedBoxData(w = 1, h = 1, d = 1, bevel = 0.06, segs = 2) {
  // Build by projecting subdivided cube corners onto a rounded-box SDF
  const steps = Math.max(2, segs * 2 + 2);
  const hw = w * 0.5, hh = h * 0.5, hd = d * 0.5;
  const r = Math.min(bevel, hw * 0.45, hh * 0.45, hd * 0.45);
  const ix = hw - r, iy = hh - r, iz = hd - r;

  const positions = [], normals = [], uvs = [], indices = [];
  const faceAxes = [
    { u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] },
    { u: [-1, 0, 0], v: [0, 1, 0], n: [0, 0, -1] },
    { u: [1, 0, 0], v: [0, 0, -1], n: [0, 1, 0] },
    { u: [1, 0, 0], v: [0, 0, 1], n: [0, -1, 0] },
    { u: [0, 0, -1], v: [0, 1, 0], n: [1, 0, 0] },
    { u: [0, 0, 1], v: [0, 1, 0], n: [-1, 0, 0] },
  ];

  // Non-uniform parameter sampling clustered near edges for sharp bevel resolution
  const tVals = [];
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    // Slight S-curve clustering toward 0 and 1
    const s = f < 0.5 ? Math.pow(f * 2, 1.35) * 0.5 : 1 - Math.pow((1 - f) * 2, 1.35) * 0.5;
    tVals.push(s * 2 - 1);
  }

  let vOffset = 0;
  for (const ax of faceAxes) {
    for (let j = 0; j <= steps; j++) {
      for (let i = 0; i <= steps; i++) {
        const su = tVals[i], sv = tVals[j];
        const px = (ax.u[0] * su + ax.v[0] * sv + ax.n[0]) * hw;
        const py = (ax.u[1] * su + ax.v[1] * sv + ax.n[1]) * hh;
        const pz = (ax.u[2] * su + ax.v[2] * sv + ax.n[2]) * hd;

        const cx = Math.max(-ix, Math.min(ix, px));
        const cy = Math.max(-iy, Math.min(iy, py));
        const cz = Math.max(-iz, Math.min(iz, pz));

        let dx = px - cx, dy = py - cy, dz = pz - cz;
        const len = Math.hypot(dx, dy, dz);
        let nx, ny, nz;
        if (len > 1e-6) {
          nx = dx / len; ny = dy / len; nz = dz / len;
        } else {
          nx = ax.n[0]; ny = ax.n[1]; nz = ax.n[2];
        }
        positions.push(cx + nx * r, cy + ny * r, cz + nz * r);
        normals.push(nx, ny, nz);
        uvs.push(su * 0.5 + 0.5, 0.5 - sv * 0.5);
      }
    }
    const row = steps + 1;
    for (let j = 0; j < steps; j++) {
      for (let i = 0; i < steps; i++) {
        const a = vOffset + j * row + i;
        const b = a + 1;
        const c = a + row;
        const dd = c + 1;
        indices.push(a, b, dd, a, dd, c);
      }
    }
    vOffset += row * row;
  }
  return { positions, normals, uvs, indices };
}

export function createPlaneData(w = 1, h = 1, segX = 1, segY = 1) {
  const positions = [], normals = [], uvs = [], indices = [];
  for (let y = 0; y <= segY; y++) {
    const ty = y / segY;
    for (let x = 0; x <= segX; x++) {
      const tx = x / segX;
      positions.push((tx - 0.5) * w, 0, (ty - 0.5) * h);
      normals.push(0, 1, 0);
      uvs.push(tx, ty);
    }
  }
  const row = segX + 1;
  for (let y = 0; y < segY; y++) {
    for (let x = 0; x < segX; x++) {
      const a = y * row + x;
      indices.push(a, a + row, a + row + 1, a, a + row + 1, a + 1);
    }
  }
  return { positions, normals, uvs, indices };
}

export function createSphereData(radius = 0.5, segsW = 24, segsH = 16) {
  const positions = [], normals = [], uvs = [], indices = [];
  for (let y = 0; y <= segsH; y++) {
    const v = y / segsH;
    const phi = v * Math.PI;
    const sp = Math.sin(phi), cp = Math.cos(phi);
    for (let x = 0; x <= segsW; x++) {
      const u = x / segsW;
      const theta = u * Math.PI * 2;
      const nx = sp * Math.sin(theta);
      const ny = cp;
      const nz = sp * Math.cos(theta);
      positions.push(nx * radius, ny * radius, nz * radius);
      normals.push(nx, ny, nz);
      uvs.push(u, v);
    }
  }
  const row = segsW + 1;
  for (let y = 0; y < segsH; y++) {
    for (let x = 0; x < segsW; x++) {
      const a = y * row + x;
      const b = a + row;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  return { positions, normals, uvs, indices };
}

export function createCylinderData(rTop = 0.5, rBot = 0.5, height = 1, segs = 24, caps = true) {
  const positions = [], normals = [], uvs = [], indices = [];
  const hh = height * 0.5;
  const slope = (rBot - rTop) / Math.max(height, 0.0001);

  for (let y = 0; y <= 1; y++) {
    const r = y === 0 ? rBot : rTop;
    const py = y === 0 ? -hh : hh;
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const a = u * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      positions.push(ca * r, py, sa * r);
      const nl = Math.hypot(ca, slope, sa) || 1;
      normals.push(ca / nl, slope / nl, sa / nl);
      uvs.push(u, 1 - y);
    }
  }
  const row = segs + 1;
  for (let i = 0; i < segs; i++) {
    const a = i, b = i + 1, c = i + row, d = i + row + 1;
    indices.push(a, c, d, a, d, b);
  }

  if (caps) {
    const addCap = (py, r, ny) => {
      if (r < 1e-4) return;
      const centerIdx = positions.length / 3;
      positions.push(0, py, 0);
      normals.push(0, ny, 0);
      uvs.push(0.5, 0.5);
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        positions.push(ca * r, py, sa * r);
        normals.push(0, ny, 0);
        uvs.push(ca * 0.5 + 0.5, sa * 0.5 + 0.5);
      }
      for (let i = 0; i < segs; i++) {
        if (ny > 0) indices.push(centerIdx, centerIdx + 1 + i + 1, centerIdx + 1 + i);
        else indices.push(centerIdx, centerIdx + 1 + i, centerIdx + 1 + i + 1);
      }
    };
    addCap(hh, rTop, 1);
    addCap(-hh, rBot, -1);
  }
  return { positions, normals, uvs, indices };
}

export function createTorusData(majorR = 0.5, minorR = 0.12, segMajor = 36, segMinor = 16) {
  const positions = [], normals = [], uvs = [], indices = [];
  for (let j = 0; j <= segMajor; j++) {
    const u = j / segMajor;
    const phi = u * Math.PI * 2;
    const cp = Math.cos(phi), sp = Math.sin(phi);
    for (let i = 0; i <= segMinor; i++) {
      const v = i / segMinor;
      const theta = v * Math.PI * 2;
      const ct = Math.cos(theta), st = Math.sin(theta);
      const r = majorR + minorR * ct;
      positions.push(r * cp, minorR * st, r * sp);
      normals.push(ct * cp, st, ct * sp);
      uvs.push(u * 4, v);
    }
  }
  const row = segMinor + 1;
  for (let j = 0; j < segMajor; j++) {
    for (let i = 0; i < segMinor; i++) {
      const a = j * row + i;
      const b = a + row;
      indices.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }
  return { positions, normals, uvs, indices };
}

// Body of revolution: profile = [[radius, y], ...]
export function createLatheData(profile, segs = 24) {
  const positions = [], normals = [], uvs = [], indices = [];
  const pLen = profile.length;
  for (let j = 0; j < pLen; j++) {
    const [r, y] = profile[j];
    const prev = profile[Math.max(0, j - 1)];
    const next = profile[Math.min(pLen - 1, j + 1)];
    const dr = next[0] - prev[0];
    const dy = next[1] - prev[1];
    // Outward normal in 2D profile plane is (dy, -dr)
    const nl = Math.hypot(dy, dr) || 1;
    const nr = dy / nl;
    const ny = -dr / nl;
    const v = j / (pLen - 1);

    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const a = u * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      positions.push(ca * r, y, sa * r);
      normals.push(ca * nr, ny, sa * nr);
      uvs.push(u, v);
    }
  }
  const row = segs + 1;
  for (let j = 0; j < pLen - 1; j++) {
    for (let i = 0; i < segs; i++) {
      const a = j * row + i;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, c, d, a, d, b);
    }
  }
  return { positions, normals, uvs, indices };
}

// Curved 3D Tube along control points (cables, pneumatic pipes, eldritch tentacles!)
export function createTubeData(points, radii, radialSegs = 12) {
  const positions = [], normals = [], uvs = [], indices = [];
  const nPts = points.length;
  for (let j = 0; j < nPts; j++) {
    const p = points[j];
    const pPrev = points[Math.max(0, j - 1)];
    const pNext = points[Math.min(nPts - 1, j + 1)];
    let tx = pNext[0] - pPrev[0], ty = pNext[1] - pPrev[1], tz = pNext[2] - pPrev[2];
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl; ty /= tl; tz /= tl;

    // Reference up
    const up = Math.abs(ty) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let bx = ty * up[2] - tz * up[1];
    let by = tz * up[0] - tx * up[2];
    let bz = tx * up[1] - ty * up[0];
    const bl = Math.hypot(bx, by, bz) || 1;
    bx /= bl; by /= bl; bz /= bl;

    const nx0 = by * tz - bz * ty;
    const ny0 = bz * tx - bx * tz;
    const nz0 = bx * ty - by * tx;

    const rad = Array.isArray(radii) ? radii[j] : radii;
    const v = j / Math.max(1, nPts - 1);

    for (let i = 0; i <= radialSegs; i++) {
      const u = i / radialSegs;
      const a = u * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const nx = bx * ca + nx0 * sa;
      const ny = by * ca + ny0 * sa;
      const nz = bz * ca + nz0 * sa;
      positions.push(p[0] + nx * rad, p[1] + ny * rad, p[2] + nz * rad);
      normals.push(nx, ny, nz);
      uvs.push(u, v * 3);
    }
  }
  const row = radialSegs + 1;
  for (let j = 0; j < nPts - 1; j++) {
    for (let i = 0; i < radialSegs; i++) {
      const a = j * row + i;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, c, d, a, d, b);
    }
  }
  return { positions, normals, uvs, indices };
}

// Faceted Eldritch Monolith / Crystal
export function createCrystalData(radius = 0.45, height = 2.0, sides = 6) {
  const positions = [], normals = [], uvs = [], indices = [];
  const hh = height * 0.5;
  const midY = height * 0.14;

  const pushTri = (p0, p1, p2, uv0, uv1, uv2) => {
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const base = positions.length / 3;
    positions.push(...p0, ...p1, ...p2);
    normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    uvs.push(...uv0, ...uv1, ...uv2);
    indices.push(base, base + 1, base + 2);
  };

  const ring = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    const r = radius * (i % 2 === 0 ? 1.0 : 0.84);
    ring.push([Math.cos(a) * r, midY, Math.sin(a) * r]);
  }
  const top = [0, hh, 0];
  const bot = [0, -hh, 0];

  for (let i = 0; i < sides; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % sides];
    const u0 = i / sides, u1 = (i + 1) / sides;
    pushTri(a, top, b, [u0, 0.5], [0.5, 0], [u1, 0.5]);
    pushTri(a, b, bot, [u0, 0.5], [u1, 0.5], [0.5, 1]);
  }
  return { positions, normals, uvs, indices };
}

export class MeshLibrary {
  constructor(gl) {
    this.gl = gl;
    this.meshes = {
      box: uploadMesh(gl, createBoxData(1, 1, 1)),
      rbox: uploadMesh(gl, createRoundedBoxData(1, 1, 1, 0.08, 2)),
      plane: uploadMesh(gl, createPlaneData(1, 1, 1, 1)),
      sphere: uploadMesh(gl, createSphereData(0.5, 24, 16)),
      sphereLow: uploadMesh(gl, createSphereData(0.5, 14, 10)),
      cylinder: uploadMesh(gl, createCylinderData(0.5, 0.5, 1, 22, true)),
      cone: uploadMesh(gl, createCylinderData(0.01, 0.5, 1, 20, true)),
      torus: uploadMesh(gl, createTorusData(0.5, 0.08, 36, 14)),
      torusThin: uploadMesh(gl, createTorusData(0.5, 0.03, 40, 10)),
      crystal: uploadMesh(gl, createCrystalData(0.45, 2.0, 6)),
      // Desk Lamp Shade (lathe)
      lampShade: uploadMesh(gl, createLatheData([
        [0.08, 0.34], [0.14, 0.30], [0.22, 0.16], [0.40, 0.0], [0.38, -0.02], [0.20, 0.14], [0.06, 0.28],
      ], 24)),
      // Heavy Rubber/Brass Stamp Handle (lathe)
      stampHandle: uploadMesh(gl, createLatheData([
        [0.01, 0.55], [0.16, 0.52], [0.20, 0.44], [0.14, 0.32], [0.09, 0.18], [0.14, 0.06], [0.24, 0.0],
      ], 22)),
      // Curved Lamp Arm (tube)
      lampNeck: uploadMesh(gl, createTubeData([
        [0, 0, 0], [0, 0.35, -0.05], [0.08, 0.68, -0.08], [0.28, 0.88, 0.05], [0.46, 0.84, 0.16],
      ], [0.032, 0.028, 0.024, 0.022, 0.026], 10)),
      // Eldritch Tentacle Segment (tapered sinuous tube!)
      tentacle: uploadMesh(gl, createTubeData([
        [0, 0, 0], [0.08, 0.45, 0.06], [-0.10, 0.95, 0.16], [0.12, 1.45, 0.04], [-0.06, 1.95, -0.08], [0.02, 2.4, 0.0],
      ], [0.18, 0.15, 0.12, 0.085, 0.05, 0.015], 12)),
      // Thermos / Jar Vessel
      vessel: uploadMesh(gl, createLatheData([
        [0.01, 0.0], [0.18, 0.0], [0.20, 0.04], [0.20, 0.42], [0.17, 0.48], [0.18, 0.55], [0.14, 0.58], [0.01, 0.58],
      ], 20)),
      // Brass Rib Arch for Cathedral / Eldritch Hall
      ribArch: uploadMesh(gl, createTubeData([
        [-3.2, 0, 0], [-3.0, 2.2, 0], [-2.1, 4.3, 0], [0, 5.4, 0], [2.1, 4.3, 0], [3.0, 2.2, 0], [3.2, 0, 0],
      ], [0.34, 0.30, 0.24, 0.20, 0.24, 0.30, 0.34], 10)),
    };
  }

  get(name) {
    return this.meshes[name] || this.meshes.box;
  }
}
