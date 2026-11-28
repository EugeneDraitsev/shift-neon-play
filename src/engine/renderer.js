// WebGL2 AAA Forward PBR Renderer with Soft Shadow Mapping, Void Sky, Particles & Multi-Scale HDR Bloom
import { mat4, vec3 } from './math.js';
import {
  FULLSCREEN_VS, SHADOW_VS, SHADOW_FS,
  PBR_VS, PBR_FS, SKY_VS, SKY_FS,
  PARTICLE_VS, PARTICLE_FS,
  BLOOM_EXTRACT_FS, BLUR_FS, COMPOSITE_FS,
} from './shaders.js';

export class Renderer {
  constructor(glCtx) {
    this.glCtx = glCtx;
    this.gl = glCtx.gl;

    this.shadowProg = glCtx.createProgram(SHADOW_VS, SHADOW_FS, 'Shadow');
    this.pbrProg = glCtx.createProgram(PBR_VS, PBR_FS, 'PBR');
    this.skyProg = glCtx.createProgram(SKY_VS, SKY_FS, 'Sky');
    this.particleProg = glCtx.createProgram(PARTICLE_VS, PARTICLE_FS, 'Particles');
    this.bloomExtractProg = glCtx.createProgram(FULLSCREEN_VS, BLOOM_EXTRACT_FS, 'BloomExtract');
    this.blurProg = glCtx.createProgram(FULLSCREEN_VS, BLUR_FS, 'Blur');
    this.compositeProg = glCtx.createProgram(FULLSCREEN_VS, COMPOSITE_FS, 'Composite');

    // 1x1 fallback texture so every sampler2D unit always has a valid bound texture
    this.dummyTex = this.gl.createTexture();
    this.gl.bindTexture(this.gl.TEXTURE_2D, this.dummyTex);
    this.gl.texImage2D(this.gl.TEXTURE_2D, 0, this.gl.RGBA, 1, 1, 0, this.gl.RGBA, this.gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MIN_FILTER, this.gl.NEAREST);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MAG_FILTER, this.gl.NEAREST);

    this.viewMat = mat4.create();
    this.projMat = mat4.create();
    this.viewProjMat = mat4.create();
    this.invViewProjMat = mat4.create();
    this.lightVP = mat4.create();
    this.normalMat = new Float32Array(9);

    this.camPos = vec3.create(0, 1.5, 2.2);
    this.camRight = vec3.create(1, 0, 0);
    this.camUp = vec3.create(0, 1, 0);

    // Lighting & atmosphere state (updated per frame by active scene)
    this.lights = {
      dirDir: new Float32Array([-0.35, -0.82, -0.45]),
      dirColor: new Float32Array([1.35, 1.22, 1.02]),
      shadowTarget: new Float32Array([0, 0.5, 0]),
      shadowOrtho: 7.5,

      spotPos: new Float32Array([-0.65, 1.38, 0.15]),
      spotDir: new Float32Array([0.35, -0.88, -0.15]),
      spotColor: new Float32Array([3.8, 2.85, 1.55]),
      spotCosOuter: Math.cos(0.75),
      spotCosInner: Math.cos(0.35),

      points: [
        { pos: [1.15, 0.82, -0.35], color: [1.8, 1.4, 0.7], radius: 3.6 },
        { pos: [0.0, 2.5, -5.5], color: [0.9, 1.4, 1.2], radius: 14.0 },
        { pos: [-3.5, 2.2, -3.5], color: [0.6, 1.0, 0.9], radius: 10.0 },
        { pos: [3.5, 2.2, -3.5], color: [1.2, 0.5, 0.3], radius: 10.0 },
      ],

      ambientSky: new Float32Array([0.16, 0.19, 0.21]),
      ambientGround: new Float32Array([0.07, 0.06, 0.06]),
      fogColor: new Float32Array([0.055, 0.065, 0.072]),
      fogDensity: 0.042,
    };

    // Post-FX dynamic juice parameters
    this.post = {
      insight: 0,
      bossMode: 0,
      chromatic: 0,
      hitFlash: 0,
      damageFlash: 0,
      timeSlow: 0,
      comboGlow: 0,
      bloomThreshold: 0.88,
      bloomStrength: 0.78,
    };

    this._opaqueQueue = [];
    this._transQueue = [];
  }

  setCamera(eye, target, up = [0, 1, 0], fovRad = 0.92, near = 0.08, far = 110) {
    vec3.copy(this.camPos, eye);
    mat4.lookAt(this.viewMat, eye, target, up);
    const aspect = this.glCtx.width / Math.max(1, this.glCtx.height);
    mat4.perspective(this.projMat, fovRad, aspect, near, far);
    mat4.multiply(this.viewProjMat, this.projMat, this.viewMat);
    mat4.invert(this.invViewProjMat, this.viewProjMat);

    // Extract camera right & up from view matrix rows
    this.camRight[0] = this.viewMat[0]; this.camRight[1] = this.viewMat[4]; this.camRight[2] = this.viewMat[8];
    this.camUp[0] = this.viewMat[1]; this.camUp[1] = this.viewMat[5]; this.camUp[2] = this.viewMat[9];
  }

  beginFrame() {
    this.glCtx.resize();
    this._opaqueQueue.length = 0;
    this._transQueue.length = 0;
  }

  // Enqueue a draw call
  draw(item) {
    // item: { mesh, modelMat, mat: { baseColor, emissive, roughness, metallic, opacity, unlit, maps, uvScale, uvOffset, normalStrength, rimColor, rimPower, castShadow, receiveShadow, warp, eldritchPulse, doubleSided } }
    if ((item.mat?.opacity ?? 1.0) < 0.99 || item.mat?.additive) {
      this._transQueue.push(item);
    } else {
      this._opaqueQueue.push(item);
    }
  }

  endFrame(time, particleSystem) {
    const gl = this.gl;
    const { width, height, sceneFBO, bloomFBOs, shadowFBO } = this.glCtx;

    // 1. Update Shadow Light ViewProj
    const dir = vec3.normalize(vec3.create(), this.lights.dirDir);
    const tgt = this.lights.shadowTarget;
    const lEye = [tgt[0] - dir[0] * 14, tgt[1] - dir[1] * 14, tgt[2] - dir[2] * 14];
    const lView = mat4.lookAt(mat4.create(), lEye, tgt, [0, 1, 0]);
    const s = this.lights.shadowOrtho;
    const lProj = mat4.ortho(mat4.create(), -s, s, -s, s, 0.5, 36.0);
    mat4.multiply(this.lightVP, lProj, lView);

    // 2. Shadow Depth Pass
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFBO.fbo);
    gl.viewport(0, 0, shadowFBO.size, shadowFBO.size);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.FRONT); // Front-face culling reduces shadow acne

    const sp = this.shadowProg;
    gl.useProgram(sp.program);
    gl.uniformMatrix4fv(sp.uniforms.uLightVP, false, this.lightVP);
    gl.uniform1f(sp.uniforms.uTime, time);

    for (let i = 0; i < this._opaqueQueue.length; i++) {
      const it = this._opaqueQueue[i];
      if (it.mat && it.mat.castShadow === false) continue;
      gl.uniformMatrix4fv(sp.uniforms.uModel, false, it.modelMat);
      gl.uniform1f(sp.uniforms.uWarpStrength, it.mat?.warp || 0);
      gl.bindVertexArray(it.mesh.vao);
      gl.drawElements(gl.TRIANGLES, it.mesh.indexCount, it.mesh.indexType, 0);
    }
    gl.cullFace(gl.BACK);

    // 3. Main HDR Scene Pass
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFBO.fbo);
    gl.viewport(0, 0, width, height);
    gl.clearColor(this.lights.fogColor[0], this.lights.fogColor[1], this.lights.fogColor[2], 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 3a. Procedural Sky / Void Dome
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.depthMask(false);
    const skp = this.skyProg;
    gl.useProgram(skp.program);
    gl.uniformMatrix4fv(skp.uniforms.uInvViewProj, false, this.invViewProjMat);
    gl.uniform3fv(skp.uniforms.uCamPos, this.camPos);
    gl.uniform1f(skp.uniforms.uTime, time);
    gl.uniform1f(skp.uniforms.uInsight, this.post.insight);
    gl.uniform1f(skp.uniforms.uBossMode, this.post.bossMode);
    this.glCtx.drawFullscreenQuad();

    // 3b. Opaque PBR Geometry
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    const p = this.pbrProg;
    const u = p.uniforms;
    gl.useProgram(p.program);
    gl.uniformMatrix4fv(u.uViewProj, false, this.viewProjMat);
    gl.uniformMatrix4fv(u.uLightVP, false, this.lightVP);
    gl.uniform3fv(u.uCamPos, this.camPos);
    gl.uniform1f(u.uTime, time);
    gl.uniform1f(u.uInsight, this.post.insight);

    // Global Lights
    gl.uniform3fv(u.uDirLightDir, dir);
    gl.uniform3fv(u.uDirLightColor, this.lights.dirColor);
    gl.uniform3fv(u.uSpotPos, this.lights.spotPos);
    gl.uniform3fv(u.uSpotDir, this.lights.spotDir);
    gl.uniform3fv(u.uSpotColor, this.lights.spotColor);
    gl.uniform2f(u.uSpotAngles, this.lights.spotCosOuter, this.lights.spotCosInner);

    const pPos = new Float32Array(12);
    const pCol = new Float32Array(12);
    const pRad = new Float32Array(4);
    for (let i = 0; i < 4; i++) {
      const pt = this.lights.points[i];
      pPos[i * 3] = pt.pos[0]; pPos[i * 3 + 1] = pt.pos[1]; pPos[i * 3 + 2] = pt.pos[2];
      pCol[i * 3] = pt.color[0]; pCol[i * 3 + 1] = pt.color[1]; pCol[i * 3 + 2] = pt.color[2];
      pRad[i] = pt.radius;
    }
    gl.uniform3fv(u.uPointPos, pPos);
    gl.uniform3fv(u.uPointColor, pCol);
    gl.uniform1fv(u.uPointRadius, pRad);

    gl.uniform3fv(u.uAmbientSky, this.lights.ambientSky);
    gl.uniform3fv(u.uAmbientGround, this.lights.ambientGround);
    gl.uniform3fv(u.uFogColor, this.lights.fogColor);
    gl.uniform1f(u.uFogDensity, this.lights.fogDensity);

    // Bind Shadow Map to unit 4
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, shadowFBO.depthTex);
    gl.uniform1i(u.uShadowMap, 4);
    gl.uniform1i(u.uAlbedoMap, 0);
    gl.uniform1i(u.uNormalMap, 1);
    gl.uniform1i(u.uRoughMap, 2);
    gl.uniform1i(u.uEmissiveMap, 3);

    const drawItem = (it) => {
      const m = it.mat || {};
      if (m.doubleSided) gl.disable(gl.CULL_FACE);
      else gl.enable(gl.CULL_FACE);

      gl.uniformMatrix4fv(u.uModel, false, it.modelMat);
      mat4.normalFromMat4(this.normalMat, it.modelMat);
      gl.uniformMatrix3fv(u.uNormalMat, false, this.normalMat);

      const bc = m.baseColor || [1, 1, 1];
      const em = m.emissive || [0, 0, 0];
      const rc = m.rimColor || [0, 0, 0];
      gl.uniform3f(u.uBaseColor, bc[0], bc[1], bc[2]);
      gl.uniform3f(u.uEmissiveColor, em[0], em[1], em[2]);
      gl.uniform1f(u.uRoughness, m.roughness ?? 0.55);
      gl.uniform1f(u.uMetallic, m.metallic ?? 0.15);
      gl.uniform1f(u.uOpacity, m.opacity ?? 1.0);
      gl.uniform1f(u.uUnlit, m.unlit ? 1.0 : 0.0);
      gl.uniform1f(u.uNormalStrength, m.normalStrength ?? 1.0);
      gl.uniform3f(u.uRimColor, rc[0], rc[1], rc[2]);
      gl.uniform1f(u.uRimPower, m.rimPower ?? 3.0);
      gl.uniform1f(u.uReceiveShadow, m.receiveShadow === false ? 0.0 : 1.0);
      gl.uniform1f(u.uWarpStrength, m.warp || 0.0);
      gl.uniform1f(u.uEldritchPulse, m.eldritchPulse || 0.0);

      const uvs = m.uvScale || [1, 1];
      const uvo = m.uvOffset || [0, 0];
      gl.uniform2f(u.uUvScale, uvs[0], uvs[1]);
      gl.uniform2f(u.uUvOffset, uvo[0], uvo[1]);

      const maps = m.maps || null;
      const albedoTex = m.albedoTex || maps?.albedo || null;
      const normalTex = m.normalTex || maps?.normal || null;
      const roughTex = m.roughTex || maps?.rough || null;
      const emissiveTex = m.emissiveTex || maps?.emissive || null;

      gl.uniform1f(u.uHasAlbedoMap, albedoTex ? 1.0 : 0.0);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, albedoTex || this.dummyTex);

      gl.uniform1f(u.uHasNormalMap, normalTex ? 1.0 : 0.0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, normalTex || this.dummyTex);

      gl.uniform1f(u.uHasRoughMap, roughTex ? 1.0 : 0.0);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, roughTex || this.dummyTex);

      gl.uniform1f(u.uHasEmissiveMap, emissiveTex ? 1.0 : 0.0);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, emissiveTex || this.dummyTex);

      gl.bindVertexArray(it.mesh.vao);
      gl.drawElements(gl.TRIANGLES, it.mesh.indexCount, it.mesh.indexType, 0);
    };

    for (let i = 0; i < this._opaqueQueue.length; i++) {
      drawItem(this._opaqueQueue[i]);
    }

    // 3c. Transparent & Additive Volumetric/Glass Pass
    if (this._transQueue.length > 0) {
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      for (let i = 0; i < this._transQueue.length; i++) {
        const it = this._transQueue[i];
        if (it.mat?.additive) gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        drawItem(it);
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    // 3d. 3D Particles Pass
    if (particleSystem) {
      particleSystem.render(this.particleProg, this.viewProjMat, this.camRight, this.camUp);
    }

    // 4. Multi-Scale HDR Bloom Pass
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);

    // Extract bright highlights -> bloomFBOs[0]
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloomFBOs[0].fbo);
    gl.viewport(0, 0, bloomFBOs[0].width, bloomFBOs[0].height);
    gl.useProgram(this.bloomExtractProg.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sceneFBO.colorTex);
    gl.uniform1i(this.bloomExtractProg.uniforms.uScene, 0);
    gl.uniform1f(this.bloomExtractProg.uniforms.uThreshold, this.post.bloomThreshold);
    this.glCtx.drawFullscreenQuad();

    // Separable blur helper
    const blur = (src, dst, dx, dy) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
      gl.viewport(0, 0, dst.width, dst.height);
      gl.useProgram(this.blurProg.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, src.colorTex);
      gl.uniform1i(this.blurProg.uniforms.uTex, 0);
      gl.uniform2f(this.blurProg.uniforms.uDirection, dx, dy);
      this.glCtx.drawFullscreenQuad();
    };

    // Half-res blur pass
    blur(bloomFBOs[0], bloomFBOs[1], 1.4, 0);
    blur(bloomFBOs[1], bloomFBOs[0], 0, 1.4);
    // Quarter-res wide bloom pass
    blur(bloomFBOs[0], bloomFBOs[2], 1.8, 0);
    blur(bloomFBOs[2], bloomFBOs[3], 0, 1.8);
    blur(bloomFBOs[3], bloomFBOs[2], 2.2, 0);
    blur(bloomFBOs[2], bloomFBOs[3], 0, 2.2);

    // 5. Final Composite to Screen (ACES Tone Mapping + Bloom + Chromatic + Vignette + Grain)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    const cp = this.compositeProg;
    const cu = cp.uniforms;
    gl.useProgram(cp.program);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sceneFBO.colorTex);
    gl.uniform1i(cu.uScene, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bloomFBOs[0].colorTex);
    gl.uniform1i(cu.uBloom1, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, bloomFBOs[3].colorTex);
    gl.uniform1i(cu.uBloom2, 2);

    gl.uniform1f(cu.uTime, time);
    gl.uniform1f(cu.uInsight, this.post.insight);
    gl.uniform1f(cu.uChromatic, this.post.chromatic);
    gl.uniform1f(cu.uHitFlash, this.post.hitFlash);
    gl.uniform1f(cu.uDamageFlash, this.post.damageFlash);
    gl.uniform1f(cu.uTimeSlow, this.post.timeSlow);
    gl.uniform1f(cu.uComboGlow, this.post.comboGlow);
    gl.uniform1f(cu.uBloomStrength, this.post.bloomStrength);

    this.glCtx.drawFullscreenQuad();
  }
}
