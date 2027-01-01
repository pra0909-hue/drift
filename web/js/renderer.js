// DRIFT v0.2 — Pure WebGL2 Studio Ghibli Painterly 3D Archipelago Renderer + 2D HUD Overlay

import { mat4Perspective, mat4LookAt, mat4Mul, mat4Invert, vec4Transform } from './math.js';
import {
  DRIFT_SKY_VS, DRIFT_SKY_FS,
  DRIFT_TERRAIN_VS, DRIFT_TERRAIN_FS,
  DRIFT_WATER_VS, DRIFT_WATER_FS,
  DRIFT_INST_VS, DRIFT_INST_FS,
} from './shaders.js';
import {
  DRIFT_GRID, TILE_STRIDE, STRUCT_STRIDE, FLOTSAM_STRIDE, AGENT_STRIDE, WILDLIFE_STRIDE,
  ISLAND_STRIDE, RAFT_STRIDE,
  ISL_ARCH, ISL_CX, ISL_CY, ISL_POP, ISL_NAME_SEED, ISL_ALIVE, ISL_CONTACTS,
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
    -0.5,0,0.5, 0.5,0,0.5, 0.5,1,0.5, -0.5,0,0.5, 0.5,1,0.5, -0.5,1,0.5,
    0.5,0,-0.5, -0.5,0,-0.5, -0.5,1,-0.5, 0.5,0,-0.5, -0.5,1,-0.5, 0.5,1,-0.5,
    -0.5,0,-0.5, -0.5,0,0.5, -0.5,1,0.5, -0.5,0,-0.5, -0.5,1,0.5, -0.5,1,-0.5,
    0.5,0,0.5, 0.5,0,-0.5, 0.5,1,-0.5, 0.5,0,0.5, 0.5,1,-0.5, 0.5,1,0.5,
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

function driftConeMesh(segs = 8) {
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

function driftPuffMesh() {
  // Smooth 1x subdivided icosphere (80 tris) centered around Y=0.5, radius 0.5
  const phi = (1 + Math.sqrt(5)) * 0.5;
  const raw = [
    [-1,phi,0],[1,phi,0],[-1,-phi,0],[1,-phi,0],
    [0,-1,phi],[0,1,phi],[0,-1,-phi],[0,1,-phi],
    [phi,0,-1],[phi,0,1],[-phi,0,-1],[-phi,0,1],
  ].map((v) => {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  });
  let tris = [
    [0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],
    [1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],
    [3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],
    [4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1],
  ].map((t) => [raw[t[0]], raw[t[1]], raw[t[2]]]);

  const mid = (a, b) => {
    const m = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5];
    const l = Math.hypot(m[0], m[1], m[2]) || 1;
    return [m[0] / l, m[1] / l, m[2] / l];
  };
  const next = [];
  for (const [a, b, c] of tris) {
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
  }
  tris = next;

  const p = [];
  const n = [];
  for (const t of tris) {
    for (const v of t) {
      p.push(v[0] * 0.5, v[1] * 0.5 + 0.5, v[2] * 0.5);
      n.push(v[0], v[1], v[2]);
    }
  }
  return { pos: new Float32Array(p), norm: new Float32Array(n), count: tris.length * 3 };
}

function driftHslToRgb(h, s, l) {
  const f = (n) => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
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
    this.pitch = 0.66;
    this.distance = 112.0;
    this.vpMatrix = new Float32Array(16);
    this.invVpMatrix = null;
    this.camPos = [0, 60, 0];
    this.followFocus = false;

    // Transient UI overlays & atmospheric motes
    this.ripples = [];
    this.bubbles = [];
    this.lastIslandPills = [];
    this.motes = [];
    for (let i = 0; i < 38; i++) {
      this.motes.push({
        x: Math.random(),
        y: Math.random(),
        sp: 0.012 + Math.random() * 0.022,
        ph: Math.random() * 6.28,
        sz: 1.4 + Math.random() * 2.0,
      });
    }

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

    // Subdivided 64x64 water mesh for gentle rolling 3D ocean swells
    const wSegs = 64;
    const minXZ = -80;
    const maxXZ = DRIFT_GRID + 80;
    const span = maxXZ - minXZ;
    const wVerts = [];
    for (let gy = 0; gy < wSegs; gy++) {
      const z0 = minXZ + (gy / wSegs) * span;
      const z1 = minXZ + ((gy + 1) / wSegs) * span;
      for (let gx = 0; gx < wSegs; gx++) {
        const x0 = minXZ + (gx / wSegs) * span;
        const x1 = minXZ + ((gx + 1) / wSegs) * span;
        wVerts.push(x0, z0, x1, z0, x1, z1, x0, z0, x1, z1, x0, z1);
      }
    }
    this.waterVertCount = wSegs * wSegs * 6;
    this.waterVao = gl.createVertexArray();
    gl.bindVertexArray(this.waterVao);
    this.waterBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.waterBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(wVerts), gl.STATIC_DRAW);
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

    // Height texture for caustics & shoreline foam ribbons
    this.heightTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.heightTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.heightData = new Uint8Array(n * n);

    // Instanced Box, Cone, and smooth Puff (icosphere) VAOs with 12-float stride
    this.box = this._makeInstVao(driftBoxMesh(), 6144);
    this.cone = this._makeInstVao(driftConeMesh(8), 3072);
    this.puff = this._makeInstVao(driftPuffMesh(), 10240);
    gl.bindVertexArray(null);
  }

  _makeInstVao(mesh, maxInst) {
    const gl = this.gl;
    const strideFloats = 12;
    const strideBytes = strideFloats * 4;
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
    gl.bufferData(gl.ARRAY_BUFFER, maxInst * strideBytes, gl.DYNAMIC_DRAW);
    // location 2: iOffset (vec3)
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, strideBytes, 0);
    gl.vertexAttribDivisor(2, 1);
    // location 3: iScale (vec3)
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 3, gl.FLOAT, false, strideBytes, 12);
    gl.vertexAttribDivisor(3, 1);
    // location 4: iColor (vec4: rgb + yaw)
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 4, gl.FLOAT, false, strideBytes, 24);
    gl.vertexAttribDivisor(4, 1);
    // location 5: iMeta (vec2: emissive, windSway)
    gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(5, 2, gl.FLOAT, false, strideBytes, 40);
    gl.vertexAttribDivisor(5, 1);

    return { vao, instBuf, vertCount: mesh.count, data: new Float32Array(maxInst * strideFloats), maxInst };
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
    this.pitch = 0.66;
  }

  focusIsland(cx, cy) {
    this.followFocus = false;
    this.target = [cx, 1.0, cy];
    this.distance = 44.0;
    this.pitch = 0.60;
  }

  addRipple(gx, gz, color) {
    this.ripples.push({ gx, gz, color, age: 0, maxAge: 2.2 });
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
    return [p0[0] + (p1[0] - p0[0]) * t, p0[2] + (p1[2] - p0[2]) * t];
  }

  projectToScreen(wx, wy, wz) {
    const c = vec4Transform(this.vpMatrix, wx, wy, wz, 1);
    if (c[3] <= 0.01) return null;
    const ndcX = c[0] / c[3];
    const ndcY = c[1] / c[3];
    if (ndcX < -1.15 || ndcX > 1.15 || ndcY < -1.15 || ndcY > 1.15) return null;
    return [(ndcX * 0.5 + 0.5) * this.viewW, (0.5 - ndcY * 0.5) * this.viewH];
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

  _pushInst(pool, idx, x, y, z, sx, sy, sz, r, g, b, yaw = 0, emissive = 0, sway = 0) {
    if (idx >= pool.maxInst) return idx;
    const o = idx * 12;
    const d = pool.data;
    d[o] = x; d[o + 1] = y; d[o + 2] = z;
    d[o + 3] = sx; d[o + 4] = sy; d[o + 5] = sz;
    d[o + 6] = r; d[o + 7] = g; d[o + 8] = b; d[o + 9] = yaw;
    d[o + 10] = emissive; d[o + 11] = sway;
    return idx + 1;
  }

  render(snapshot, timeSec, dtSec) {
    const gl = this.gl;
    const {
      telemetry, islands, islandCount, tiles, structs, structCount,
      flotsam, flotsamCount, agents, agentCount, wildlife, wildlifeCount,
      rafts, raftCount, focus,
    } = snapshot;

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
    const proj = mat4Perspective(0.76, aspect, 0.5, 440.0);
    const view = mat4LookAt(eye, this.target, [0, 1, 0]);
    this.vpMatrix = mat4Mul(proj, view);
    this.invVpMatrix = mat4Invert(this.vpMatrix);

    const night = Number(telemetry[T_NIGHT_FACTOR]) || 0;
    const weather = Number(telemetry[T_WEATHER_KIND]) || 0;
    const sunDir = [0.58, 0.78, 0.34];

    gl.clearColor(0.24, 0.62, 0.84, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 1. Billowing Ghibli sky dome
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(this.skyProg);
    gl.bindVertexArray(this.skyVao);
    gl.uniform1f(gl.getUniformLocation(this.skyProg, 'uNight'), night);
    gl.uniform1f(gl.getUniformLocation(this.skyProg, 'uWeather'), weather);
    gl.uniform1f(gl.getUniformLocation(this.skyProg, 'uTime'), timeSec);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 2. Painterly cel-shaded island terrain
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

    // 3. Populate organic multi-puff flora, storybook structures, sailing rafts, castaways, wildlife & seagulls
    let bc = 0;
    let cc = 0;
    let pc = 0;
    const n = DRIFT_GRID;

    for (let y = 1; y < n - 1; y += 2) {
      for (let x = 1; x < n - 1; x += 2) {
        const ci = y * n + x;
        const tb = ci * TILE_STRIDE;
        const elev = tiles[tb];
        if (elev < 0.165) continue;
        const wy = (elev - 0.12) * 8.2;
        const fw = tiles[tb + 2];
        const fruit = tiles[tb + 3];
        const timber = tiles[tb + 4];
        const herb = tiles[tb + 5];
        const hSeed = (x * 73 + y * 139) % 97;
        const jx = ((x * 37 + y * 17) % 10 - 5) * 0.10;
        const jz = ((x * 13 + y * 29) % 10 - 5) * 0.10;

        // Smooth mossy coastal boulders near shore & springs
        if ((elev < 0.21 && hSeed < 9) || (fw > 0.72 && hSeed < 18)) {
          const rs = 0.45 + (hSeed % 5) * 0.08;
          pc = this._pushInst(this.puff, pc, x + jx, wy - 0.08, y + jz, rs * 1.25, rs * 0.72, rs, 0.62, 0.64, 0.58, hSeed * 0.4, 0, 0);
          continue;
        }
        if (elev < 0.19) continue;

        if (timber > 0.34) {
          // Layered rounded Ghibli forest canopy (warm cedar trunk + 3 shaded-to-sunlit puffs)
          const h = 1.05 + timber * 1.25;
          const cr = 0.92 + timber * 0.36;
          bc = this._pushInst(this.box, bc, x + jx, wy, y + jz, 0.24, h * 0.72, 0.24, 0.44, 0.30, 0.20, 0, 0, 0);
          pc = this._pushInst(this.puff, pc, x + jx, wy + h * 0.42, y + jz, cr * 1.05, cr * 0.74, cr * 1.05, 0.16, 0.46, 0.24, hSeed, 0, 0.14);
          pc = this._pushInst(this.puff, pc, x + jx + 0.18, wy + h * 0.72, y + jz - 0.10, cr * 0.86, cr * 0.76, cr * 0.86, 0.25, 0.60, 0.28, hSeed + 1, 0, 0.24);
          pc = this._pushInst(this.puff, pc, x + jx - 0.12, wy + h * 0.98, y + jz + 0.08, cr * 0.58, cr * 0.54, cr * 0.58, 0.42, 0.74, 0.32, hSeed + 2, 0, 0.30);
        } else if (fruit > 0.36) {
          // Sunlit orchard / coastal palm puff with warm coral-orange fruit
          const h = 0.85 + fruit * 0.82;
          bc = this._pushInst(this.box, bc, x - jx, wy, y - jz, 0.20, h * 0.78, 0.20, 0.52, 0.38, 0.24, 0, 0, 0.06);
          pc = this._pushInst(this.puff, pc, x - jx, wy + h * 0.55, y - jz, 1.18, 0.86, 1.12, 0.34, 0.66, 0.26, hSeed, 0, 0.24);
          pc = this._pushInst(this.puff, pc, x - jx + 0.22, wy + h * 0.78, y - jz - 0.12, 0.76, 0.66, 0.76, 0.48, 0.78, 0.32, hSeed, 0, 0.28);
          if (fruit > 0.58) {
            pc = this._pushInst(this.puff, pc, x - jx + 0.36, wy + h * 0.62, y - jz + 0.24, 0.24, 0.24, 0.24, 0.96, 0.54, 0.24, 0, 0, 0.22);
            pc = this._pushInst(this.puff, pc, x - jx - 0.28, wy + h * 0.72, y - jz - 0.22, 0.22, 0.22, 0.22, 0.98, 0.76, 0.24, 0, 0, 0.22);
          }
        } else if (herb > 0.40) {
          // Mint herb tuft + delicate wildflower blossom
          pc = this._pushInst(this.puff, pc, x + jx, wy, y + jz, 0.52, 0.34, 0.52, 0.28, 0.70, 0.56, 0, 0, 0.08);
          const fCol = hSeed % 3 === 0 ? [0.99, 0.95, 0.78] : hSeed % 3 === 1 ? [0.68, 0.88, 0.98] : [0.99, 0.84, 0.40];
          pc = this._pushInst(this.puff, pc, x + jx + 0.12, wy + 0.26, y + jz - 0.08, 0.20, 0.20, 0.20, fCol[0], fCol[1], fCol[2], 0, 0.08, 0.12);
        }
      }
    }

    // Structures: campfire (+ rising smoke puffs), reed bivouac, thatched cottage (+ warm window), granary, mossy cairn grave
    for (let i = 0; i < structCount; i++) {
      const o = i * STRUCT_STRIDE;
      const sx = structs[o], sy = structs[o + 1], wy = structs[o + 2];
      const kind = structs[o + 3];
      const extra = structs[o + 6];
      if (kind === 1) {
        // River-stone hearth ring
        for (let r = 0; r < 5; r++) {
          const ang = (r / 5) * Math.PI * 2 + i * 0.4;
          pc = this._pushInst(this.puff, pc, sx + Math.cos(ang) * 0.40, wy, sy + Math.sin(ang) * 0.40, 0.28, 0.20, 0.26, 0.52, 0.50, 0.46, ang, 0, 0);
        }
        if (extra > 0.5) {
          const flick = 0.82 + 0.24 * Math.sin(timeSec * 12.0 + i * 2.1);
          cc = this._pushInst(this.cone, cc, sx, wy + 0.10, sy, 0.58 * flick, 0.95 * flick, 0.58 * flick, 1.0, 0.58, 0.16, timeSec * 1.4, 0.95, 0.08);
          cc = this._pushInst(this.cone, cc, sx, wy + 0.18, sy, 0.34 * flick, 0.62 * flick, 0.34 * flick, 1.0, 0.94, 0.58, -timeSec * 2.0, 1.0, 0.06);
          // 4 lazy pale-cream rising campfire smoke puffs
          for (let sm = 0; sm < 4; sm++) {
            const p = ((timeSec * 0.34 + i * 0.37 + sm * 0.25) % 1.0);
            const driftX = p * 1.35 + Math.sin(timeSec * 1.4 + sm + i) * 0.16;
            const driftZ = p * 0.55;
            const sz = 0.28 + p * 0.58;
            pc = this._pushInst(this.puff, pc, sx + driftX, wy + 0.95 + p * 2.8, sy + driftZ, sz, sz * 0.82, sz, 0.95, 0.94, 0.90, p * 2.0, 0, 0.10);
          }
        }
      } else if (kind === 2) {
        // Woven reed bivouac
        cc = this._pushInst(this.cone, cc, sx, wy, sy, 1.65, 1.12, 1.65, 0.84, 0.70, 0.40, 0.78, 0, 0);
      } else if (kind === 3) {
        // Ghibli thatched cottage: cream plaster walls + golden-straw roof + warm glowing amber window
        bc = this._pushInst(this.box, bc, sx, wy, sy, 1.44, 0.88, 1.44, 0.94, 0.88, 0.76, 0.22, 0, 0);
        cc = this._pushInst(this.cone, cc, sx, wy + 0.78, sy, 2.24, 1.08, 2.24, 0.86, 0.64, 0.30, 0.78, 0, 0);
        const winGlow = 0.35 + night * 0.65;
        bc = this._pushInst(this.box, bc, sx + 0.56, wy + 0.32, sy + 0.44, 0.30, 0.30, 0.30, 1.0, 0.84, 0.40, 0.22, winGlow * 0.95, 0);
      } else if (kind === 4) {
        // Stilted wooden granary storehouse
        bc = this._pushInst(this.box, bc, sx, wy, sy, 0.95, 0.36, 0.95, 0.48, 0.34, 0.22, 0, 0, 0);
        bc = this._pushInst(this.box, bc, sx, wy + 0.34, sy, 1.38, 0.88, 1.38, 0.86, 0.76, 0.58, 0, 0, 0);
        cc = this._pushInst(this.cone, cc, sx, wy + 1.16, sy, 2.02, 0.94, 2.02, 0.76, 0.50, 0.28, 0.78, 0, 0);
      } else if (kind === 5) {
        // Smooth mossy stone cairn grave + tiny wildflower
        pc = this._pushInst(this.puff, pc, sx, wy, sy, 0.62, 0.34, 0.56, 0.60, 0.63, 0.56, i * 0.6, 0, 0);
        pc = this._pushInst(this.puff, pc, sx, wy + 0.28, sy, 0.40, 0.28, 0.36, 0.72, 0.74, 0.68, i * 1.1, 0, 0);
        pc = this._pushInst(this.puff, pc, sx + 0.28, wy + 0.04, sy + 0.16, 0.14, 0.18, 0.14, 0.96, 0.92, 0.72, 0, 0.1, 0.08);
      }
    }

    // Beach flotsam
    for (let i = 0; i < flotsamCount; i++) {
      const o = i * FLOTSAM_STRIDE;
      const fx = flotsam[o], fy = flotsam[o + 1], wy = flotsam[o + 2], fk = flotsam[o + 3];
      if (fk === 1) bc = this._pushInst(this.box, bc, fx, wy + 0.04, fy, 1.02, 0.18, 0.26, 0.62, 0.46, 0.28, i * 0.7, 0, 0);
      else if (fk === 2) pc = this._pushInst(this.puff, pc, fx, wy + 0.04, fy, 0.58, 0.38, 0.48, 0.92, 0.78, 0.52, i * 0.9, 0, 0);
      else if (fk === 3) pc = this._pushInst(this.puff, pc, fx, wy + 0.04, fy, 0.48, 0.42, 0.48, 0.48, 0.84, 0.40, 0, 0, 0.08);
      else bc = this._pushInst(this.box, bc, fx, wy + 0.06, fy, 0.94, 0.22, 0.52, 0.86, 0.40, 0.34, i * 1.2, 0, 0);
    }

    // Sailing wooden rafts with billowing cloth sails!
    for (let i = 0; i < raftCount; i++) {
      const o = i * RAFT_STRIDE;
      const rx = rafts[o + 1], ry = rafts[o + 2], heading = rafts[o + 3];
      const hue = rafts[o + 8], wPhase = rafts[o + 9];
      const bob = Math.sin(timeSec * 3.0 + wPhase) * 0.08;
      const [sr, sg, sb] = driftHslToRgb(hue, 0.62, 0.62);
      // Lashed timber deck
      bc = this._pushInst(this.box, bc, rx, 0.08 + bob, ry, 1.55, 0.22, 2.25, 0.64, 0.44, 0.26, -heading + 1.57, 0, 0);
      // Mast
      bc = this._pushInst(this.box, bc, rx, 0.26 + bob, ry, 0.14, 2.35, 0.14, 0.46, 0.32, 0.20, 0, 0, 0);
      // Billowing cloth sail (cream base + island dye band)
      bc = this._pushInst(this.box, bc, rx, 0.95 + bob, ry, 1.38, 1.35, 0.16, 0.98, 0.95, 0.86, -heading + 1.57, 0, 0.28);
      bc = this._pushInst(this.box, bc, rx, 1.48 + bob, ry, 1.40, 0.38, 0.18, sr, sg, sb, -heading + 1.57, 0, 0.28);
      // Pennant at masthead
      cc = this._pushInst(this.cone, cc, rx, 2.48 + bob, ry, 0.30, 0.42, 0.30, sr, sg, sb, -heading, 0.05, 0.35);
    }

    // Castaways (storybook dyes, rounded puff heads, hair/hat accents, age-scaled silhouettes)
    const fid = focus[F_ACTIVE] > 0.5 ? Number(focus[F_ID]) : 0;
    const clothPalette = [
      [0.88, 0.46, 0.36], // terracotta
      [0.30, 0.56, 0.78], // coastal cobalt
      [0.42, 0.68, 0.52], // sage
      [0.92, 0.72, 0.32], // saffron
      [0.92, 0.88, 0.78], // linen cream
    ];
    for (let i = 0; i < agentCount; i++) {
      const o = i * AGENT_STRIDE;
      const id = agents[o];
      const fx = agents[o + 1], fy = agents[o + 2], wy = agents[o + 3];
      const sex = agents[o + 5], stage = agents[o + 6];
      const isl = Math.round(agents[o + 7]), health = agents[o + 9], preg = agents[o + 10];
      const sc = stage === 0 ? 0.46 : stage === 1 ? 0.66 : stage === 2 ? 0.84 : 1.04;
      const bob = Math.abs(Math.sin(timeSec * 4.5 + id * 1.7)) * 0.08 * sc;
      const belly = preg > 0.15 ? 1.0 + preg * 0.38 : 1.0;

      const dye = clothPalette[(isl + (sex === 0 ? 0 : 1)) % clothPalette.length];
      let cr = dye[0], cg = dye[1], cb = dye[2];
      if (health === 2) { cr = 0.94; cg = 0.28; cb = 0.26; }
      if (id === fid) { cr = 1.0; cg = 0.88; cb = 0.32; }

      bc = this._pushInst(this.box, bc, fx, wy + bob, fy, 0.44 * sc * belly, 0.76 * sc, 0.44 * sc * belly, cr, cg, cb, id * 0.4, 0, 0);
      pc = this._pushInst(this.puff, pc, fx, wy + bob + 0.74 * sc, fy, 0.38 * sc, 0.38 * sc, 0.38 * sc, 0.96, 0.83, 0.68, 0, 0, 0);
      // Warm sunhat / hair cap
      pc = this._pushInst(this.puff, pc, fx, wy + bob + 0.92 * sc, fy, 0.42 * sc, 0.22 * sc, 0.42 * sc, sex === 0 ? 0.28 : 0.22, 0.20, 0.18, 0, 0, 0);
    }

    // Wildlife & animated flapping V-wing seagulls
    for (let i = 0; i < wildlifeCount; i++) {
      const o = i * WILDLIFE_STRIDE;
      const fx = wildlife[o], fy = wildlife[o + 1], wy = wildlife[o + 2];
      const kind = wildlife[o + 3], phase = wildlife[o + 5], heading = wildlife[o + 6];
      if (kind === 0) {
        // Gentle woodland deer / prey
        pc = this._pushInst(this.puff, pc, fx, wy + 0.08 + Math.abs(Math.sin(phase)) * 0.08, fy, 0.42, 0.36, 0.62, 0.86, 0.70, 0.46, heading, 0, 0);
        pc = this._pushInst(this.puff, pc, fx + Math.cos(heading) * 0.26, wy + 0.28, fy + Math.sin(heading) * 0.26, 0.24, 0.24, 0.24, 0.92, 0.78, 0.56, heading, 0, 0);
      } else if (kind === 1) {
        // Deep-forest boar / beast
        pc = this._pushInst(this.puff, pc, fx, wy + 0.06, fy, 0.68, 0.58, 0.92, 0.28, 0.22, 0.22, heading, 0, 0);
      } else {
        // White Ghibli seagull with two gently flapping wings!
        const flap = Math.sin(timeSec * 6.8 + phase) * 0.22;
        const perpX = -Math.sin(heading) * 0.34;
        const perpZ = Math.cos(heading) * 0.34;
        bc = this._pushInst(this.box, bc, fx + perpX, wy + flap, fy + perpZ, 0.68, 0.08, 0.24, 0.99, 0.99, 0.97, -heading + 0.25, 0.08, 0);
        bc = this._pushInst(this.box, bc, fx - perpX, wy + flap, fy - perpZ, 0.68, 0.08, 0.24, 0.99, 0.99, 0.97, -heading - 0.25, 0.08, 0);
        pc = this._pushInst(this.puff, pc, fx, wy - 0.04, fy, 0.22, 0.16, 0.40, 0.98, 0.97, 0.94, -heading, 0.08, 0);
      }
    }

    // Draw instanced pools
    gl.useProgram(this.instProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.instProg, 'uViewProj'), false, this.vpMatrix);
    gl.uniform3fv(gl.getUniformLocation(this.instProg, 'uSunDir'), sunDir);
    gl.uniform1f(gl.getUniformLocation(this.instProg, 'uNight'), night);
    gl.uniform3fv(gl.getUniformLocation(this.instProg, 'uCamPos'), eye);
    gl.uniform1f(gl.getUniformLocation(this.instProg, 'uTime'), timeSec);

    const drawPool = (pool, count) => {
      if (count <= 0) return;
      gl.bindVertexArray(pool.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, pool.instBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, pool.data.subarray(0, count * 12));
      gl.drawArraysInstanced(gl.TRIANGLES, 0, pool.vertCount, count);
    };
    drawPool(this.box, bc);
    drawPool(this.cone, cc);
    drawPool(this.puff, pc);

    // 4. Translucent rolling ocean with caustics & dual cel-shaded surf ribbons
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
    gl.drawArrays(gl.TRIANGLES, 0, this.waterVertCount);
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    // 5. Storybook 2D HUD overlay
    this._renderHud(snapshot, timeSec, dtSec);
  }

  _renderHud(snapshot, timeSec, dtSec) {
    const ctx = this.hudCtx;
    ctx.clearRect(0, 0, this.viewW, this.viewH);
    const { islands, islandCount, telemetry, focus, agents, agentCount, rafts, raftCount } = snapshot;
    const night = Number(telemetry[T_NIGHT_FACTOR]) || 0;
    const weather = Math.round(telemetry[T_WEATHER_KIND]) || 0;

    // Ghibli breeze motes (daytime petals/pollen), rain streaks, or twilight fireflies (蛍)
    if (weather === 2 || weather === 3) {
      ctx.strokeStyle = weather === 3 ? 'rgba(220, 240, 248, 0.38)' : 'rgba(215, 238, 244, 0.25)';
      ctx.lineWidth = weather === 3 ? 1.4 : 1.0;
      const drops = weather === 3 ? 52 : 28;
      ctx.beginPath();
      for (let i = 0; i < drops; i++) {
        const px = ((i * 197 + timeSec * (weather === 3 ? 420 : 190)) % (this.viewW + 120)) - 60;
        const py = ((i * 113 + timeSec * (weather === 3 ? 680 : 420)) % (this.viewH + 80)) - 40;
        ctx.moveTo(px, py);
        ctx.lineTo(px - 6, py + (weather === 3 ? 22 : 13));
      }
      ctx.stroke();
    } else if (night > 0.35) {
      // Soft glowing fireflies drifting over living islands
      for (let i = 0; i < islandCount; i++) {
        const o = i * ISLAND_STRIDE;
        if (islands[o + ISL_ALIVE] < 0.5) continue;
        const cx = islands[o + ISL_CX], cy = islands[o + ISL_CY];
        for (let k = 0; k < 5; k++) {
          const ang = timeSec * 0.45 + i * 2.1 + k * 1.25;
          const p = this.projectToScreen(cx + Math.cos(ang) * (4.5 + k * 1.4), 2.5 + Math.sin(ang * 1.7) * 0.9, cy + Math.sin(ang) * (4.5 + k * 1.4));
          if (!p) continue;
          const pulse = (0.35 + 0.65 * Math.sin(timeSec * 3.8 + k * 2.3 + i)) * night;
          const gr = ctx.createRadialGradient(p[0], p[1], 0.5, p[0], p[1], 9);
          gr.addColorStop(0, `rgba(255, 248, 156, ${0.85 * pulse})`);
          gr.addColorStop(1, 'rgba(180, 255, 130, 0)');
          ctx.fillStyle = gr;
          ctx.beginPath();
          ctx.arc(p[0], p[1], 9, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else {
      // Gentle sunlit drifting pollen / breeze motes
      for (const m of this.motes) {
        m.x = (m.x + m.sp * dtSec) % 1.0;
        const px = m.x * this.viewW;
        const py = ((m.y + Math.sin(timeSec * 0.7 + m.ph) * 0.03) % 1.0) * this.viewH;
        const alpha = (0.22 + 0.20 * Math.sin(timeSec * 1.6 + m.ph)) * (1 - night * 0.7);
        ctx.fillStyle = `rgba(255, 252, 232, ${alpha})`;
        ctx.beginPath();
        ctx.arc(px, py, m.sz, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // White V-wake foam trails behind sailing wooden rafts
    ctx.strokeStyle = 'rgba(250, 252, 248, 0.72)';
    ctx.lineWidth = 2;
    for (let i = 0; i < raftCount; i++) {
      const o = i * RAFT_STRIDE;
      const rx = rafts[o + 1], ry = rafts[o + 2], hd = rafts[o + 3];
      const backX = rx - Math.cos(hd) * 2.8;
      const backZ = ry - Math.sin(hd) * 2.8;
      const p0 = this.projectToScreen(rx, 0.16, ry);
      const pL = this.projectToScreen(backX - Math.sin(hd) * 1.4, 0.14, backZ + Math.cos(hd) * 1.4);
      const pR = this.projectToScreen(backX + Math.sin(hd) * 1.4, 0.14, backZ - Math.cos(hd) * 1.4);
      if (p0 && pL && pR) {
        ctx.beginPath();
        ctx.moveTo(pL[0], pL[1]);
        ctx.lineTo(p0[0], p0[1]);
        ctx.lineTo(pR[0], pR[1]);
        ctx.stroke();
      }
    }

    // Warm parchment-tinted island nameplate pills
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
      const contacted = (islands[o + ISL_CONTACTS] | 0) > 0;
      const nm = islandDisplayName(islands[o + ISL_NAME_SEED] >>> 0, islands[o + ISL_ARCH], i);
      const p = this.projectToScreen(cx, 7.6, cy);
      if (!p) continue;
      const sailMark = contacted ? ' ⛵' : '';
      const label = alive ? `${nm} ${pop}人${sailMark}` : `${nm}・無人`;
      const tw = ctx.measureText(label).width + 18;
      const rx = p[0] - tw * 0.5, ry = p[1] - 11.5;
      ctx.fillStyle = disActive && disIsl === i
        ? 'rgba(176, 58, 42, 0.88)'
        : alive ? 'rgba(14, 34, 46, 0.72)' : 'rgba(54, 58, 62, 0.68)';
      ctx.beginPath();
      ctx.roundRect(rx, ry, tw, 23, 11.5);
      ctx.fill();
      ctx.strokeStyle = alive ? 'rgba(242, 207, 141, 0.56)' : 'rgba(210, 208, 200, 0.35)';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.fillStyle = alive ? '#fbf7ee' : '#d6d2c8';
      ctx.fillText(label, p[0], p[1] + 0.5);
      this.lastIslandPills.push({ x: rx, y: ry, w: tw, h: 23, islandId: i, cx, cy });
    }

    // Focus ring & partner arc
    if (focus[F_ACTIVE] > 0.5) {
      const fp = this.projectToScreen(focus[F_FX], focus[F_WY] + 1.5, focus[F_FY]);
      if (fp) {
        ctx.strokeStyle = 'rgba(255, 232, 118, 0.96)';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(fp[0], fp[1], 14, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (focus[F_PARTNER_ALIVE] > 0.5 && fp) {
        const pp = this.projectToScreen(focus[F_PARTNER_FX], focus[F_PARTNER_WY] + 1.2, focus[F_PARTNER_FY]);
        if (pp) {
          ctx.strokeStyle = 'rgba(255, 208, 150, 0.72)';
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
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(p[0], p[1], 8 + t * 56, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Speech bubbles over speakers
    const findAgentPos = (id) => {
      for (let i = 0; i < agentCount; i++) {
        const o = i * AGENT_STRIDE;
        if (agents[o] === id) return [agents[o + 1], agents[o + 3] + 1.9, agents[o + 2]];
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
      ctx.strokeStyle = 'rgba(242, 207, 141, 0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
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
        drawBubble(findAgentPos(b.aId), b.textA, 'rgba(20, 48, 62, 0.90)', '#fbf7ee', 28);
        drawBubble(findAgentPos(b.bId), b.textB, 'rgba(38, 62, 48, 0.90)', '#f4fbf2', 0);
      } else if (b.kind === 'reply') {
        drawBubble(findAgentPos(b.aId), b.text, 'rgba(255, 248, 224, 0.96)', '#1d2428', 0);
      } else {
        drawBubble(findAgentPos(b.aId), b.text, 'rgba(22, 38, 52, 0.84)', '#f6f2e8', 0);
      }
      ctx.globalAlpha = 1;
    }
  }
}
