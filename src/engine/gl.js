// WebGL2 Context, Shader Program Compiler, FBO & Fullscreen Quad Manager

export class GLContext {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: true,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    if (!gl) {
      throw new Error('WebGL2 недоступен в этом браузере.');
    }
    this.gl = gl;

    // Extensions for HDR rendering & smooth filtering
    this.extFloat = gl.getExtension('EXT_color_buffer_float');
    this.extFloatLinear = gl.getExtension('OES_texture_float_linear');
    this.extHalfFloatLinear = gl.getExtension('OES_texture_half_float_linear');
    this.extAniso = gl.getExtension('EXT_texture_filter_anisotropic') ||
                    gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
    this.maxAniso = this.extAniso ? gl.getParameter(this.extAniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) : 1;

    this.useHDR = Boolean(this.extFloat);
    this.hdrInternalFormat = this.useHDR ? gl.RGBA16F : gl.RGBA8;
    this.hdrType = this.useHDR ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    this.hdrFilter = (!this.useHDR || this.extHalfFloatLinear || this.extFloatLinear) ? gl.LINEAR : gl.NEAREST;

    this.width = 1;
    this.height = 1;
    this.dpr = 1;

    // Fullscreen triangle VAO (no vertex buffers needed, uses gl_VertexID)
    this.quadVAO = gl.createVertexArray();

    // Framebuffers created on resize
    this.sceneFBO = null;
    this.bloomFBOs = [];
    this.shadowFBO = null;
    this.shadowSize = 1536;

    this._initShadowFBO();
    this.resize();
  }

  compileShader(type, source, label = '') {
    const gl = this.gl;
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const info = gl.getShaderInfoLog(shader);
      console.error(`Shader compile error [${label}]:`, info);
      gl.deleteShader(shader);
      throw new Error(`Shader compile error [${label}]: ${info}`);
    }
    return shader;
  }

  createProgram(vsSource, fsSource, label = '') {
    const gl = this.gl;
    const vs = this.compileShader(gl.VERTEX_SHADER, vsSource, label + ':VS');
    const fs = this.compileShader(gl.FRAGMENT_SHADER, fsSource, label + ':FS');
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const info = gl.getProgramInfoLog(prog);
      console.error(`Program link error [${label}]:`, info);
      gl.deleteProgram(prog);
      throw new Error(`Program link error [${label}]: ${info}`);
    }
    // Introspect active uniforms into a fast lookup map
    const uniforms = {};
    const numUniforms = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < numUniforms; i++) {
      const info = gl.getActiveUniform(prog, i);
      if (!info) continue;
      const baseName = info.name.replace(/\[0\]$/, '');
      uniforms[baseName] = gl.getUniformLocation(prog, info.name);
      if (info.size > 1) {
        for (let j = 0; j < info.size; j++) {
          const elemName = `${baseName}[${j}]`;
          uniforms[elemName] = gl.getUniformLocation(prog, elemName);
        }
      }
    }
    return { program: prog, uniforms };
  }

  _initShadowFBO() {
    const gl = this.gl;
    const size = this.shadowSize;
    const fbo = gl.createFramebuffer();
    const depthTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, depthTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, size, size, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthTex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);

    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      console.warn('Shadow FBO incomplete:', status);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.shadowFBO = { fbo, depthTex, size };
  }

  _createColorFBO(width, height, withDepth = false) {
    const gl = this.gl;
    const fbo = gl.createFramebuffer();
    const colorTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, colorTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, this.hdrInternalFormat, width, height, 0, gl.RGBA, this.hdrType, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, this.hdrFilter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, this.hdrFilter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colorTex, 0);

    let depthRB = null;
    if (withDepth) {
      depthRB = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, depthRB);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthRB);
    }

    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE && this.useHDR) {
      // Fallback to RGBA8 if RGBA16F is not renderable on this driver
      this.useHDR = false;
      this.hdrInternalFormat = gl.RGBA8;
      this.hdrType = gl.UNSIGNED_BYTE;
      this.hdrFilter = gl.LINEAR;
      gl.bindTexture(gl.TEXTURE_2D, colorTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, colorTex, depthRB, width, height };
  }

  _destroyFBO(obj) {
    if (!obj) return;
    const gl = this.gl;
    if (obj.fbo) gl.deleteFramebuffer(obj.fbo);
    if (obj.colorTex) gl.deleteTexture(obj.colorTex);
    if (obj.depthRB) gl.deleteRenderbuffer(obj.depthRB);
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const w = Math.max(2, Math.floor((rect.width || window.innerWidth) * dpr));
    const h = Math.max(2, Math.floor((rect.height || window.innerHeight) * dpr));
    if (w === this.width && h === this.height && this.sceneFBO) return false;

    this.width = w;
    this.height = h;
    this.dpr = dpr;
    this.canvas.width = w;
    this.canvas.height = h;

    this._destroyFBO(this.sceneFBO);
    for (const bf of this.bloomFBOs) this._destroyFBO(bf);

    this.sceneFBO = this._createColorFBO(w, h, true);
    const bw = Math.max(2, Math.floor(w / 2));
    const bh = Math.max(2, Math.floor(h / 2));
    const bw2 = Math.max(2, Math.floor(w / 4));
    const bh2 = Math.max(2, Math.floor(h / 4));
    this.bloomFBOs = [
      this._createColorFBO(bw, bh, false),
      this._createColorFBO(bw, bh, false),
      this._createColorFBO(bw2, bh2, false),
      this._createColorFBO(bw2, bh2, false),
    ];
    return true;
  }

  drawFullscreenQuad() {
    const gl = this.gl;
    gl.bindVertexArray(this.quadVAO);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }
}
