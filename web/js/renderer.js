// DRIFT v0.1 — Pure WebGL2 3D Archipelago Renderer + 2D HUD Overlay

import { mat4Perspective, mat4LookAt, mat4Mul, mat4Invert, vec4Transform } from './math.js';
import {
  DRIFT_SKY_VS, DRIFT_SKY_FS,
  DRIFT_TERRAIN_VS, DRIFT_TERRAIN_FS,
  DRIFT_WATER_VS, DRIFT_WATER_FS,
  DRIFT_INST_VS, DRIFT_INST_FS,
} from './shaders.js';
import {
  DRIFT_GRID, TILE_STRIDE, STRUCT_STRIDE, FLOTSAM_STRIDE, AGENT_STRIDE, WILDLIFE_STRIDE,
  ISLAND_STRIDE, ISL_ARCH, ISL_CX, ISL_CY, ISL_POP, ISL_NAME_SEED, ISL_ALIVE,
  T_NIGHT_FACTOR, T_WEATHER_KIND, T_DISASTER_ACTIVE, T_DISASTER_ISLAND,
  F_ACTIVE, F_ID, F_FX, F_FY, F_WY, F_PARTNER_ALIVE, F_PARTNER_FX, F_PARTNER_FY, F_PARTNER_WY,
} from './protocol.js';
import { islandDisplayName } from './naming.js';

function driftCompileShader(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    throw new Error('Shader compile error: ' + gl.getShaderInfoLog(sh));
  }
  return sh;
}

function driftLinkProgram(gl, vsSrc, fsSrc) {
  const p = gl.createProgram();
  gl.attachShader(p, driftCompileShader(gl, gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(p, driftCompileShader(gl, gl.FRAGMENT_SHADER, fsSrc));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error('Program link error: ' + gl.getProgramInfoLog(p));
  }
  return p;
}

function driftBoxMesh() {
  // Unit box centered on X/Z, resting on Y=0..1
  const p = [
    // Front
    -0.5,0,0.5, 0.5,0,0.5, 0.5,1,0.5, -0.5,0,0.5, 0.5,1,0.5, -0.5,1,0.5,
    // Back
    0.5,0,-0.5, -0.5,0,-0.5, -0.5,1,-0.5, 0.5,0,-0.5, -0.5,1,-0.5, 0.5,1,-0.5,
    // Left
    -0.5,0,-0.5, -0.5,0,0.5, -0.5,1,0.5, -0.5,0,-0.5, -0.5,1,0.5, -0.5,1,-0.5,
    // Right
    0.5,0,0.5, 0.5,0,-0.5, 0.5,1,-0.5, 0.5,0,0.5, 0.5,1,-0.5, 0.5,1,0.5,
    // Top
    -0.5,1,0.5, 0.5,1,0.5, 0.5,1,-0.5, -0.5,1,0.5, 0.5,1,-0.5, -0.5,1,-0.5,
  ];
  const n = [
    0,0,1,0,0,1,0,0,1,0,0,1,0,0,1,0,0,1,
    0,0,-1,0,0,-1,0,0,-1,0,0,-1,0,0,-1,0,0,-1,
    -1,0,0,-1,0,0,-1,0,0,-1,0,0,-1,0,0,-1,0,0,
    1,0,0,1,0,0,1,0,0,1,0,0,1,0,0,1,0,0,
    0,1,0,0,1,0,0,1,0,0,1,0,0,1,0,0,1,0,
  ];
  return { pos: new Float32Array(p), norm: new Float32Array(n), count: 30 };
}

function driftConeMesh(segs = 7) {
  const p = [];
  const n = [];
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const x0 = Math.cos(a0) * 0.5, z0 = Math.sin(a0) * 0.5;
    const x1 = Math.cos(a1) * 0.5, z1 = Math.sin(a1) * 0.5;
    const am = (a0 + a1) * 0.5;
    const nx = Math.cos(am) * 0.89, nz = Math.sin(am) * 0.89, ny = 0.44;
    p.push(x0, 0, z0, x1, 0, z1, 0, 1, 0);
    n.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  }
  return { pos: new Float32Array(p), norm: new Float32Array(n), count: segs * 3 };
}

export class DriftRenderer {
  constructor(glCanvas, hudCanvas) {
    this.glCanvas = glCanvas;
    this.hudCanvas = hudCanvas;
    this.hudCtx = hudCanvas.getContext('2d');
    const gl = glCanvas.getContext('webgl2', { antialias: true, alpha: false });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;

    // Camera orbit state
    this.target = [DRIFT_GRID * 0.5, 0.5, DRIFT_GRID * 0.5];
    this.yaw = 0.62;
    this.pitch = 0.68;
    this.distance = 112.0;
    this.vpMatrix = new Float32Array(16);
    this.invVpMatrix = null;
    this.camPos = [0, 60, 0];
    this.followFocus = false;

    // Transient UI overlays
    this.ripples = [];
    this.bubbles = [];
    this.lastIslandPills = [];

    this._initPrograms();
    this._initMeshes();
    this._initBuffers();
    this.resize();
  }

  _initPrograms() {
    const gl = this.gl;
    this.skyProg = driftLinkProgram(gl, DRIFT_SKY_VS, DRIFT_SKY_FS);
    this.terrainProg = driftLinkProgram(gl, DRIFT_TERRAIN_VS, DRIFT_TERRAIN_FS);
    this.waterProg = driftLinkProgram(gl, DRIFT_WATER_VS, DRIFT_WATER_FS);
    this.instProg = driftLinkProgram(gl, DRIFT_INST_VS, DRIFT_INST_FS);
  }

  _initMeshes() {
    const gl = this.gl;
    this.skyVao = gl.createVertexArray();

    // Water wide plane (covers ocean well beyond archipelago)
    const wPts = new Float32Array([
      -90, -90, DRIFT_GRID + 90, -90, DRIFT_GRID + 90, DRIFT_GRID + 90,
      -90, -90, DRIFT_GRID + 90, DRIFT_GRID + 90, -90, DRIFT_GRID + 90,
    ]);
    this.waterVao = gl.createVertexArray();
    gl.bindVertexArray(this.waterVao);
    this.waterBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.waterBuf);
    gl.bufferData(gl.ARRAY_BUFFER, wPts, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // Terrain dynamic grid
    const n = DRIFT_GRID;
    const indices = new Uint32Array((n - 1) * (n - 1) * 6);
    let ptr = 0;
    for (let y = 0; y < n - 1; y++) {
      for (let x = 0; x < n - 1; x++) {
        const i0 = y * n + x;
        indices[ptr++] = i0;
        indices[ptr++] = i0 + n;
        indices[ptr++] = i0 + 1;
        indices[ptr++] = i0 + 1;
        indices[ptr++] = i0 + n;
        indices[ptr++] = i0 + n + 1;
      }
    }
    this.terrainIdxCount = indices.length;
    this.terrainVao = gl.createVertexArray();
    gl.bindVertexArray(this.terrainVao);
    this.terrainVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.terrainVbo);
    gl.bufferData(gl.ARRAY_BUFFER, n * n * 10 * 4, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 40, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 40, 24);
    this.terrainEbo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.terrainEbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

    // Height texture for animated water reefs & shoreline foam
    this.heightTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.heightTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.heightData = new Uint8Array(n * n);

    // Instanced Box & Cone VAOs
    this.box = this._makeInstVao(driftBoxMesh(), 4096);
    this.cone = this._makeInstVao(driftConeMesh(7), 3072);
    gl.bindVertexArray(null);
  }

  _makeInstVao(mesh, maxInst) {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const pBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, pBuf);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    const nBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, nBuf);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.norm, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

    const instBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
    gl.bufferData(gl.ARRAY_BUFFER, maxInst * 10 * 4, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 40, 0);
    gl.vertexAttribDivisor(2, 1);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 3, gl.FLOAT, false, 40, 12);
    gl.vertexAttribDivisor(3, 1);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 40, 24);
    gl.vertexAttribDivisor(4, 1);

    return { vao, instBuf, vertCount: mesh.count, data: new Float32Array(maxInst * 10), maxInst };
  }

  _initBuffers() {
    this.terrainVerts = new Float32Array(DRIFT_GRID * DRIFT_GRID * 10);
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.glCanvas.clientWidth || window.innerWidth;
    const h = this.glCanvas.clientHeight || window.innerHeight;
    this.glCanvas.width = Math.max(1, Math.floor(w * dpr));
    this.glCanvas.height = Math.max(1, Math.floor(h * dpr));
    this.hudCanvas.width = Math.max(1, Math.floor(w * dpr));
    this.hudCanvas.height = Math.max(1, Math.floor(h * dpr));
    this.hudCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.viewW = w;
    this.viewH = h;
    this.gl.viewport(0, 0, this.glCanvas.width, this.glCanvas.height);
  }

  focusOverview() {
    this.followFocus = false;
    this.target = [DRIFT_GRID * 0.5, 0.5, DRIFT_GRID * 0.5];
    this.distance = 112.0;
    this.pitch = 0.68;
  }

  focusIsland(cx, cy) {
    this.followFocus = false;
    this.target = [cx, 1.0, cy];
    this.distance = 48.0;
    this.pitch = 0.64;
  }

  addRipple(gx, gz, color) {
    this.ripples.push({ gx, gz, color, age: 0, maxAge: 2.0 });
  }

  addBubble(bubble) {
    this.bubbles.push({ ...bubble, age: 0 });
    if (this.bubbles.length > 4) this.bubbles.shift();
  }

  pickWorldPoint(clientX, clientY) {
    if (!this.invVpMatrix) return null;
    const rect = this.glCanvas.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = 1 - ((clientY - rect.top) / rect.height) * 2;
    const near = vec4Transform(this.invVpMatrix, ndcX, ndcY, -1, 1);
    const far = vec4Transform(this.invVpMatrix, ndcX, ndcY, 1, 1);
    if (!near[3] || !far[3]) return null;
    const p0 = [near[0] / near[3], near[1] / near[3], near[2] / near[3]];
    const p1 = [far[0] / far[3], far[1] / far[3], far[2] / far[3]];
    const dy = p1[1] - p0[1];
    if (Math.abs(dy) < 1e-4) return null;
    const t = (0.3 - p0[1]) / dy;
    if (t < 0) return null;
    const x = p0[0] + (p1[0] - p0[0]) * t;
    const z = p0[2] + (p1[2] - p0[2]) * t;
    return [x, z];
  }

  projectToScreen(wx, wy, wz) {
    const c = vec4Transform(this.vpMatrix, wx, wy, wz, 1);
    if (c[3] <= 0.01) return null;
    const ndcX = c[0] / c[3];
    const ndcY = c[1] / c[3];
    if (ndcX < -1.15 || ndcX > 1.15 || ndcY < -1.15 || ndcY > 1.15) return null;
    return [
      (ndcX * 0.5 + 0.5) * this.viewW,
      (0.5 - ndcY * 0.5) * this.viewH,
    ];
  }

  updateTerrain(tiles, islands) {
    const gl = this.gl;
    const n = DRIFT_GRID;
    const v = this.terrainVerts;

    const elevAt = (x, y) => {
      const cx = Math.max(0, Math.min(n - 1, x));
      const cy = Math.max(0, Math.min(n - 1, y));
      const e = tiles[(cy * n + cx) * TILE_STRIDE];
      return e <= 0.12 ? (e - 0.12) * 10.0 : (e - 0.12) * 8.2;
    };

    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const ci = y * n + x;
        const tb = ci * TILE_STRIDE;
        const elev = tiles[tb];
        const iid = tiles[tb + 1];
        const fw = tiles[tb + 2];
        const scar = tiles[tb + 7];
        const arch = iid >= 0 && iid < 5 ? islands[iid * ISLAND_STRIDE + ISL_ARCH] : 0;
        const wy = elev <= 0.12 ? (elev - 0.12) * 10.0 : (elev - 0.12) * 8.2;

        const hx = elevAt(x + 1, y) - elevAt(x - 1, y);
        const hz = elevAt(x, y + 1) - elevAt(x, y - 1);
        const nl = Math.hypot(-hx, 2.0, -hz) || 1;

        const vb = ci * 10;
        v[vb] = x;
        v[vb + 1] = wy;
        v[vb + 2] = y;
        v[vb + 3] = -hx / nl;
        v[vb + 4] = 2.0 / nl;
        v[vb + 5] = -hz / nl;
        v[vb + 6] = elev;
        v[vb + 7] = fw;
        v[vb + 8] = arch;
        v[vb + 9] = scar;

        this.heightData[ci] = Math.max(0, Math.min(255, Math.floor(elev * 255)));
      }
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, this.terrainVbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, v);

    gl.bindTexture(gl.TEXTURE_2D, this.heightTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, n, n, 0, gl.RED, gl.UNSIGNED_BYTE, this.heightData);
  }

  _pushInst(pool, idx, x, y, z, sx, sy, sz, r, g, b, yaw = 0) {
    if (idx >= pool.maxInst) return idx;
    const o = idx * 10;
    const d = pool.data;
    d[o] = x; d[o + 1] = y; d[o + 2] = z;
    d[o + 3] = sx; d[o + 4] = sy; d[o + 5] = sz;
    d[o + 6] = r; d[o + 7] = g; d[o + 8] = b; d[o + 9] = yaw;
    return idx + 1;
  }

  render(snapshot, timeSec, dtSec) {
    const gl = this.gl;
    const { telemetry, islands, islandCount, tiles, structs, structCount, flotsam, flotsamCount, agents, agentCount, wildlife, wildlifeCount, focus } = snapshot;

    // Smoothly track focused castaway if follow mode is active
    if (this.followFocus && focus[F_ACTIVE] > 0.5) {
      const fx = focus[F_FX], fy = focus[F_FY], fw = focus[F_WY];
      this.target[0] += (fx - this.target[0]) * 0.14;
      this.target[1] += (fw + 0.6 - this.target[1]) * 0.14;
      this.target[2] += (fy - this.target[2]) * 0.14;
    }

    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const eye = [
      this.target[0] + Math.sin(this.yaw) * cp * this.distance,
      this.target[1] + sp * this.distance,
      this.target[2] + Math.cos(this.yaw) * cp * this.distance,
    ];
    this.camPos = eye;
    const aspect = Math.max(0.1, this.viewW / Math.max(1, this.viewH));
    const proj = mat4Perspective(0.76, aspect, 0.5, 420.0);
    const view = mat4LookAt(eye, this.target, [0, 1, 0]);
    this.vpMatrix = mat4Mul(proj, view);
    this.invVpMatrix = mat4Invert(this.vpMatrix);

    const night = Number(telemetry[T_NIGHT_FACTOR]) || 0;
    const weather = Number(telemetry[T_WEATHER_KIND]) || 0;
    const sunDir = [0.55, 0.78, 0.35];

    gl.clearColor(0.06, 0.16, 0.24, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 1. Sky dome
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(this.skyProg);
    gl.bindVertexArray(this.skyVao);
    gl.uniform1f(gl.getUniformLocation(this.skyProg, 'uNight'), night);
    gl.uniform1f(gl.getUniformLocation(this.skyProg, 'uWeather'), weather);
    gl.uniform1f(gl.getUniformLocation(this.skyProg, 'uTime'), timeSec);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 2. Terrain mesh
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(this.terrainProg);
    gl.bindVertexArray(this.terrainVao);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.terrainProg, 'uViewProj'), false, this.vpMatrix);
    gl.uniform3fv(gl.getUniformLocation(this.terrainProg, 'uSunDir'), sunDir);
    gl.uniform1f(gl.getUniformLocation(this.terrainProg, 'uNight'), night);
    gl.uniform1f(gl.getUniformLocation(this.terrainProg, 'uWeather'), weather);
    gl.uniform3fv(gl.getUniformLocation(this.terrainProg, 'uCamPos'), eye);
    gl.uniform1f(gl.getUniformLocation(this.terrainProg, 'uTime'), timeSec);
    gl.drawElements(gl.TRIANGLES, this.terrainIdxCount, gl.UNSIGNED_INT, 0);

    // 3. Populate instanced flora, structures, flotsam, castaways, wildlife, birds
    let bc = 0;
    let cc = 0;
    let ec = 0; // ember/fire count drawn with slight emissive
    const n = DRIFT_GRID;

    // Sparse stylized palms / timber pines / medicinal herbs (every 2x2 cell keeps FPS silky smooth)
    for (let y = 1; y < n - 1; y += 2) {
      for (let x = 1; x < n - 1; x += 2) {
        const ci = y * n + x;
        const tb = ci * TILE_STRIDE;
        const elev = tiles[tb];
        if (elev < 0.19) continue;
        const wy = (elev - 0.12) * 8.2;
        const fruit = tiles[tb + 3];
        const timber = tiles[tb + 4];
        const herb = tiles[tb + 5];
        const jx = ((x * 37 + y * 17) % 10 - 5) * 0.09;
        const jz = ((x * 13 + y * 29) % 10 - 5) * 0.09;

        if (timber > 0.34) {
          const h = 1.0 + timber * 1.4;
          bc = this._pushInst(this.box, bc, x + jx, wy, y + jz, 0.22, h * 0.55, 0.22, 0.36, 0.25, 0.16, 0);
          cc = this._pushInst(this.cone, cc, x + jx, wy + h * 0.42, y + jz, 0.95 + timber * 0.5, h * 0.95, 0.95 + timber * 0.5, 0.12, 0.38, 0.18, x * 0.3);
        } else if (fruit > 0.36) {
          const h = 0.8 + fruit * 0.9;
          bc = this._pushInst(this.box, bc, x - jx, wy, y - jz, 0.18, h * 0.65, 0.18, 0.48, 0.36, 0.22, 0);
          cc = this._pushInst(this.cone, cc, x - jx, wy + h * 0.55, y - jz, 1.05, 0.72, 1.05, 0.28, 0.56, 0.22, y * 0.4);
          if (fruit > 0.62) {
            bc = this._pushInst(this.box, bc, x - jx + 0.24, wy + h * 0.48, y - jz, 0.18, 0.18, 0.18, 0.90, 0.46, 0.18, 0);
          }
        } else if (herb > 0.42) {
          cc = this._pushInst(this.cone, cc, x + jx, wy, y + jz, 0.46, 0.38, 0.46, 0.20, 0.70, 0.62, 0);
        }
      }
    }

    // Structures (fire, bivouac, hut, store, stone cairn grave)
    for (let i = 0; i < structCount; i++) {
      const o = i * STRUCT_STRIDE;
      const sx = structs[o], sy = structs[o + 1], wy = structs[o + 2];
      const kind = structs[o + 3];
      const extra = structs[o + 6];
      if (kind === 1) {
        // Campfire stone ring
        bc = this._pushInst(this.box, bc, sx, wy, sy, 0.92, 0.20, 0.92, 0.36, 0.34, 0.32, 0.4);
        if (extra > 0.5) {
          const flick = 0.78 + 0.26 * Math.sin(timeSec * 12.0 + i * 2.1);
          cc = this._pushInst(this.cone, cc, sx, wy + 0.18, sy, 0.58 * flick, 0.92 * flick, 0.58 * flick, 1.0, 0.52, 0.14, timeSec * 1.4);
          ec += 1;
        }
      } else if (kind === 2) {
        // Bivouac lean-to shelter
        cc = this._pushInst(this.cone, cc, sx, wy, sy, 1.55, 1.05, 1.55, 0.68, 0.56, 0.30, 0.75);
      } else if (kind === 3) {
        // Timber hut
        bc = this._pushInst(this.box, bc, sx, wy, sy, 1.38, 0.85, 1.38, 0.58, 0.42, 0.26, 0.2);
        cc = this._pushInst(this.cone, cc, sx, wy + 0.80, sy, 2.05, 0.95, 2.05, 0.72, 0.52, 0.26, 0.78);
      } else if (kind === 4) {
        // Raised storehouse
        bc = this._pushInst(this.box, bc, sx, wy, sy, 1.25, 1.20, 1.25, 0.52, 0.40, 0.28, 0.0);
        cc = this._pushInst(this.cone, cc, sx, wy + 1.15, sy, 1.85, 0.85, 1.85, 0.48, 0.36, 0.22, 0.78);
      } else if (kind === 5) {
        // Stone cairn grave
        bc = this._pushInst(this.box, bc, sx, wy, sy, 0.55, 0.34, 0.55, 0.56, 0.56, 0.54, i * 0.6);
        bc = this._pushInst(this.box, bc, sx, wy + 0.32, sy, 0.36, 0.32, 0.36, 0.68, 0.68, 0.64, i * 1.1);
      }
    }

    // Beach flotsam
    for (let i = 0; i < flotsamCount; i++) {
      const o = i * FLOTSAM_STRIDE;
      const fx = flotsam[o], fy = flotsam[o + 1], wy = flotsam[o + 2], fk = flotsam[o + 3];
      if (fk === 1) bc = this._pushInst(this.box, bc, fx, wy + 0.05, fy, 0.95, 0.16, 0.24, 0.52, 0.38, 0.22, i * 0.7);
      else if (fk === 2) bc = this._pushInst(this.box, bc, fx, wy + 0.05, fy, 0.56, 0.30, 0.42, 0.84, 0.68, 0.42, i * 0.9);
      else if (fk === 3) cc = this._pushInst(this.cone, cc, fx, wy + 0.05, fy, 0.46, 0.42, 0.46, 0.42, 0.78, 0.36, 0);
      else bc = this._pushInst(this.box, bc, fx, wy + 0.08, fy, 0.88, 0.22, 0.52, 0.82, 0.34, 0.28, i * 1.2);
    }

    // Castaways (age-scaled silhouettes, dialect-tinted garments, pregnancy silhouette)
    const fid = focus[F_ACTIVE] > 0.5 ? Number(focus[F_ID]) : 0;
    for (let i = 0; i < agentCount; i++) {
      const o = i * AGENT_STRIDE;
      const id = agents[o];
      const fx = agents[o + 1], fy = agents[o + 2], wy = agents[o + 3];
      const age = agents[o + 4], sex = agents[o + 5], stage = agents[o + 6];
      const isl = agents[o + 7], health = agents[o + 9], preg = agents[o + 10];
      const sc = stage === 0 ? 0.42 : stage === 1 ? 0.62 : stage === 2 ? 0.82 : 1.0;
      const bob = Math.abs(Math.sin(timeSec * 4.5 + id * 1.7)) * 0.08 * sc;
      const belly = preg > 0.15 ? 1.0 + preg * 0.38 : 1.0;

      let cr = sex === 0 ? 0.86 : 0.32;
      let cg = sex === 0 ? 0.52 : 0.62;
      let cb = sex === 0 ? 0.42 : 0.78;
      if (isl % 2 === 1) { cr = Math.min(1, cr + 0.08); cb = Math.max(0.2, cb - 0.08); }
      if (health === 2) { cr = 0.94; cg = 0.26; cb = 0.24; }
      if (id === fid) { cr = 1.0; cg = 0.88; cb = 0.32; }

      bc = this._pushInst(this.box, bc, fx, wy + bob, fy, 0.42 * sc * belly, 0.78 * sc, 0.42 * sc * belly, cr, cg, cb, id * 0.4);
      bc = this._pushInst(this.box, bc, fx, wy + bob + 0.78 * sc, fy, 0.32 * sc, 0.32 * sc, 0.32 * sc, 0.92, 0.78, 0.62, 0);
    }

    // Wildlife (prey / beast) & seabirds
    for (let i = 0; i < wildlifeCount; i++) {
      const o = i * WILDLIFE_STRIDE;
      const fx = wildlife[o], fy = wildlife[o + 1], wy = wildlife[o + 2];
      const kind = wildlife[o + 3], phase = wildlife[o + 5], heading = wildlife[o + 6];
      if (kind === 0) {
        bc = this._pushInst(this.box, bc, fx, wy + 0.08 + Math.abs(Math.sin(phase)) * 0.08, fy, 0.36, 0.34, 0.54, 0.78, 0.62, 0.40, heading);
      } else if (kind === 1) {
        bc = this._pushInst(this.box, bc, fx, wy + 0.08, fy, 0.62, 0.58, 0.88, 0.22, 0.16, 0.16, heading);
      } else {
        const wing = 0.95 + Math.sin(timeSec * 8.0 + phase) * 0.25;
        bc = this._pushInst(this.box, bc, fx, wy, fy, wing, 0.10, 0.34, 0.96, 0.98, 1.0, heading);
      }
    }

    // Render instanced meshes
    gl.useProgram(this.instProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.instProg, 'uViewProj'), false, this.vpMatrix);
    gl.uniform3fv(gl.getUniformLocation(this.instProg, 'uSunDir'), sunDir);
    gl.uniform1f(gl.getUniformLocation(this.instProg, 'uNight'), night);
    gl.uniform3fv(gl.getUniformLocation(this.instProg, 'uCamPos'), eye);
    gl.uniform1f(gl.getUniformLocation(this.instProg, 'uEmissive'), 0.0);

    gl.bindVertexArray(this.box.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.box.instBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.box.data.subarray(0, bc * 10));
    gl.drawArraysInstanced(gl.TRIANGLES, 0, this.box.vertCount, bc);

    gl.bindVertexArray(this.cone.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cone.instBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.cone.data.subarray(0, cc * 10));
    gl.uniform1f(gl.getUniformLocation(this.instProg, 'uEmissive'), ec > 0 ? 0.10 : 0.0);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, this.cone.vertCount, cc);

    // 4. Translucent animated ocean surface
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.useProgram(this.waterProg);
    gl.bindVertexArray(this.waterVao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.heightTex);
    gl.uniform1i(gl.getUniformLocation(this.waterProg, 'uHeightTex'), 0);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.waterProg, 'uViewProj'), false, this.vpMatrix);
    gl.uniform1f(gl.getUniformLocation(this.waterProg, 'uGridSize'), DRIFT_GRID);
    gl.uniform1f(gl.getUniformLocation(this.waterProg, 'uNight'), night);
    gl.uniform1f(gl.getUniformLocation(this.waterProg, 'uTime'), timeSec);
    gl.uniform1f(gl.getUniformLocation(this.waterProg, 'uWeather'), weather);
    gl.uniform3fv(gl.getUniformLocation(this.waterProg, 'uCamPos'), eye);
    gl.uniform3fv(gl.getUniformLocation(this.waterProg, 'uSunDir'), sunDir);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    // 5. Crisp 2D HUD overlay
    this._renderHud(snapshot, dtSec);
  }

  _renderHud(snapshot, dtSec) {
    const ctx = this.hudCtx;
    ctx.clearRect(0, 0, this.viewW, this.viewH);
    const { islands, islandCount, telemetry, focus, agents, agentCount } = snapshot;

    // Island nameplate pills
    this.lastIslandPills = [];
    const disActive = telemetry[T_DISASTER_ACTIVE] > 0.5;
    const disIsl = Number(telemetry[T_DISASTER_ISLAND]);
    ctx.font = '600 11px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < islandCount; i++) {
      const o = i * ISLAND_STRIDE;
      const cx = islands[o + ISL_CX], cy = islands[o + ISL_CY];
      const pop = Math.round(islands[o + ISL_POP]);
      const alive = islands[o + ISL_ALIVE] > 0.5;
      const nm = islandDisplayName(islands[o + ISL_NAME_SEED] >>> 0, islands[o + ISL_ARCH], i);
      const p = this.projectToScreen(cx, 7.2, cy);
      if (!p) continue;
      const label = alive ? `${nm} ${pop}人` : `${nm}・無人`;
      const tw = ctx.measureText(label).width + 16;
      const rx = p[0] - tw * 0.5, ry = p[1] - 11;
      ctx.fillStyle = disActive && disIsl === i
        ? 'rgba(180, 56, 40, 0.85)'
        : alive ? 'rgba(12, 26, 38, 0.68)' : 'rgba(42, 46, 52, 0.65)';
      ctx.beginPath();
      ctx.roundRect(rx, ry, tw, 22, 11);
      ctx.fill();
      ctx.strokeStyle = alive ? 'rgba(130, 220, 232, 0.42)' : 'rgba(190, 190, 195, 0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = alive ? '#eef9fc' : '#c8ced4';
      ctx.fillText(label, p[0], p[1] + 0.5);
      this.lastIslandPills.push({ x: rx, y: ry, w: tw, h: 22, islandId: i, cx, cy });
    }

    // Focus ring & partner arc
    if (focus[F_ACTIVE] > 0.5) {
      const fp = this.projectToScreen(focus[F_FX], focus[F_WY] + 1.5, focus[F_FY]);
      if (fp) {
        ctx.strokeStyle = 'rgba(255, 228, 102, 0.92)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(fp[0], fp[1], 14, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (focus[F_PARTNER_ALIVE] > 0.5 && fp) {
        const pp = this.projectToScreen(focus[F_PARTNER_FX], focus[F_PARTNER_WY] + 1.2, focus[F_PARTNER_FY]);
        if (pp) {
          ctx.strokeStyle = 'rgba(255, 196, 140, 0.62)';
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(fp[0], fp[1]);
          ctx.quadraticCurveTo((fp[0] + pp[0]) * 0.5, Math.min(fp[1], pp[1]) - 18, pp[0], pp[1]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }

    // Intervention ripples
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.age += dtSec;
      if (r.age >= r.maxAge) {
        this.ripples.splice(i, 1);
        continue;
      }
      const p = this.projectToScreen(r.gx, 0.5, r.gz);
      if (!p) continue;
      const t = r.age / r.maxAge;
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = 1 - t;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(p[0], p[1], 8 + t * 52, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Speech bubbles over speakers
    const findAgentPos = (id) => {
      for (let i = 0; i < agentCount; i++) {
        const o = i * AGENT_STRIDE;
        if (agents[o] === id) return [agents[o + 1], agents[o + 3] + 1.8, agents[o + 2]];
      }
      return null;
    };
    const drawBubble = (pos, text, bg, fg, yOff = 0) => {
      if (!pos || !text) return;
      const p = this.projectToScreen(pos[0], pos[1], pos[2]);
      if (!p) return;
      const msg = text.length > 20 ? text.slice(0, 19) + '…' : text;
      ctx.font = '500 11px system-ui, -apple-system, sans-serif';
      const w = Math.min(220, ctx.measureText(msg).width + 16);
      const bx = Math.max(12, Math.min(this.viewW - w - 12, p[0] - w * 0.5));
      const by = Math.max(54, p[1] - 32 - yOff);
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.roundRect(bx, by, w, 24, 10);
      ctx.fill();
      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.fillText(msg, bx + w * 0.5, by + 12.5);
    };

    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i];
      b.age += dtSec;
      if (b.age >= b.ttl) {
        this.bubbles.splice(i, 1);
        continue;
      }
      ctx.globalAlpha = Math.min(1, (b.ttl - b.age) * 1.4);
      if (b.kind === 'direct') {
        drawBubble(findAgentPos(b.aId), b.textA, 'rgba(18, 42, 54, 0.88)', '#eef8fb', 28);
        drawBubble(findAgentPos(b.bId), b.textB, 'rgba(34, 48, 40, 0.88)', '#edf9ef', 0);
      } else if (b.kind === 'reply') {
        drawBubble(findAgentPos(b.aId), b.text, 'rgba(255, 245, 210, 0.94)', '#1d2226', 0);
      } else {
        drawBubble(findAgentPos(b.aId), b.text, 'rgba(24, 34, 46, 0.82)', '#e8f1f6', 0);
      }
      ctx.globalAlpha = 1;
    }
  }
}
