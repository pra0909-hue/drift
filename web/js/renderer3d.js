// DRIFT v0.3 — Three.js HD-2D Watercolor Storybook Renderer
// Combines sunlit 3D terrain, real soft shadows, flickering firelight, swaying grass tufts,
// billowing cumulus sky, seamless caustics ocean, and hand-inked 2D watercolor sprite castaways.

import * as THREE from 'three';
import {
  DRIFT_GRID, TILE_STRIDE, STRUCT_STRIDE, FLOTSAM_STRIDE, AGENT_STRIDE, WILDLIFE_STRIDE,
  ISLAND_STRIDE, RAFT_STRIDE,
  ST_X, ST_Y, ST_WY, ST_KIND, ST_HP, ST_ISLAND, ST_EXTRA, ST_AGE, ST_OWNER_SEED, ST_OWNER_META, ST_BUILT_YEAR, ST_OWNER_AGE,
  AG_ID, AG_FX, AG_FY, AG_WY, AG_AGE, AG_SEX, AG_STAGE, AG_ISLAND, AG_STATE, AG_HEALTH, AG_PREG, AG_SEED,
  AG_WALK_PHASE, AG_DIR_X, AG_CARRY_FLAGS, AG_GUT,
  ISL_ARCH, ISL_CX, ISL_CY, ISL_POP, ISL_NAME_SEED, ISL_ALIVE, ISL_CONTACTS,
  T_SEASON, T_NIGHT_FACTOR, T_WEATHER_KIND, T_DAY_SECONDS,
  F_ACTIVE, F_ID, F_FX, F_FY, F_WY,
} from './protocol.js';
import { islandDisplayName } from './naming.js';
import { WatercolorSpriteAtelier } from './sprites2d.js';

const SKY_VS = `precision highp float;
precision highp int;
out vec3 vDir;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vDir = normalize(position);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const SKY_FS = `precision highp float;
precision highp int;
in vec3 vDir;
uniform float uNight;
uniform float uTwilight;
uniform float uWeather;
uniform float uTime;
uniform vec3 uSunDir;
out vec4 fragColor;

float shHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float shNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(shHash(i), shHash(i + vec2(1.0, 0.0)), u.x),
    mix(shHash(i + vec2(0.0, 1.0)), shHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float shFbm(vec2 p) {
  float v = 0.56 * shNoise(p);
  p *= 2.07;
  v += 0.29 * shNoise(p);
  p *= 2.11;
  v += 0.15 * shNoise(p);
  return v;
}

void main() {
  vec3 dir = normalize(vDir);
  float h = clamp(dir.y * 1.15 + 0.08, 0.0, 1.0);

  vec3 dayBot = vec3(0.84, 0.94, 0.92);
  vec3 dayMid = vec3(0.45, 0.78, 0.94);
  vec3 dayTop = vec3(0.18, 0.54, 0.87);
  vec3 colDay = mix(dayBot, dayMid, smoothstep(0.0, 0.36, h));
  colDay = mix(colDay, dayTop, smoothstep(0.30, 0.96, h));

  vec3 nightBot = vec3(0.11, 0.20, 0.34);
  vec3 nightTop = vec3(0.04, 0.07, 0.19);
  vec3 colNight = mix(nightBot, nightTop, pow(h, 0.72));
  vec3 col = mix(colDay, colNight, uNight);

  vec3 duskBand = mix(vec3(0.99, 0.74, 0.45), vec3(0.87, 0.47, 0.44), smoothstep(0.0, 0.38, h));
  col = mix(col, duskBand, uTwilight * 0.78 * (1.0 - smoothstep(0.0, 0.58, h)));

  float storm = smoothstep(1.5, 3.2, uWeather);
  float fog = smoothstep(0.4, 1.4, uWeather) * (1.0 - smoothstep(1.6, 2.2, uWeather));
  col = mix(col, mix(vec3(0.58, 0.67, 0.73), vec3(0.17, 0.23, 0.31), uNight), storm * 0.58);
  col = mix(col, mix(vec3(0.86, 0.91, 0.91), vec3(0.24, 0.30, 0.38), uNight), fog * 0.40);

  // Sun / moon glow
  float sd = max(0.0, dot(dir, normalize(uSunDir)));
  vec3 sunCol = mix(vec3(1.0, 0.96, 0.82), vec3(0.86, 0.92, 1.0), uNight);
  col += sunCol * pow(sd, 22.0) * (1.0 - storm * 0.75) * 0.45;
  col = mix(col, mix(vec3(1.0, 0.99, 0.92), vec3(0.94, 0.97, 1.0), uNight), smoothstep(0.996, 0.999, sd) * (1.0 - storm * 0.82) * 0.85);

  // Billowing Ghibli cumulus clouds
  if (dir.y > 0.02) {
    vec2 cuv = (dir.xz / (dir.y + 0.24)) * 0.68 + vec2(uTime * 0.008, uTime * 0.002);
    float n1 = shFbm(cuv);
    float nTop = shFbm(cuv + vec2(0.08, 0.14));
    float mask = smoothstep(0.04, 0.22, dir.y) * (1.0 - smoothstep(0.75, 0.98, dir.y));
    float cover = smoothstep(mix(0.49, 0.34, storm), mix(0.66, 0.52, storm), n1) * mask;
    float lit = smoothstep(0.42, 0.62, n1 - nTop + 0.52);
    vec3 cLit = mix(vec3(1.0, 0.99, 0.95), vec3(0.38, 0.46, 0.62), uNight);
    vec3 cShd = mix(vec3(0.61, 0.73, 0.84), vec3(0.15, 0.21, 0.35), uNight);
    cLit = mix(cLit, vec3(1.0, 0.86, 0.68), uTwilight * 0.70);
    cShd = mix(cShd, vec3(0.62, 0.50, 0.64), uTwilight * 0.55);
    cLit = mix(cLit, mix(vec3(0.72, 0.77, 0.82), vec3(0.24, 0.28, 0.36), uNight), storm * 0.65);
    col = mix(col, mix(cShd, cLit, smoothstep(0.30, 0.72, lit)), cover * mix(0.88, 0.60, uNight));
  }

  // Stars at night
  if (uNight > 0.32 && dir.y > 0.12) {
    vec2 g = floor(dir.xz / max(0.15, dir.y) * 90.0);
    float rnd = shHash(g);
    if (rnd > 0.994) {
      float tw = 0.55 + 0.45 * sin(uTime * 2.1 + rnd * 91.0);
      col += vec3(0.96, 0.97, 1.0) * smoothstep(0.32, 0.82, uNight) * tw * 0.85;
    }
  }

  fragColor = vec4(col, 1.0);
}`;

const WATER_VS = `precision highp float;
precision highp int;
uniform float uTime;
out vec2 vXZ;
out vec3 vPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  float w = sin(wp.x * 0.21 + uTime * 1.15) * 0.08 + cos(wp.z * 0.19 - uTime * 0.92) * 0.06;
  wp.y += w;
  vXZ = wp.xz;
  vPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const WATER_FS = `precision highp float;
precision highp int;
in vec2 vXZ;
in vec3 vPos;
uniform sampler2D uHeightTex;
uniform float uGridSize;
uniform float uNight;
uniform float uTwilight;
uniform float uTime;
uniform float uWeather;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
out vec4 fragColor;

float wtNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
  float b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
  float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
  float d = fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

void main() {
  vec2 uv = clamp(vXZ / uGridSize, 0.0, 1.0);
  float elev = texture(uHeightTex, uv).r;
  if (elev > 0.160) discard;

  float shallow = smoothstep(0.015, 0.145, elev);
  vec3 deepCol = mix(vec3(0.078, 0.365, 0.568), vec3(0.04, 0.11, 0.24), uNight);
  vec3 reefCol = mix(vec3(0.220, 0.804, 0.725), vec3(0.09, 0.28, 0.38), uNight);
  deepCol = mix(deepCol, vec3(0.28, 0.34, 0.48), uTwilight * 0.38);
  vec3 col = mix(deepCol, reefCol, pow(shallow, 0.82));

  if (elev > 0.024) {
    float c1 = wtNoise(vXZ * 0.42 + vec2(uTime * 0.32, -uTime * 0.22));
    float c2 = wtNoise(vXZ * 0.58 - vec2(uTime * 0.26, uTime * 0.30));
    float caust = smoothstep(0.60, 0.86, 1.0 - abs(c1 - c2) * 2.2);
    col += mix(vec3(0.32, 0.62, 0.58), vec3(0.10, 0.22, 0.30), uNight) * caust * shallow * 0.36;
  }

  float nx = cos(vXZ.x * 0.48 + uTime * 1.4 + vXZ.y * 0.22) * 0.10;
  float nz = sin(vXZ.y * 0.52 - uTime * 1.25 + vXZ.x * 0.18) * 0.10;
  vec3 N = normalize(vec3(nx, 1.0, nz));
  vec3 V = normalize(uCamPos - vPos);
  vec3 H = normalize(normalize(uSunDir) + V);
  float spec = pow(max(dot(N, H), 0.0), 34.0);
  float glint = step(0.82, spec) * 0.62 + smoothstep(0.45, 0.85, spec) * 0.22;
  vec3 sunTint = mix(vec3(1.0, 0.96, 0.82), vec3(0.76, 0.86, 1.0), uNight);
  sunTint = mix(sunTint, vec3(1.0, 0.78, 0.52), uTwilight * 0.65);
  col += sunTint * glint * (1.0 - smoothstep(2.0, 3.2, uWeather) * 0.65);

  float r1 = smoothstep(0.118, 0.130, elev) * (1.0 - smoothstep(0.144, 0.156, elev));
  float waveBand = sin(elev * 145.0 - uTime * 2.5 + vXZ.x * 0.24 + vXZ.y * 0.20);
  float r2 = smoothstep(0.088, 0.118, elev) * smoothstep(0.35, 0.72, waveBand) * 0.70;
  float foam = clamp(r1 * 0.92 + r2, 0.0, 1.0);
  vec3 foamCol = mix(vec3(0.98, 0.99, 0.96), vec3(0.58, 0.68, 0.78), uNight);
  col = mix(col, foamCol, foam * 0.84);

  float d = length(vPos - uCamPos);
  float edgeDist = length(vXZ - vec2(uGridSize * 0.5));
  float rimFade = smoothstep(uGridSize * 0.5 + 120.0, uGridSize * 0.5 + 390.0, edgeDist);
  float fogAmt = max(clamp((d - 140.0) / 310.0, 0.0, 0.92), rimFade * 0.96);
  vec3 fogCol = mix(vec3(0.78, 0.92, 0.94), vec3(0.09, 0.17, 0.30), uNight);
  fogCol = mix(fogCol, vec3(0.96, 0.74, 0.52), uTwilight * 0.55);
  if (uWeather > 2.2) fogCol = mix(fogCol, mix(vec3(0.54, 0.64, 0.70), vec3(0.18, 0.22, 0.30), uNight), 0.52);
  col = mix(col, fogCol, fogAmt);

  // Opaque deep ocean hides 0..192 terrain mesh edge; outer skirt fades smoothly to sky
  float alpha = mix(1.0, 0.64, shallow) * (1.0 - rimFade);
  fragColor = vec4(col, alpha);
}`;

function hslColor(h, s, l) {
  const c = new THREE.Color();
  c.setHSL(((h % 1) + 1) % 1, s, l);
  return c;
}

export class DriftRenderer3D {
  constructor(glCanvas, hudCanvas) {
    this.glCanvas = glCanvas;
    this.hudCanvas = hudCanvas;
    this.hudCtx = hudCanvas.getContext('2d');
    this.atelier = new WatercolorSpriteAtelier();

    this.renderer = new THREE.WebGLRenderer({
      canvas: glCanvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2(0xc8ebe9, 0.0024);
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.4, 1150);
    this.mode = 'closeup'; // 'closeup' | 'overview'
    this.target = new THREE.Vector3(DRIFT_GRID * 0.5, 1.2, DRIFT_GRID * 0.5);
    this.desiredTarget = this.target.clone();
    this.yaw = 0.52;
    this.pitch = 0.30;
    this.distance = 11.8;
    this.desiredDistance = 11.8;
    this.desiredPitch = 0.30;
    this.followFocus = true;
    this.nearestFireDist = 999;

    this.raycaster = new THREE.Raycaster();
    this.ndc = new THREE.Vector2();
    this.ripples = [];
    this.bubbles = [];
    this.lastIslandPills = [];
    this.motes = [];
    for (let i = 0; i < 36; i++) {
      this.motes.push({
        x: Math.random(),
        y: Math.random(),
        sp: 0.012 + Math.random() * 0.022,
        ph: Math.random() * 6.28,
        sz: 1.6 + Math.random() * 2.2,
      });
    }
    this.rainSeeds = [];
    for (let i = 0; i < 64; i++) {
      const h = Math.abs(Math.sin((i + 1) * 12.9898) * 43758.5453) % 1;
      const h2 = Math.abs(Math.sin((i + 17) * 78.233) * 19731.123) % 1;
      const h3 = Math.abs(Math.sin((i + 43) * 39.425) * 28411.771) % 1;
      this.rainSeeds.push({ x: h, y: h2, spd: 0.78 + h3 * 0.55, len: 0.72 + h * 0.75 });
    }

    this.shadowDiscTex = this.atelier.makeShadowDiscTexture();
    this.flameTex = this.atelier.makeFlameTexture();
    this.smokeTex = this.atelier.makeSmokeTexture();
    this.paperTex = this.atelier.makeWatercolorPaperTexture();
    this.floraTexBySeason = new Map();
    this.activeFloraSeason = 0;
    this.wildlifeTex = [
      this.atelier.makeWildlifeTexture(0),
      this.atelier.makeWildlifeTexture(1),
      this.atelier.makeWildlifeTexture(2),
    ];

    this._initLightingAndSky();
    this._initTerrainAndOcean();
    this._initFloraPools();
    this._initEntityPools();
    this.resize();
  }

  _initLightingAndSky() {
    this.hemiLight = new THREE.HemisphereLight(0xe4f5fa, 0x6b8c66, 1.18);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff1d2, 1.85);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 260;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // 4 pooled flickering warm hearth lights near camera
    this.fireLights = [];
    for (let i = 0; i < 4; i++) {
      const pl = new THREE.PointLight(0xff9c44, 0, 14, 1.5);
      pl.castShadow = false;
      this.scene.add(pl);
      this.fireLights.push(pl);
    }

    // Painterly sky dome
    this.skyUniforms = {
      uNight: { value: 0 },
      uTwilight: { value: 0 },
      uWeather: { value: 0 },
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.55, 0.65, 0.35).normalize() },
    };
    const skyGeo = new THREE.SphereGeometry(900, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: SKY_VS,
      fragmentShader: SKY_FS,
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(this.skyMesh);
  }

  _initTerrainAndOcean() {
    const n = DRIFT_GRID;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * n * 3);
    const col = new Float32Array(n * n * 3);
    const uv = new Float32Array(n * n * 2);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const ci = y * n + x;
        pos[ci * 3] = x;
        pos[ci * 3 + 1] = -1.0;
        pos[ci * 3 + 2] = y;
        uv[ci * 2] = x / n;
        uv[ci * 2 + 1] = y / n;
      }
    }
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
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    this.terrainGeo = geo;

    const terMat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      map: this.paperTex,
    });
    this.terrainMesh = new THREE.Mesh(geo, terMat);
    this.terrainMesh.receiveShadow = true;
    this.terrainMesh.castShadow = false;
    this.scene.add(this.terrainMesh);

    this.heightData = new Uint8Array(n * n);
    this.heightTex = new THREE.DataTexture(this.heightData, n, n, THREE.RedFormat, THREE.UnsignedByteType);
    this.heightTex.magFilter = THREE.LinearFilter;
    this.heightTex.minFilter = THREE.LinearFilter;
    this.heightTex.wrapS = THREE.ClampToEdgeWrapping;
    this.heightTex.wrapT = THREE.ClampToEdgeWrapping;
    this.heightTex.needsUpdate = true;

    // Non-linear ocean skirt (-500..DRIFT_GRID+500)
    const axis = [-500, -330, -210, -135, -80];
    for (let i = 0; i <= 24; i++) axis.push(-36 + (i / 24) * (DRIFT_GRID + 72));
    axis.push(DRIFT_GRID + 80, DRIFT_GRID + 135, DRIFT_GRID + 210, DRIFT_GRID + 330, DRIFT_GRID + 500);
    const segs = axis.length - 1;
    const wPos = new Float32Array(segs * segs * 6 * 3);
    let wp = 0;
    for (let gz = 0; gz < segs; gz++) {
      const z0 = axis[gz], z1 = axis[gz + 1];
      for (let gx = 0; gx < segs; gx++) {
        const x0 = axis[gx], x1 = axis[gx + 1];
        wPos[wp++] = x0; wPos[wp++] = 0.05; wPos[wp++] = z0;
        wPos[wp++] = x0; wPos[wp++] = 0.05; wPos[wp++] = z1;
        wPos[wp++] = x1; wPos[wp++] = 0.05; wPos[wp++] = z0;
        wPos[wp++] = x1; wPos[wp++] = 0.05; wPos[wp++] = z0;
        wPos[wp++] = x0; wPos[wp++] = 0.05; wPos[wp++] = z1;
        wPos[wp++] = x1; wPos[wp++] = 0.05; wPos[wp++] = z1;
      }
    }
    const wGeo = new THREE.BufferGeometry();
    wGeo.setAttribute('position', new THREE.BufferAttribute(wPos, 3));
    this.waterUniforms = {
      uHeightTex: { value: this.heightTex },
      uGridSize: { value: DRIFT_GRID },
      uNight: { value: 0 },
      uTwilight: { value: 0 },
      uTime: { value: 0 },
      uWeather: { value: 0 },
      uCamPos: { value: new THREE.Vector3() },
      uSunDir: { value: new THREE.Vector3(0.55, 0.65, 0.35).normalize() },
    };
    const wMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: WATER_VS,
      fragmentShader: WATER_FS,
      uniforms: this.waterUniforms,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    this.waterMesh = new THREE.Mesh(wGeo, wMat);
    this.scene.add(this.waterMesh);
  }

  _getSeasonFloraTextures(season) {
    const s = (season === 3 || season === 4) ? season : 1;
    const hit = this.floraTexBySeason.get(s);
    if (hit) return hit;
    const pack = {
      grass: this.atelier.makeGrassTuftTexture(s),
      oak: this.atelier.makeTreeTexture(0, s),
      pine: this.atelier.makeTreeTexture(1, s),
      fruit: this.atelier.makeTreeTexture(2, s),
      shrub: this.atelier.makeTreeTexture(3, s),
    };
    this.floraTexBySeason.set(s, pack);
    return pack;
  }

  _applyDomeNormals(geo) {
    geo.computeBoundingBox();
    const pos = geo.attributes.position;
    const norm = geo.attributes.normal;
    const yMid = (geo.boundingBox.min.y + geo.boundingBox.max.y) * 0.5;
    const tLen = Math.hypot(0.95, 0.31);
    const bLen = Math.hypot(0.78, 0.62);
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) > yMid) {
        norm.setXYZ(i, 0, 0.95 / tLen, 0.31 / tLen);
      } else {
        norm.setXYZ(i, 0, 0.78 / bLen, 0.62 / bLen);
      }
    }
    norm.needsUpdate = true;
    return geo;
  }

  _makeCrossedVerticalGeo(width, height, yBase = 0) {
    const g1 = new THREE.PlaneGeometry(width, height);
    g1.translate(0, yBase + height * 0.5, 0);
    const g2 = g1.clone().rotateY(Math.PI * 0.5);
    const p1 = g1.attributes.position.array, p2 = g2.attributes.position.array;
    const n1 = g1.attributes.normal.array, n2 = g2.attributes.normal.array;
    const u1 = g1.attributes.uv.array, u2 = g2.attributes.uv.array;
    const pos = new Float32Array(p1.length + p2.length);
    pos.set(p1, 0); pos.set(p2, p1.length);
    const norm = new Float32Array(n1.length + n2.length);
    norm.set(n1, 0); norm.set(n2, n1.length);
    const uv = new Float32Array(u1.length + u2.length);
    uv.set(u1, 0); uv.set(u2, u1.length);
    const i1 = g1.index.array;
    const vOff = g1.attributes.position.count;
    const idx = new Uint16Array(i1.length * 2);
    idx.set(i1, 0);
    for (let i = 0; i < i1.length; i++) idx[i1.length + i] = i1[i] + vOff;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    g1.dispose(); g2.dispose();
    return geo;
  }

  _makeAlphaInstancedMesh(geo, map, count, castShadow = true, receiveShadow = true) {
    const mat = new THREE.MeshLambertMaterial({
      map,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    if (castShadow) {
      mesh.customDepthMaterial = new THREE.MeshDepthMaterial({
        depthPacking: THREE.RGBADepthPacking,
        map,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
      });
    }
    return mesh;
  }

  _applyFloraSeasonTextures(season) {
    const s = (season === 3 || season === 4) ? season : 1;
    if (this.activeFloraSeason === s) return;
    this.activeFloraSeason = s;
    const pack = this._getSeasonFloraTextures(s);
    const pairs = [
      [this.grassMesh, pack.grass],
      [this.oakTreeMesh, pack.oak],
      [this.pineTreeMesh, pack.pine],
      [this.fruitTreeMesh, pack.fruit],
      [this.shrubMesh, pack.shrub],
    ];
    for (const [mesh, tex] of pairs) {
      mesh.material.map = tex;
      mesh.material.needsUpdate = true;
      if (mesh.customDepthMaterial) {
        mesh.customDepthMaterial.map = tex;
        mesh.customDepthMaterial.needsUpdate = true;
      }
    }
  }

  _orientFloraBillboards(yaw) {
    if (Math.abs(yaw - this.lastFloraYaw) < 0.012) return;
    this.lastFloraYaw = yaw;
    const d = this.dummy;
    const groups = [
      [this.oakTreeMesh, this.floraBillboards.oak],
      [this.pineTreeMesh, this.floraBillboards.pine],
      [this.fruitTreeMesh, this.floraBillboards.fruit],
      [this.shrubMesh, this.floraBillboards.shrub],
    ];
    for (const [mesh, list] of groups) {
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        d.position.set(it.x, it.y, it.z);
        d.rotation.set(0, yaw, 0);
        d.scale.set(it.sx, it.sy, it.sz);
        d.updateMatrix();
        mesh.setMatrixAt(i, d.matrix);
      }
      mesh.count = list.length;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  _initFloraPools() {
    this.floraGroup = new THREE.Group();
    this.scene.add(this.floraGroup);

    const pack = this._getSeasonFloraTextures(1);
    this.activeFloraSeason = 1;

    // Single upright camera-facing watercolor billboards (no crossed '+' seams or cap slices)
    const treeCardGeo = this._applyDomeNormals(new THREE.PlaneGeometry(2.35, 2.55).translate(0, 1.22, 0));
    const shrubCardGeo = this._applyDomeNormals(new THREE.PlaneGeometry(1.12, 0.96).translate(0, 0.44, 0));
    const tuftGeo = this._applyDomeNormals(this._makeCrossedVerticalGeo(0.80, 0.48, -0.03));

    this.oakTreeMesh = this._makeAlphaInstancedMesh(treeCardGeo, pack.oak, 1400, true, true);
    this.pineTreeMesh = this._makeAlphaInstancedMesh(treeCardGeo, pack.pine, 1200, true, true);
    this.fruitTreeMesh = this._makeAlphaInstancedMesh(treeCardGeo, pack.fruit, 800, true, true);
    this.shrubMesh = this._makeAlphaInstancedMesh(shrubCardGeo, pack.shrub, 1000, true, true);
    this.grassMesh = this._makeAlphaInstancedMesh(tuftGeo, pack.grass, 5600, false, true);

    this.boulderMesh = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(0.42, 0),
      new THREE.MeshLambertMaterial({ color: 0xffffff }),
      450
    );
    this.boulderMesh.castShadow = true;
    this.boulderMesh.receiveShadow = true;

    this.floraGroup.add(
      this.oakTreeMesh,
      this.pineTreeMesh,
      this.fruitTreeMesh,
      this.shrubMesh,
      this.grassMesh,
      this.boulderMesh
    );

    this.floraBillboards = { oak: [], pine: [], fruit: [], shrub: [] };
    this.lastFloraYaw = Number.NaN;
    this.floraClearMask = new Uint8Array(DRIFT_GRID * DRIFT_GRID);
    this.dummy = new THREE.Object3D();
    this.tmpCol = new THREE.Color();
  }

  _initEntityPools() {
    this.structGroup = new THREE.Group();
    this.scene.add(this.structGroup);
    this.structNodes = [];
    this.structDataCache = [];

    this.flotsamGroup = new THREE.Group();
    this.scene.add(this.flotsamGroup);
    this.flotsamNodes = [];

    this.raftGroup = new THREE.Group();
    this.scene.add(this.raftGroup);
    this.raftNodes = [];

    // Soft focus ring on ground under active companion
    const haloGeo = new THREE.RingGeometry(0.46, 0.62, 28);
    haloGeo.rotateX(-Math.PI * 0.5);
    this.focusHalo = new THREE.Mesh(
      haloGeo,
      new THREE.MeshBasicMaterial({ color: 0xf7dca0, transparent: true, opacity: 0.52, depthWrite: false })
    );
    this.focusHalo.visible = false;
    this.scene.add(this.focusHalo);

    // Pooled HD-2D watercolor billboard castaways (separate R/L UV-mirrored geometries avoid negative scale!)
    this.agentGroup = new THREE.Group();
    this.scene.add(this.agentGroup);
    this.agentGeoR = this._applyDomeNormals(new THREE.PlaneGeometry(1.36, 1.36).translate(0, 0.64, 0));
    this.agentGeoL = this.agentGeoR.clone();
    const uvAttr = this.agentGeoL.attributes.uv;
    for (let i = 0; i < uvAttr.count; i++) {
      uvAttr.setX(i, 1.0 - uvAttr.getX(i));
    }
    uvAttr.needsUpdate = true;
    this._applyDomeNormals(this.agentGeoL);

    this.shadowGeo = new THREE.PlaneGeometry(0.84, 0.84);
    this.shadowGeo.rotateX(-Math.PI * 0.5);
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: this.shadowDiscTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.82,
    });
    this.agentNodes = [];
    this.agentHitCache = [];

    this.wildlifeGroup = new THREE.Group();
    this.scene.add(this.wildlifeGroup);
    this.wildlifeNodes = [];
  }

  _ensureStructNode(idx, kind) {
    let node = this.structNodes[idx];
    if (node && node.kind === kind) return node;
    if (node) {
      this.structGroup.remove(node.group);
    }
    const g = new THREE.Group();
    const parts = {};
    const shadow = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };

    if (kind === 1) {
      // Campfire: ring of stones + crossed logs + animated watercolor flame + smoke puffs
      const stoneMat = new THREE.MeshLambertMaterial({ color: 0x8d887b });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const st = shadow(new THREE.Mesh(new THREE.DodecahedronGeometry(0.14, 0), stoneMat));
        st.position.set(Math.cos(a) * 0.34, 0.08, Math.sin(a) * 0.34);
        st.scale.set(1.1, 0.65, 1.0);
        g.add(st);
      }
      const logMat = new THREE.MeshLambertMaterial({ color: 0x6b472b });
      for (let i = 0; i < 3; i++) {
        const l = shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.56, 5), logMat));
        l.position.set(0, 0.12, 0);
        l.rotation.z = Math.PI * 0.42;
        l.rotation.y = (i / 3) * Math.PI;
        g.add(l);
      }
      const flameMat = new THREE.MeshBasicMaterial({
        map: this.flameTex,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const flame = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.96), flameMat);
      flame.position.y = 0.48;
      g.add(flame);
      parts.flame = flame;

      const smokes = [];
      for (let s = 0; s < 3; s++) {
        const sm = new THREE.Mesh(
          new THREE.PlaneGeometry(0.58, 0.58),
          new THREE.MeshBasicMaterial({ map: this.smokeTex, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide })
        );
        g.add(sm);
        smokes.push(sm);
      }
      parts.smokes = smokes;
    } else if (kind === 2) {
      // Leaf bivouac A-frame shelter
      const woodMat = new THREE.MeshLambertMaterial({ color: 0x7a5637 });
      const thatchMat = new THREE.MeshLambertMaterial({ color: 0xc2a15e });
      const roof = shadow(new THREE.Mesh(new THREE.ConeGeometry(0.95, 0.98, 4), thatchMat));
      roof.position.y = 0.46;
      roof.rotation.y = Math.PI * 0.25;
      g.add(roof);
      const beam = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.48, 0.14), woodMat));
      beam.position.set(0, 0.24, 0.46);
      g.add(beam);
    } else if (kind === 3) {
      // Cozy timber & thatch cottage with warm glowing window
      const wall = shadow(new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.72, 1.06), new THREE.MeshLambertMaterial({ color: 0xefe2c6 })));
      wall.position.y = 0.36;
      g.add(wall);
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.46, 0.06), new THREE.MeshLambertMaterial({ color: 0x6f4a2e }));
      door.position.set(-0.22, 0.23, 0.53);
      g.add(door);
      const winMat = new THREE.MeshBasicMaterial({ color: 0xffd276 });
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.26, 0.07), winMat);
      win.position.set(0.28, 0.40, 0.53);
      g.add(win);
      parts.win = winMat;
      const roof = shadow(new THREE.Mesh(new THREE.ConeGeometry(1.06, 0.88, 4), new THREE.MeshLambertMaterial({ color: 0xd0954d })));
      roof.position.y = 1.06;
      roof.rotation.y = Math.PI * 0.25;
      g.add(roof);
      const beam = shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.90, 5), new THREE.MeshLambertMaterial({ color: 0x6c4c30 })));
      beam.rotation.z = Math.PI * 0.5;
      beam.position.y = 1.38;
      g.add(beam);
    } else if (kind === 4) {
      // Stilt storehouse
      const stiltMat = new THREE.MeshLambertMaterial({ color: 0x6f4d31 });
      for (const [sx, sz] of [[-0.4, -0.4], [0.4, -0.4], [-0.4, 0.4], [0.4, 0.4]]) {
        const p = shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.46, 5), stiltMat));
        p.position.set(sx, 0.23, sz);
        g.add(p);
      }
      const box = shadow(new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.64, 0.96), new THREE.MeshLambertMaterial({ color: 0xdac299 })));
      box.position.y = 0.72;
      g.add(box);
      const roof = shadow(new THREE.Mesh(new THREE.ConeGeometry(0.98, 0.78, 4), new THREE.MeshLambertMaterial({ color: 0xb98249 })));
      roof.position.y = 1.36;
      roof.rotation.y = Math.PI * 0.25;
      g.add(roof);
    } else {
      // Mossy stone cairn grave with small wildflower
      const sMat = new THREE.MeshLambertMaterial({ color: 0x9aa096 });
      const s1 = shadow(new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), sMat));
      s1.position.y = 0.16; s1.scale.set(1.15, 0.62, 1.0); g.add(s1);
      const s2 = shadow(new THREE.Mesh(new THREE.DodecahedronGeometry(0.21, 0), sMat));
      s2.position.y = 0.38; s2.scale.set(1.0, 0.7, 0.9); g.add(s2);
      const s3 = shadow(new THREE.Mesh(new THREE.DodecahedronGeometry(0.13, 0), new THREE.MeshLambertMaterial({ color: 0xb7bbb2 })));
      s3.position.y = 0.54; g.add(s3);
      const flower = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 6), new THREE.MeshBasicMaterial({ color: 0xfbe9a7 }));
      flower.position.set(0.22, 0.22, 0.18);
      g.add(flower);
    }

    node = { kind, group: g, parts };
    this.structNodes[idx] = node;
    this.structGroup.add(g);
    return node;
  }

  _ensureAgentNode(idx) {
    let node = this.agentNodes[idx];
    if (node) return node;
    const mat = new THREE.MeshLambertMaterial({
      alphaTest: 0.44,
      side: THREE.DoubleSide,
      transparent: false,
    });
    const depthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      alphaTest: 0.44,
    });
    const mesh = new THREE.Mesh(this.agentGeoR, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.customDepthMaterial = depthMat;
    this.agentGroup.add(mesh);

    const shadow = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    this.agentGroup.add(shadow);

    node = { mesh, mat, depthMat, shadow, texKey: '' };
    this.agentNodes[idx] = node;
    return node;
  }

  _ensureWildlifeNode(idx) {
    let node = this.wildlifeNodes[idx];
    if (node) return node;
    const mat = new THREE.MeshBasicMaterial({
      alphaTest: 0.40,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), mat);
    this.wildlifeGroup.add(mesh);
    node = { mesh, mat, kind: -1 };
    this.wildlifeNodes[idx] = node;
    return node;
  }

  _ensureFlotsamNode(idx) {
    let node = this.flotsamNodes[idx];
    if (node) return node;
    const g = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.16, 0.24), new THREE.MeshLambertMaterial({ color: 0x9b7247 }));
    box.castShadow = true; box.receiveShadow = true;
    g.add(box);
    this.flotsamGroup.add(g);
    node = { group: g, mesh: box };
    this.flotsamNodes[idx] = node;
    return node;
  }

  _ensureRaftNode(idx) {
    let node = this.raftNodes[idx];
    if (node) return node;
    const g = new THREE.Group();
    const deck = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.16, 1.5), new THREE.MeshLambertMaterial({ color: 0x8f6239 }));
    deck.castShadow = true; deck.receiveShadow = true;
    g.add(deck);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.55, 6), new THREE.MeshLambertMaterial({ color: 0x6b472b }));
    mast.position.set(0, 0.80, 0); mast.castShadow = true;
    g.add(mast);
    const sailMat = new THREE.MeshLambertMaterial({ color: 0xf7edd5, side: THREE.DoubleSide });
    const sail = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.95), sailMat);
    sail.position.set(0, 1.0, 0.12); sail.castShadow = true;
    g.add(sail);
    this.raftGroup.add(g);
    node = { group: g, sailMat };
    this.raftNodes[idx] = node;
    return node;
  }

  updateTerrain(tiles, islands, season = 1) {
    const n = DRIFT_GRID;
    const pos = this.terrainGeo.attributes.position.array;
    const col = this.terrainGeo.attributes.color.array;
    const tmp = this.tmpCol;

    // Gentle seasonal grass shift
    const autumn = season === 3 ? 1.0 : 0.0;
    const winter = season === 4 ? 1.0 : 0.0;

    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const ci = y * n + x;
        const tb = ci * TILE_STRIDE;
        const elev = tiles[tb];
        const iid = tiles[tb + 1];
        const fw = tiles[tb + 2];
        const scar = tiles[tb + 7];
        const arch = iid >= 0 && iid < 5 ? islands[iid * ISLAND_STRIDE + ISL_ARCH] : 0;
        const wy = elev <= 0.12 ? (elev - 0.12) * 10.0 : (elev - 0.12) * 11.5;

        pos[ci * 3 + 1] = wy;
        this.heightData[ci] = Math.max(0, Math.min(255, Math.floor(elev * 255)));

        const grain = 0.93 + 0.12 * (Math.sin(x * 0.37 + y * 0.29) * 0.5 + 0.5);
        let r = 0.24, g = 0.62, b = 0.32;
        if (elev < 0.14) {
          r = 0.22; g = 0.72; b = 0.67;
        } else if (elev < 0.21) {
          const t = (elev - 0.14) / 0.07;
          r = 0.85 + t * 0.10; g = 0.76 + t * 0.12; b = 0.56 + t * 0.15;
        } else if (elev < 0.30) {
          const t = (elev - 0.21) / 0.09;
          const gr = arch === 4 ? [0.64, 0.54, 0.31] : arch === 1 ? [0.36, 0.62, 0.38] : [0.33, 0.64, 0.31];
          r = 0.95 * (1 - t) + gr[0] * t;
          g = 0.88 * (1 - t) + gr[1] * t;
          b = 0.71 * (1 - t) + gr[2] * t;
        } else if (elev < 0.64) {
          if (arch === 4) { r = 0.64; g = 0.54; b = 0.31; }
          else if (arch === 1) { r = 0.38; g = 0.62; b = 0.38; }
          else if (arch === 2) { r = 0.32; g = 0.54; b = 0.29; }
          else { r = 0.29; g = 0.62; b = 0.30; }
          if (elev > 0.48) {
            const rt = (elev - 0.48) / 0.16;
            const rk = arch === 2 ? [0.36, 0.33, 0.36] : [0.72, 0.69, 0.60];
            r = r * (1 - rt) + rk[0] * rt;
            g = g * (1 - rt) + rk[1] * rt;
            b = b * (1 - rt) + rk[2] * rt;
          }
        } else {
          r = arch === 2 ? 0.32 : 0.78;
          g = arch === 2 ? 0.29 : 0.75;
          b = arch === 2 ? 0.34 : 0.68;
        }

        if (elev >= 0.22 && elev < 0.60) {
          if (autumn > 0) { r += 0.12; g -= 0.04; b -= 0.05; }
          if (winter > 0) { r = r * 0.75 + 0.18; g = g * 0.78 + 0.18; b = b * 0.82 + 0.20; }
        }
        if (elev >= 0.16 && fw > 0.94) {
          r = 0.24; g = 0.72; b = 0.76;
        } else if (elev >= 0.16 && fw > 0.84) {
          const mt = (fw - 0.84) / 0.10;
          r = r * (1 - mt * 0.45) + 0.22 * (mt * 0.45);
          g = g * (1 - mt * 0.45) + 0.58 * (mt * 0.45);
          b = b * (1 - mt * 0.45) + 0.44 * (mt * 0.45);
        } else if (elev >= 0.16 && fw > 0.42) {
          const wt = Math.min(0.24, (fw - 0.42) * 0.42);
          r = r * (1 - wt) + 0.25 * wt;
          g = g * (1 - wt) + 0.60 * wt;
          b = b * (1 - wt) + 0.28 * wt;
        }
        if (scar > 0.01) {
          const st = Math.min(0.68, scar * 0.7);
          r = r * (1 - st) + 0.26 * st;
          g = g * (1 - st) + 0.23 * st;
          b = b * (1 - st) + 0.25 * st;
        }

        tmp.setRGB(Math.min(1, r * grain), Math.min(1, g * grain), Math.min(1, b * grain));
        tmp.convertSRGBToLinear();
        col[ci * 3] = tmp.r;
        col[ci * 3 + 1] = tmp.g;
        col[ci * 3 + 2] = tmp.b;
      }
    }

    this.terrainGeo.attributes.position.needsUpdate = true;
    this.terrainGeo.attributes.color.needsUpdate = true;
    this.terrainGeo.computeVertexNormals();
    this.heightTex.needsUpdate = true;
  }

  updateFlora(tiles, season = 1, structs = null, structCount = 0) {
    this._applyFloraSeasonTextures(season);
    const n = DRIFT_GRID;
    const d = this.dummy;
    const c = this.tmpCol;
    const mask = this.floraClearMask;
    mask.fill(0);

    // Mark clearance zones around structures (bit 1: grass/boulder 1.3 tiles, bit 2: trees 4.0 tiles)
    if (structs && structCount > 0) {
      for (let i = 0; i < structCount; i++) {
        const o = i * STRUCT_STRIDE;
        const sx = structs[o + ST_X];
        const sy = structs[o + ST_Y];
        const x0 = Math.max(0, Math.floor(sx - 4));
        const x1 = Math.min(n - 1, Math.ceil(sx + 4));
        const y0 = Math.max(0, Math.floor(sy - 4));
        const y1 = Math.min(n - 1, Math.ceil(sy + 4));
        for (let gy = y0; gy <= y1; gy++) {
          const dy = gy - sy;
          for (let gx = x0; gx <= x1; gx++) {
            const dx = gx - sx;
            const d2 = dx * dx + dy * dy;
            if (d2 <= 16.0) { // 4.0^2
              const idx = gy * n + gx;
              mask[idx] |= 2;
              if (d2 <= 1.69) mask[idx] |= 1; // 1.3^2
            }
          }
        }
      }
    }

    // 1. Lush meadow grass & wildflower tufts (stride = 1, organic cluster ~55%)
    let gi = 0;
    const maxGrass = this.grassMesh.instanceMatrix.count;
    for (let y = 1; y < n - 1 && gi < maxGrass; y++) {
      for (let x = 1; x < n - 1 && gi < maxGrass; x++) {
        const ci = y * n + x;
        if ((mask[ci] & 1) !== 0) continue;
        const tb = ci * TILE_STRIDE;
        const elev = tiles[tb];
        if (elev < 0.21 || elev >= 0.52) continue;
        const fw = tiles[tb + 2];
        if (fw > 0.86) continue;
        const hSeed = (x * 73 + y * 139) % 97;
        const patch = Math.sin(x * 0.27 + y * 0.31) * 0.5 + 0.5;
        if (hSeed > 36 + patch * 38) continue;

        const wy = (elev - 0.12) * 11.5;
        const jx = ((x * 37 + y * 17) % 10 - 5) * 0.085;
        const jz = ((x * 13 + y * 29) % 10 - 5) * 0.085;
        const gs = 0.78 + ((hSeed % 11) / 10) * 0.52;
        d.position.set(x + jx, wy - 0.03, y + jz);
        d.rotation.set(0, hSeed * 0.73, 0);
        d.scale.set(gs, gs * (0.90 + fw * 0.22), gs);
        d.updateMatrix();
        this.grassMesh.setMatrixAt(gi, d.matrix);
        gi++;
      }
    }

    // 2. Hand-painted watercolor billboard trees, shrubs, and mossy boulders (natural stride = 3 groves)
    const oaks = [];
    const pines = [];
    const fruits = [];
    const shrubs = [];
    let bi = 0;
    const maxOak = this.oakTreeMesh.instanceMatrix.count;
    const maxPine = this.pineTreeMesh.instanceMatrix.count;
    const maxFruit = this.fruitTreeMesh.instanceMatrix.count;
    const maxShrub = this.shrubMesh.instanceMatrix.count;
    const maxBoulder = this.boulderMesh.instanceMatrix.count;

    for (let y = 2; y < n - 2; y += 3) {
      for (let x = 2; x < n - 2; x += 3) {
        const ci = y * n + x;
        const tb = ci * TILE_STRIDE;
        const elev = tiles[tb];
        if (elev < 0.165) continue;
        const fw = tiles[tb + 2];
        const fruit = tiles[tb + 3];
        const timber = tiles[tb + 4];
        const herb = tiles[tb + 5];
        const hSeed = (x * 73 + y * 139) % 97;
        const jx = (((x * 37 + y * 17) % 19) - 9) * 0.095;
        const jz = (((x * 13 + y * 29) % 19) - 9) * 0.095;

        const tx = Math.max(0, Math.min(n - 1, Math.round(x + jx)));
        const tz = Math.max(0, Math.min(n - 1, Math.round(y + jz)));
        const tci = tz * n + tx;
        const tElev = tiles[tci * TILE_STRIDE];
        if (tElev < 0.165) continue;
        const twy = (tElev - 0.12) * 11.5;

        if ((tElev < 0.21 && hSeed < 14) || (fw > 0.85 && hSeed < 28)) {
          if ((mask[tci] & 1) === 0 && bi < maxBoulder) {
            const rs = 0.62 + (hSeed % 5) * 0.14;
            d.position.set(x + jx, twy + 0.04, y + jz);
            d.rotation.set(0.18, hSeed * 0.5, 0.12);
            d.scale.set(rs * 1.25, rs * 0.72, rs);
            d.updateMatrix();
            this.boulderMesh.setMatrixAt(bi, d.matrix);
            const shade = 0.56 + (hSeed % 4) * 0.04;
            this.boulderMesh.setColorAt(bi, c.setRGB(shade, shade + 0.02, shade - 0.03));
            bi++;
          }
          continue;
        }
        if (tElev < 0.20 || (mask[tci] & 2) !== 0) continue;

        if (timber > 0.34) {
          // Open sunlit meadows gently while keeping higher slopes wooded
          if (tElev < 0.34 && hSeed % 3 === 1) continue;
          const sc = 0.88 + timber * 0.48;
          const isPine = tElev > 0.40 || (hSeed % 3 === 0);
          if (isPine && pines.length < maxPine) {
            pines.push({ x: x + jx, y: twy - 0.06, z: y + jz, sx: sc * 0.90, sy: sc * 1.12, sz: sc * 0.90 });
          } else if (oaks.length < maxOak) {
            oaks.push({ x: x + jx, y: twy - 0.06, z: y + jz, sx: sc * 1.08, sy: sc * 0.98, sz: sc * 1.08 });
          }
        } else if (fruit > 0.36 && fruits.length < maxFruit) {
          const sc = 0.84 + fruit * 0.38;
          fruits.push({ x: x + jx, y: twy - 0.06, z: y + jz, sx: sc * 0.94, sy: sc * 0.90, sz: sc * 0.94 });
        } else if (herb > 0.42 && shrubs.length < maxShrub) {
          const sc = 0.78 + herb * 0.42;
          shrubs.push({ x: x + jx, y: twy - 0.03, z: y + jz, sx: sc, sy: sc * 0.92, sz: sc });
        }
      }
    }

    this.floraBillboards = { oak: oaks, pine: pines, fruit: fruits, shrub: shrubs };
    this.lastFloraYaw = Number.NaN;
    this._orientFloraBillboards(this.yaw);

    this.grassMesh.count = gi;
    this.boulderMesh.count = bi;
    this.grassMesh.instanceMatrix.needsUpdate = true;
    this.boulderMesh.instanceMatrix.needsUpdate = true;
    if (this.boulderMesh.instanceColor) this.boulderMesh.instanceColor.needsUpdate = true;
  }

  setMode(mode) {
    this.mode = mode === 'overview' ? 'overview' : 'closeup';
    if (this.mode === 'overview') {
      this.followFocus = false;
      this.desiredTarget.set(DRIFT_GRID * 0.5, 0.8, DRIFT_GRID * 0.5);
      this.desiredDistance = 188.0;
      this.desiredPitch = 0.58;
    } else {
      this.followFocus = true;
      this.desiredDistance = 11.8;
      this.desiredPitch = 0.30;
    }
  }

  focusIsland(cx, cy) {
    this.mode = 'closeup';
    this.followFocus = false;
    this.desiredTarget.set(cx, 1.4, cy);
    this.desiredDistance = 32.0;
    this.desiredPitch = 0.44;
  }

  focusResident(distance = 11.8) {
    this.mode = 'closeup';
    this.followFocus = true;
    this.desiredDistance = distance;
    this.desiredPitch = 0.30;
  }

  addRipple(gx, gz, color) {
    this.ripples.push({ gx, gz, color, age: 0, maxAge: 2.4 });
  }

  addBubble(bubble) {
    // Keep only 1 calm moment visible at a time so speech bubbles never stack unreadably
    this.bubbles = [{ ...bubble, age: 0 }];
  }

  projectToScreen(wx, wy, wz) {
    const v = new THREE.Vector3(wx, wy, wz).project(this.camera);
    if (v.z < -1 || v.z > 1) return null;
    const w = this.glCanvas.clientWidth || window.innerWidth;
    const h = this.glCanvas.clientHeight || window.innerHeight;
    if (v.x < -1.1 || v.x > 1.1 || v.y < -1.1 || v.y > 1.1) return null;
    return [(v.x * 0.5 + 0.5) * w, (0.5 - v.y * 0.5) * h];
  }

  pickEntity(clientX, clientY) {
    const rect = this.glCanvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;

    // 1. Generous screen-space castaway hit check (foreground-first)
    let bestAg = null;
    let bestDist = this.mode === 'overview' ? 20 : 34;
    for (const a of this.agentHitCache) {
      const d = Math.hypot(px - a.sx, py - a.sy);
      if (d < bestDist) {
        bestDist = d;
        bestAg = a;
      }
    }
    if (bestAg) {
      return { kind: 'agent', id: bestAg.id, screenX: bestAg.sx, screenY: bestAg.sy };
    }

    // 2. Structure hit check (for legacy tooltip!)
    let bestSt = null;
    let bestStDist = 30;
    for (const st of this.structDataCache) {
      const d = Math.hypot(px - st.sx, py - st.sy);
      if (d < bestStDist) {
        bestStDist = d;
        bestSt = st;
      }
    }
    if (bestSt) {
      return { kind: 'struct', structData: bestSt, screenX: bestSt.sx, screenY: bestSt.sy };
    }

    // 3. Terrain / sea ground raycast
    this.ndc.set((px / rect.width) * 2 - 1, -(py / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hits = this.raycaster.intersectObject(this.terrainMesh);
    if (hits.length > 0) {
      return { kind: 'ground', wx: hits[0].point.x, wz: hits[0].point.z };
    }
    const seaHits = this.raycaster.intersectObject(this.waterMesh);
    if (seaHits.length > 0) {
      return { kind: 'ground', wx: seaHits[0].point.x, wz: seaHits[0].point.z };
    }
    return null;
  }

  hoverStructure(clientX, clientY) {
    if (this.mode === 'overview') return null;
    const rect = this.glCanvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    let best = null;
    let bestD = 26;
    for (const st of this.structDataCache) {
      const d = Math.hypot(px - st.sx, py - st.sy);
      if (d < bestD) { bestD = d; best = st; }
    }
    return best ? { structData: best, screenX: best.sx, screenY: best.sy } : null;
  }

  resize() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.hudCanvas.width = Math.floor(w * dpr);
    this.hudCanvas.height = Math.floor(h * dpr);
    this.hudCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  render(snapshot, timeSec, dtSec) {
    const {
      telemetry, structs, structCount, flotsam, flotsamCount,
      agents, agentCount, wildlife, wildlifeCount, rafts, raftCount, focus,
    } = snapshot;

    const night = Number(telemetry[T_NIGHT_FACTOR]) || 0;
    const weather = Math.round(Number(telemetry[T_WEATHER_KIND]) || 0);
    const hr = (Number(telemetry[T_DAY_SECONDS]) / 3600) % 24;
    const twilight = Math.max(0, 1 - Math.abs(hr - 18.0) / 1.8) + Math.max(0, 1 - Math.abs(hr - 6.0) / 1.6);
    const twClamped = Math.min(1, twilight);

    // Follow companion smoothly (slightly raised target frames sky, cumulus clouds, meadow & full body)
    if (this.followFocus && focus[F_ACTIVE] > 0.5) {
      this.desiredTarget.set(focus[F_FX], focus[F_WY] + 0.92, focus[F_FY]);
    }
    const camEase = Math.min(1, dtSec * 5.2);
    this.target.lerp(this.desiredTarget, camEase);
    this.distance += (this.desiredDistance - this.distance) * camEase;
    this.pitch += (this.desiredPitch - this.pitch) * camEase;

    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    this.camera.position.set(
      this.target.x + Math.sin(this.yaw) * cp * this.distance,
      this.target.y + sp * this.distance,
      this.target.z + Math.cos(this.yaw) * cp * this.distance
    );
    this.camera.lookAt(this.target);
    this._orientFloraBillboards(this.yaw);

    // Dynamic sun angle across the day
    const sunAng = ((hr - 6.0) / 12.0) * Math.PI;
    const sunDir = new THREE.Vector3(
      Math.cos(sunAng) * 0.72,
      Math.max(0.22, Math.sin(sunAng) * 0.85),
      0.38
    ).normalize();
    if (night > 0.6) sunDir.set(0.45, 0.75, -0.35).normalize();

    this.skyUniforms.uNight.value = night;
    this.skyUniforms.uTwilight.value = twClamped;
    this.skyUniforms.uWeather.value = weather;
    this.skyUniforms.uTime.value = timeSec;
    this.skyUniforms.uSunDir.value.copy(sunDir);

    this.waterUniforms.uNight.value = night;
    this.waterUniforms.uTwilight.value = twClamped;
    this.waterUniforms.uWeather.value = weather;
    this.waterUniforms.uTime.value = timeSec;
    this.waterUniforms.uSunDir.value.copy(sunDir);
    this.waterUniforms.uCamPos.value.copy(this.camera.position);

    // Dynamic shadow frustum hugs camera view for crisp close-up HD-2D shadows
    const halfBox = this.distance < 35 ? 28 : this.distance < 80 ? 60 : 128;
    const sc = this.sunLight.shadow.camera;
    if (Math.abs(sc.right - halfBox) > 2) {
      sc.left = -halfBox; sc.right = halfBox; sc.top = halfBox; sc.bottom = -halfBox;
      sc.updateProjectionMatrix();
    }
    this.sunLight.position.copy(this.target).addScaledVector(sunDir, 85);
    this.sunLight.target.position.copy(this.target);

    const stormDim = weather === 3 ? 0.52 : weather === 2 ? 0.72 : 1.0;
    this.sunLight.intensity = (night > 0.6 ? 0.55 : (1.85 - twClamped * 0.35)) * stormDim;
    this.sunLight.color.setRGB(
      night > 0.6 ? 0.58 : 1.0,
      night > 0.6 ? 0.70 : 0.94 - twClamped * 0.22,
      night > 0.6 ? 0.96 : 0.80 - twClamped * 0.34
    );
    this.hemiLight.intensity = (night > 0.6 ? 0.45 : 1.18) * (weather === 3 ? 0.75 : 1.0);
    this.fog.color.setRGB(
      night > 0.6 ? 0.08 : 0.78 + twClamped * 0.16,
      night > 0.6 ? 0.15 : 0.91 - twClamped * 0.18,
      night > 0.6 ? 0.26 : 0.92 - twClamped * 0.32
    );
    this.fog.density = weather === 1 ? 0.0080 : this.distance < 40 ? 0.0024 : 0.0014;

    // Gentle sway tint on meadow grass
    this.skyMesh.position.copy(this.camera.position);

    // Update structures & track nearest 4 lit campfires for warm hearth glow lights
    const litFires = [];
    this.structDataCache.length = 0;
    for (let i = 0; i < structCount; i++) {
      const o = i * STRUCT_STRIDE;
      const sx = structs[o + ST_X];
      const sy = structs[o + ST_Y];
      const wy = structs[o + ST_WY];
      const kind = Math.round(structs[o + ST_KIND]);
      const extra = structs[o + ST_EXTRA];
      const node = this._ensureStructNode(i, kind);
      node.group.visible = true;
      node.group.position.set(sx, wy, sy);

      if (kind === 1 && extra > 0.5) {
        const dCam = Math.hypot(sx - this.target.x, sy - this.target.z);
        litFires.push({ d: dCam, x: sx, y: wy + 0.85, z: sy, idx: i });
        if (node.parts.flame) {
          node.parts.flame.visible = true;
          node.parts.flame.lookAt(this.camera.position.x, wy + 0.48, this.camera.position.z);
          const flk = 0.88 + 0.18 * Math.sin(timeSec * 11.0 + i * 2.3);
          node.parts.flame.scale.set(flk, flk * (0.94 + 0.14 * Math.cos(timeSec * 14 + i)), 1);
        }
        if (node.parts.smokes) {
          for (let s = 0; s < node.parts.smokes.length; s++) {
            const sm = node.parts.smokes[s];
            sm.visible = true;
            const p = (timeSec * 0.28 + s * 0.33 + i * 0.17) % 1.0;
            sm.position.set(p * 0.8 + Math.sin(timeSec + s + i) * 0.14, 0.7 + p * 2.1, p * 0.3);
            sm.scale.setScalar(0.55 + p * 1.15);
            sm.material.opacity = (1 - p) * 0.48;
            sm.lookAt(this.camera.position);
          }
        }
      } else if (kind === 1) {
        if (node.parts.flame) node.parts.flame.visible = false;
        if (node.parts.smokes) node.parts.smokes.forEach((sm) => { sm.visible = false; });
      } else if (kind === 3 && node.parts.win) {
        const glow = 0.28 + night * 0.72;
        node.parts.win.color.setRGB(1.0 * glow, 0.78 * glow, 0.36 * glow);
      }

      if (this.mode !== 'overview') {
        const sp = this.projectToScreen(sx, wy + 0.6, sy);
        if (sp) {
          this.structDataCache.push({
            sx: sp[0], sy: sp[1],
            kind, extra,
            ownerSeed: structs[o + ST_OWNER_SEED] >>> 0,
            ownerMeta: Math.round(structs[o + ST_OWNER_META]),
            builtYear: Math.round(structs[o + ST_BUILT_YEAR]),
            ownerAge: structs[o + ST_OWNER_AGE],
          });
        }
      }
    }
    for (let i = structCount; i < this.structNodes.length; i++) {
      this.structNodes[i].group.visible = false;
    }

    litFires.sort((a, b) => a.d - b.d);
    this.nearestFireDist = litFires.length > 0 ? litFires[0].d : 999;
    for (let i = 0; i < 4; i++) {
      const pl = this.fireLights[i];
      if (i < litFires.length && litFires[i].d < 55) {
        const lf = litFires[i];
        pl.position.set(lf.x, lf.y, lf.z);
        pl.intensity = (2.8 + Math.sin(timeSec * 12 + lf.idx) * 0.55) * (0.45 + night * 0.75);
      } else {
        pl.intensity = 0;
      }
    }

    // Update flotsam
    for (let i = 0; i < flotsamCount; i++) {
      const o = i * FLOTSAM_STRIDE;
      const node = this._ensureFlotsamNode(i);
      node.group.visible = true;
      node.group.position.set(flotsam[o], flotsam[o + 2] + 0.08, flotsam[o + 1]);
      node.group.rotation.y = i * 0.9;
      const fk = Math.round(flotsam[o + 3]);
      node.mesh.material.color.setHex(fk === 1 ? 0x9b7247 : fk === 2 ? 0xe6c78d : fk === 3 ? 0x62c478 : 0xd96654);
    }
    for (let i = flotsamCount; i < this.flotsamNodes.length; i++) {
      this.flotsamNodes[i].group.visible = false;
    }

    // Update rafts
    for (let i = 0; i < raftCount; i++) {
      const o = i * RAFT_STRIDE;
      const node = this._ensureRaftNode(i);
      node.group.visible = true;
      const rx = rafts[o + 1], ry = rafts[o + 2], heading = rafts[o + 3], hue = rafts[o + 8], wph = rafts[o + 9];
      node.group.position.set(rx, 0.14 + Math.sin(timeSec * 2.8 + wph) * 0.08, ry);
      node.group.rotation.y = -heading + Math.PI * 0.5;
      node.sailMat.color.copy(hslColor(hue, 0.58, 0.70));
    }
    for (let i = raftCount; i < this.raftNodes.length; i++) {
      this.raftNodes[i].group.visible = false;
    }

    // Update HD-2D watercolor billboard castaways
    const focusId = Number(focus[F_ID]) || 0;
    this.focusHalo.visible = false;
    this.agentHitCache.length = 0;

    for (let i = 0; i < agentCount; i++) {
      const o = i * AGENT_STRIDE;
      const aid = Math.round(agents[o + AG_ID]);
      const fx = agents[o + AG_FX];
      const fy = agents[o + AG_FY];
      const wy = agents[o + AG_WY];
      const age = agents[o + AG_AGE];
      const sex = Math.round(agents[o + AG_SEX]);
      const stage = Math.round(agents[o + AG_STAGE]);
      const state = Math.round(agents[o + AG_STATE]);
      const health = Math.round(agents[o + AG_HEALTH]);
      const preg = agents[o + AG_PREG];
      const nameSeed = agents[o + AG_SEED] >>> 0;
      const walkPhase = agents[o + AG_WALK_PHASE];
      const dirX = agents[o + AG_DIR_X] >= 0 ? 1 : -1;
      const flags = Math.round(agents[o + AG_CARRY_FLAGS]);
      const gutTone = agents[o + AG_GUT];

      const spec = {
        nameSeed, sex, stage,
        isElder: age >= 50 || (flags & 8) !== 0,
        carryWood: (flags & 1) !== 0,
        carryHerb: (flags & 2) !== 0,
        carryFood: (flags & 4) !== 0,
        health,
        isPregnant: preg > 0.05,
        gutTone,
      };
      const node = this._ensureAgentNode(i);
      const tex = this.atelier.getCharacterTexture(spec);
      if (node.mat.map !== tex) {
        node.mat.map = tex;
        node.mat.needsUpdate = true;
        node.depthMat.map = tex;
        node.depthMat.needsUpdate = true;
      }

      // Select animation frame (0=idle, 1=walkA, 2=walkB, 3=rest/sit)
      const frame = state === 4 ? 3 : state === 0 ? ((Math.floor(walkPhase) % 2) + 1) : (Math.floor(walkPhase * 0.4) % 2 === 0 ? 0 : 1);
      // Offset cloned per mesh? Clone lightweight repeat/offset via shader uv transform or just per-individual cached texture
      tex.offset.set(frame * 0.25, 0);

      const sizeMul = stage === 0 ? 0.65 : stage === 1 ? 0.85 : stage === 2 ? 0.96 : 1.12;
      const bob = state === 0 ? Math.abs(Math.sin(walkPhase * 1.5)) * 0.05 : 0;
      const targetGeo = dirX >= 0 ? this.agentGeoR : this.agentGeoL;
      if (node.mesh.geometry !== targetGeo) node.mesh.geometry = targetGeo;
      node.mesh.visible = true;
      node.mesh.position.set(fx, wy + bob, fy);
      node.mesh.scale.setScalar(sizeMul);
      // Keep upright cylindrical billboard facing camera
      const dxC = this.camera.position.x - fx;
      const dzC = this.camera.position.z - fy;
      node.mesh.rotation.set(0, Math.atan2(dxC, dzC), 0);

      node.shadow.visible = true;
      node.shadow.position.set(fx, wy + 0.04, fy);
      node.shadow.scale.setScalar(sizeMul * 0.92);

      if (aid === focusId && this.mode !== 'overview') {
        this.focusHalo.visible = true;
        this.focusHalo.position.set(fx, wy + 0.05, fy);
      }

      const sp = this.projectToScreen(fx, wy + 0.6 * sizeMul, fy);
      if (sp) {
        this.agentHitCache.push({ id: aid, sx: sp[0], sy: sp[1] });
      }
    }
    for (let i = agentCount; i < this.agentNodes.length; i++) {
      this.agentNodes[i].mesh.visible = false;
      this.agentNodes[i].shadow.visible = false;
    }

    // Update wildlife & seabirds
    for (let i = 0; i < wildlifeCount; i++) {
      const o = i * WILDLIFE_STRIDE;
      const wx = wildlife[o], wy = wildlife[o + 1], wz = wildlife[o + 2], wk = Math.round(wildlife[o + 3]);
      const phase = wildlife[o + 5];
      const node = this._ensureWildlifeNode(i);
      node.mesh.visible = true;
      if (node.kind !== wk) {
        node.kind = wk;
        node.mat.map = this.wildlifeTex[wk] || this.wildlifeTex[0];
        node.mat.needsUpdate = true;
      }
      const flap = wk === 2 ? Math.sin(phase) * 0.25 : 0;
      const sc = wk === 2 ? 1.15 : wk === 1 ? 1.05 : 0.85;
      node.mesh.position.set(wx, wz + (wk === 2 ? flap : 0.42), wy);
      node.mesh.scale.set(sc, sc * (wk === 2 ? (0.85 + Math.abs(Math.cos(phase)) * 0.25) : 1), sc);
      node.mesh.lookAt(this.camera.position);
    }
    for (let i = wildlifeCount; i < this.wildlifeNodes.length; i++) {
      this.wildlifeNodes[i].mesh.visible = false;
    }

    this.renderer.render(this.scene, this.camera);
    this._renderOverlay(snapshot, timeSec, dtSec, night, weather);
  }

  _renderOverlay(snapshot, timeSec, dtSec, night, weather) {
    const ctx = this.hudCtx;
    const w = window.innerWidth;
    const h = window.innerHeight;
    ctx.clearRect(0, 0, w, h);

    // Subtle rain streaks / sunlit pollen motes / night fireflies
    if (weather === 2 || weather === 3) {
      const isStorm = weather === 3;
      ctx.strokeStyle = isStorm ? 'rgba(224, 242, 250, 0.34)' : 'rgba(218, 238, 246, 0.22)';
      ctx.lineWidth = isStorm ? 1.3 : 1.0;
      const drops = isStorm ? 60 : 32;
      ctx.beginPath();
      for (let i = 0; i < drops; i++) {
        const rs = this.rainSeeds[i];
        const px = ((rs.x * (w + 160) - timeSec * (isStorm ? 260 : 120) * rs.spd) % (w + 160) + (w + 160)) % (w + 160) - 80;
        const py = ((rs.y * (h + 100) + timeSec * (isStorm ? 720 : 420) * rs.spd) % (h + 100)) - 50;
        const l = (isStorm ? 24 : 15) * rs.len;
        ctx.moveTo(px, py);
        ctx.lineTo(px - l * 0.36, py + l);
      }
      ctx.stroke();
    } else if (night > 0.38) {
      for (let i = 0; i < 18; i++) {
        const m = this.motes[i];
        const px = ((m.x + Math.sin(timeSec * 0.4 + m.ph) * 0.03) % 1) * w;
        const py = ((m.y + Math.cos(timeSec * 0.35 + m.ph) * 0.03) % 1) * h;
        const pulse = (0.3 + 0.7 * Math.sin(timeSec * 3.1 + m.ph)) * night;
        ctx.fillStyle = `rgba(255, 246, 152, ${0.55 * pulse})`;
        ctx.beginPath();
        ctx.arc(px, py, m.sz, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      for (let i = 0; i < 18; i++) {
        const m = this.motes[i];
        const px = ((m.x + timeSec * m.sp * 0.6) % 1) * w;
        const py = ((m.y + Math.sin(timeSec * 0.6 + m.ph) * 0.025) % 1) * h;
        ctx.fillStyle = 'rgba(255, 250, 224, 0.28)';
        ctx.beginPath();
        ctx.arc(px, py, m.sz * 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Intervention ripples
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const rp = this.ripples[i];
      rp.age += dtSec;
      if (rp.age >= rp.maxAge) { this.ripples.splice(i, 1); continue; }
      const p = this.projectToScreen(rp.gx, 0.4, rp.gz);
      if (!p) continue;
      const frac = rp.age / rp.maxAge;
      ctx.save();
      ctx.globalAlpha = 1 - frac;
      ctx.strokeStyle = rp.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p[0], p[1], 10 + frac * 54, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Island labels ONLY in overview mode (keeps close-up storybook screen clean!)
    this.lastIslandPills.length = 0;
    if (this.mode === 'overview') {
      const { islands, islandCount } = snapshot;
      ctx.font = '600 12px "Hiragino Mincho ProN", "Yu Mincho", Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < islandCount; i++) {
        const o = i * ISLAND_STRIDE;
        const cx = islands[o + ISL_CX], cy = islands[o + ISL_CY];
        const arch = Math.round(islands[o + ISL_ARCH]);
        const alive = islands[o + ISL_ALIVE] > 0.5;
        const pop = Math.round(islands[o + ISL_POP]);
        const nm = islandDisplayName(islands[o + ISL_NAME_SEED] >>> 0, arch, i);
        const label = alive ? `${nm}（${pop}）` : `${nm}・無人`;
        const p = this.projectToScreen(cx, 5.2, cy);
        if (!p) continue;
        const tw = ctx.measureText(label).width + 20;
        const bx = p[0] - tw * 0.5, by = p[1] - 13;
        ctx.fillStyle = alive ? 'rgba(15, 32, 44, 0.68)' : 'rgba(28, 34, 38, 0.52)';
        ctx.strokeStyle = 'rgba(244, 214, 152, 0.42)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(bx, by, tw, 26, 13);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fbf6ea';
        ctx.fillText(label, p[0], p[1]);
        this.lastIslandPills.push({ x: bx, y: by, w: tw, h: 26, cx, cy });
      }
    }

    // Soft floating watercolor speech bubbles above castaways (age every frame; hidden in overview)
    const { agents, agentCount } = snapshot;
    const findScreenAnchor = (agentId) => {
      for (let k = 0; k < agentCount; k++) {
        const o = k * AGENT_STRIDE;
        if (Math.round(agents[o + AG_ID]) !== agentId) continue;
        return this.projectToScreen(agents[o + AG_FX], agents[o + AG_WY] + 1.82, agents[o + AG_FY]);
      }
      return null;
    };
    const drawBubbleAt = (p, txt, fade, overrideBy = null, withTail = true) => {
      if (!p || !txt) return;
      const short = txt.length > 26 ? txt.slice(0, 25) + '…' : txt;
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.font = '500 12px "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif';
      const tw = Math.min(280, ctx.measureText(short).width + 24);
      const bx = Math.max(12, Math.min(w - tw - 12, p[0] - tw * 0.5));
      const by = overrideBy !== null ? overrideBy : Math.max(54, p[1] - 34);
      const tx = Math.max(bx + 14, Math.min(bx + tw - 14, p[0]));

      ctx.shadowColor = 'rgba(28, 22, 16, 0.20)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = 'rgba(252, 246, 232, 0.92)';
      ctx.strokeStyle = 'rgba(92, 68, 52, 0.34)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(bx, by, tw, 28, 12);
      ctx.fill();
      ctx.stroke();

      // Subtle pointer tail on the lower bubble only
      if (withTail) {
        ctx.shadowColor = 'transparent';
        ctx.beginPath();
        ctx.moveTo(tx - 5, by + 27);
        ctx.lineTo(tx, by + 34);
        ctx.lineTo(tx + 5, by + 27);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(tx - 5, by + 27.5);
        ctx.lineTo(tx, by + 34);
        ctx.lineTo(tx + 5, by + 27.5);
        ctx.stroke();
      }

      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#33261f';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(short, bx + tw * 0.5, by + 14.5, tw - 16);
      ctx.restore();
    };

    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i];
      b.age += dtSec;
      if (b.age >= b.ttl) { this.bubbles.splice(i, 1); continue; }
      if (this.mode === 'overview') continue;
      const fade = b.age < 0.3 ? b.age / 0.3 : b.age > b.ttl - 0.7 ? (b.ttl - b.age) / 0.7 : 1;
      if (b.kind === 'direct') {
        const pA = findScreenAnchor(b.aId);
        const pB = findScreenAnchor(b.bId);
        const close = pA && pB && Math.abs(pA[0] - pB[0]) < 195 && Math.abs(pA[1] - pB[1]) < 46;
        if (close) {
          const topY = Math.min(pA[1], pB[1]);
          const byLower = Math.max(92, topY - 34);
          const byUpper = Math.max(52, byLower - 38);
          drawBubbleAt(pA, b.textA, fade, byUpper, false);
          drawBubbleAt(pB, b.textB, fade, byLower, true);
        } else {
          drawBubbleAt(pA, b.textA, fade, null, true);
          drawBubbleAt(pB, b.textB, fade, null, true);
        }
      } else {
        drawBubbleAt(findScreenAnchor(b.aId), b.text, fade, null, true);
      }
    }
  }
}
