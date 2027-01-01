// DRIFT v0.2 — Studio Ghibli Painterly WebGL2 GLSL ES 3.00 Shaders (zero dependencies)
// Every shader declares both precision highp float; and precision highp int;

export const DRIFT_SKY_VS = `#version 300 es
precision highp float;
precision highp int;
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.9999, 1.0);
}`;

export const DRIFT_SKY_FS = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
uniform float uNight;
uniform float uWeather;
uniform float uTime;
out vec4 fragColor;

float skyHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float skyNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(skyHash(i), skyHash(i + vec2(1.0, 0.0)), u.x),
    mix(skyHash(i + vec2(0.0, 1.0)), skyHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float skyFbm(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  for (int i = 0; i < 4; i++) {
    v += a * skyNoise(p);
    p *= 2.06;
    a *= 0.48;
  }
  return v;
}

void main() {
  float h = clamp(vUv.y, 0.0, 1.0);

  // Miyazaki cerulean zenith to warm pastel aqua horizon
  vec3 dayTop = vec3(0.18, 0.56, 0.88);
  vec3 dayMid = vec3(0.42, 0.78, 0.94);
  vec3 dayBot = vec3(0.84, 0.95, 0.93);
  vec3 colDay = mix(dayBot, dayMid, smoothstep(0.0, 0.46, h));
  colDay = mix(colDay, dayTop, smoothstep(0.38, 1.0, h));

  // Velvety indigo starry night
  vec3 nightTop = vec3(0.04, 0.08, 0.22);
  vec3 nightBot = vec3(0.11, 0.22, 0.38);
  vec3 colNight = mix(nightBot, nightTop, pow(h, 0.72));

  vec3 col = mix(colDay, colNight, uNight);

  // Warm apricot-gold twilight band
  float twilight = smoothstep(0.12, 0.50, uNight) * (1.0 - smoothstep(0.55, 0.94, uNight));
  vec3 duskBand = mix(vec3(0.99, 0.72, 0.44), vec3(0.86, 0.46, 0.42), smoothstep(0.0, 0.4, h));
  col = mix(col, duskBand, twilight * 0.72 * (1.0 - smoothstep(0.0, 0.65, h)));

  // Weather overcast / mist tint
  float storm = smoothstep(1.5, 3.2, uWeather);
  float fog = smoothstep(0.4, 1.4, uWeather) * (1.0 - smoothstep(1.6, 2.2, uWeather));
  col = mix(col, mix(vec3(0.58, 0.68, 0.74), vec3(0.18, 0.24, 0.32), uNight), storm * 0.55);
  col = mix(col, mix(vec3(0.86, 0.92, 0.92), vec3(0.24, 0.30, 0.38), uNight), fog * 0.42);

  // Luminous sun / moon disc & halo
  vec2 sunPos = vec2(0.70, mix(0.72, 0.80, uNight));
  float sd = length((vUv - sunPos) * vec2(1.65, 1.0));
  vec3 sunCol = mix(vec3(1.0, 0.97, 0.84), vec3(0.86, 0.92, 1.0), uNight);
  col += sunCol * exp(-sd * 10.0) * (1.0 - storm * 0.72) * 0.48;
  col = mix(col, mix(vec3(1.0, 0.99, 0.92), vec3(0.94, 0.97, 1.0), uNight), smoothstep(0.055, 0.032, sd) * (1.0 - storm * 0.8) * 0.78);

  // Layered billowing Ghibli cumulus clouds (入道雲) drifting in the sea breeze
  float bandMask = smoothstep(0.16, 0.34, h) * (1.0 - smoothstep(0.76, 0.97, h));
  if (bandMask > 0.01) {
    vec2 cuv = vec2(vUv.x * 3.8 + uTime * 0.0085, (vUv.y - 0.16) * 2.9);
    float n1 = skyFbm(cuv);
    float n2 = skyFbm(cuv * 2.1 + vec2(3.7, -1.2));
    float puff = n1 * 0.72 + n2 * 0.28;
    float cover = smoothstep(mix(0.49, 0.34, storm), mix(0.64, 0.50, storm), puff) * bandMask;
    // Sample slightly higher for crisp sunlit cloud tops & lavender-blue shadow bellies
    float nTop = skyFbm(cuv + vec2(0.05, 0.16));
    float topLit = smoothstep(0.42, 0.62, n1 - nTop + 0.52);

    vec3 cLitDay = vec3(1.0, 0.992, 0.957);   // #FFFDF4
    vec3 cShdDay = vec3(0.58, 0.714, 0.839);  // #94B6D6
    vec3 cLit = mix(cLitDay, vec3(0.40, 0.48, 0.64), uNight);
    vec3 cShd = mix(cShdDay, vec3(0.16, 0.22, 0.36), uNight);
    cLit = mix(cLit, vec3(1.0, 0.86, 0.70), twilight * 0.65);
    cShd = mix(cShd, vec3(0.64, 0.52, 0.66), twilight * 0.55);
    cLit = mix(cLit, mix(vec3(0.74, 0.78, 0.82), vec3(0.24, 0.28, 0.36), uNight), storm * 0.65);

    vec3 cloudCol = mix(cShd, cLit, smoothstep(0.32, 0.72, topLit));
    col = mix(col, cloudCol, cover * mix(0.90, 0.65, uNight));
  }

  // Soft twinkling stars at night
  if (uNight > 0.32 && h > 0.22) {
    vec2 g = floor(vUv * vec2(170.0, 96.0));
    float rnd = skyHash(g);
    if (rnd > 0.993) {
      float tw = 0.55 + 0.45 * sin(uTime * 2.2 + rnd * 94.0);
      col += vec3(0.96, 0.97, 1.0) * smoothstep(0.32, 0.82, uNight) * tw * 0.85;
    }
  }

  // Subtle warm watercolor grain
  col += (skyHash(gl_FragCoord.xy * 0.5) - 0.5) * 0.012;

  fragColor = vec4(col, 1.0);
}`;

export const DRIFT_TERRAIN_VS = `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;
layout(location = 2) in vec4 aAttr; // x=elev, y=freshwater, z=arch, w=scar
uniform mat4 uViewProj;
out vec3 vPos;
out vec3 vNorm;
out vec4 vAttr;
void main() {
  vPos = aPos;
  vNorm = aNorm;
  vAttr = aAttr;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

export const DRIFT_TERRAIN_FS = `#version 300 es
precision highp float;
precision highp int;
in vec3 vPos;
in vec3 vNorm;
in vec4 vAttr;
uniform vec3 uSunDir;
uniform float uNight;
uniform float uWeather;
uniform vec3 uCamPos;
uniform float uTime;
out vec4 fragColor;

float terHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float terNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(terHash(i), terHash(i + vec2(1.0, 0.0)), u.x),
    mix(terHash(i + vec2(0.0, 1.0)), terHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float terFbm(vec2 p) {
  return terNoise(p) * 0.55 + terNoise(p * 2.13 + vec2(4.2, 1.7)) * 0.30 + terNoise(p * 4.41) * 0.15;
}

void main() {
  float elev = vAttr.x;
  float fw = vAttr.y;
  float arch = vAttr.z;
  float scar = vAttr.w;

  // Painterly brushstroke / watercolor paper micro-texture
  float brush = terFbm(vPos.xz * 0.34);
  float brushFine = terNoise(vPos.xz * 1.45);
  float meadowWave = sin(vPos.x * 0.32 + vPos.z * 0.24 - uTime * 1.35 + brush * 3.0) * 0.5 + 0.5;

  // Vibrant Studio Ghibli coastal palettes
  vec3 seabed = vec3(0.21, 0.72, 0.68);
  vec3 wetSand = vec3(0.84, 0.74, 0.55);
  vec3 sand = vec3(0.953, 0.878, 0.706); // #F3E0B4 ivory-apricot beach

  vec3 grassBase = vec3(0.235, 0.549, 0.267);  // #3C8C44 jungle emerald
  vec3 grassSun = vec3(0.431, 0.753, 0.329);   // #6EC054 sunlit lime
  vec3 rockCol = vec3(0.74, 0.70, 0.61);

  if (arch > 0.5 && arch < 1.5) {
    // Reef limestone sage
    grassBase = vec3(0.361, 0.588, 0.353);
    grassSun = vec3(0.55, 0.75, 0.44);
    rockCol = vec3(0.784, 0.745, 0.643);
  } else if (arch > 1.5 && arch < 2.5) {
    // Volcanic fern moss & warm slate
    grassBase = vec3(0.290, 0.494, 0.275);
    grassSun = vec3(0.48, 0.68, 0.36);
    rockCol = vec3(0.345, 0.314, 0.361);
  } else if (arch > 2.5 && arch < 3.5) {
    // Tropical atoll lime
    grassBase = vec3(0.34, 0.64, 0.30);
    grassSun = vec3(0.52, 0.82, 0.39);
    rockCol = vec3(0.82, 0.78, 0.66);
  } else if (arch > 3.5) {
    // Barren golden-ochre windgrass
    grassBase = vec3(0.64, 0.53, 0.29);
    grassSun = vec3(0.78, 0.68, 0.38);
    rockCol = vec3(0.62, 0.55, 0.48);
  }

  vec3 land = mix(grassBase, grassSun, clamp(brush * 0.65 + meadowWave * 0.32, 0.0, 1.0));
  vec3 col;
  if (elev < 0.14) {
    col = mix(seabed, wetSand, smoothstep(0.03, 0.14, elev));
  } else if (elev < 0.22) {
    col = mix(wetSand, sand, smoothstep(0.14, 0.19, elev));
  } else if (elev < 0.31) {
    col = mix(sand, land, smoothstep(0.21 + (brush - 0.5) * 0.035, 0.30, elev));
  } else if (elev < 0.66) {
    col = mix(land, rockCol, smoothstep(0.46 + (brush - 0.5) * 0.08, 0.66, elev));
  } else {
    vec3 peakCol = arch > 1.5 && arch < 2.5 ? vec3(0.30, 0.27, 0.32) : mix(rockCol, vec3(0.88, 0.86, 0.80), 0.38);
    col = mix(rockCol, peakCol, smoothstep(0.66, 0.94, elev));
  }

  // Gentle brushstroke dapple
  col *= 0.94 + brushFine * 0.11;

  // Lush freshwater oasis & sparkling watercolor spring pool
  if (elev >= 0.16) {
    col = mix(col, vec3(0.24, 0.64, 0.46), clamp(fw - 0.36, 0.0, 1.0) * 0.32);
    if (fw > 0.74) {
      float ring = 0.5 + 0.5 * sin(fw * 65.0 - uTime * 3.0);
      vec3 springCol = mix(vec3(0.22, 0.78, 0.88), vec3(0.76, 0.96, 0.99), smoothstep(0.65, 0.95, ring) * 0.45);
      col = mix(col, springCol, smoothstep(0.74, 0.90, fw) * 0.92);
    }
  }

  // Volcanic ash scar (softened charcoal-plum)
  col = mix(col, vec3(0.26, 0.23, 0.26), scar * 0.68);

  // Soft 3-band Studio Ghibli cel-shading with cool teal shadow bounce & warm cream sunlight
  vec3 N = normalize(vNorm);
  float ndl = dot(N, normalize(uSunDir));
  float band1 = smoothstep(0.05, 0.22, ndl);
  float band2 = smoothstep(0.42, 0.62, ndl);
  float cel = mix(0.44, 0.78, band1);
  cel = mix(cel, 1.08, band2);

  vec3 shdTint = mix(vec3(0.306, 0.510, 0.627), vec3(0.14, 0.20, 0.34), uNight); // #4E82A0 cobalt-teal shadow
  vec3 sunTint = mix(vec3(1.0, 0.961, 0.847), vec3(0.50, 0.62, 0.86), uNight);    // #FFF5D8 cream-gold sunlight
  vec3 lit = col * mix(shdTint * 1.15, sunTint, clamp((cel - 0.32) / 0.78, 0.0, 1.0));

  // Subtle pastel-aqua atmospheric depth perspective
  float d = length(vPos - uCamPos);
  float fogAmt = clamp((d - 74.0) / 165.0, 0.0, 0.68);
  vec3 fogCol = mix(vec3(0.78, 0.92, 0.93), vec3(0.09, 0.17, 0.30), uNight);
  if (uWeather > 0.5 && uWeather < 1.5) fogAmt = clamp(fogAmt + 0.24, 0.0, 0.82);
  if (uWeather > 2.2) fogCol = mix(fogCol, mix(vec3(0.54, 0.64, 0.70), vec3(0.18, 0.22, 0.30), uNight), 0.52);

  fragColor = vec4(mix(lit, fogCol, fogAmt), 1.0);
}`;

export const DRIFT_WATER_VS = `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec2 aXZ;
uniform mat4 uViewProj;
uniform float uTime;
out vec2 vXZ;
out vec3 vPos;
void main() {
  float w = sin(aXZ.x * 0.22 + uTime * 1.10) * 0.09
          + cos(aXZ.y * 0.19 - uTime * 0.88) * 0.07
          + sin((aXZ.x + aXZ.y) * 0.14 + uTime * 0.65) * 0.04;
  vec3 p = vec3(aXZ.x, 0.03 + w, aXZ.y);
  vXZ = aXZ;
  vPos = p;
  gl_Position = uViewProj * vec4(p, 1.0);
}`;

export const DRIFT_WATER_FS = `#version 300 es
precision highp float;
precision highp int;
in vec2 vXZ;
in vec3 vPos;
uniform sampler2D uHeightTex;
uniform float uGridSize;
uniform float uNight;
uniform float uTime;
uniform float uWeather;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
out vec4 fragColor;

float watNoise(vec2 p) {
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
  if (elev > 0.158) discard;

  float shallow = smoothstep(0.015, 0.145, elev);
  vec3 deepCol = mix(vec3(0.078, 0.361, 0.573), vec3(0.04, 0.11, 0.24), uNight);  // #145C92 cerulean
  vec3 reefCol = mix(vec3(0.212, 0.816, 0.737), vec3(0.09, 0.28, 0.38), uNight);  // #36D0BC lagoon
  vec3 col = mix(deepCol, reefCol, pow(shallow, 0.82));

  // Animated underwater sun caustics across shallow shelves
  if (elev > 0.02) {
    float c1 = watNoise(vXZ * 0.42 + vec2(uTime * 0.32, -uTime * 0.22));
    float c2 = watNoise(vXZ * 0.58 - vec2(uTime * 0.26, uTime * 0.35));
    float caust = smoothstep(0.60, 0.88, 1.0 - abs(c1 - c2) * 2.2);
    col += mix(vec3(0.32, 0.62, 0.58), vec3(0.10, 0.22, 0.30), uNight) * caust * shallow * 0.34;
  }

  // Soft undulating ripples & anime sun sparkles
  float nx = cos(vXZ.x * 0.48 + uTime * 1.45 + vXZ.y * 0.22) * 0.11;
  float nz = sin(vXZ.y * 0.52 - uTime * 1.25 + vXZ.x * 0.18) * 0.11;
  vec3 N = normalize(vec3(nx, 1.0, nz));
  vec3 V = normalize(uCamPos - vPos);
  vec3 H = normalize(normalize(uSunDir) + V);
  float spec = pow(max(dot(N, H), 0.0), 34.0);
  float glint = step(0.82, spec) * 0.65 + smoothstep(0.45, 0.85, spec) * 0.22;
  col += mix(vec3(1.0, 0.98, 0.88), vec3(0.75, 0.86, 1.0), uNight) * glint * (1.0 - smoothstep(2.0, 3.2, uWeather) * 0.65);

  // Dual crisp white cel-shaded shoreline surf ribbons
  float ribbon1 = smoothstep(0.118, 0.130, elev) * (1.0 - smoothstep(0.144, 0.156, elev));
  float waveBand = sin(elev * 145.0 - uTime * 2.4 + watNoise(vXZ * 0.35) * 3.0);
  float ribbon2 = smoothstep(0.088, 0.118, elev) * smoothstep(0.35, 0.72, waveBand) * 0.72;
  float foam = clamp(ribbon1 * 0.92 + ribbon2, 0.0, 1.0);
  vec3 foamCol = mix(vec3(0.98, 0.99, 0.97), vec3(0.58, 0.68, 0.78), uNight);
  col = mix(col, foamCol, foam * 0.84);

  // Faint turquoise horizon blend
  float d = length(vPos - uCamPos);
  float fogAmt = clamp((d - 74.0) / 165.0, 0.0, 0.74);
  vec3 fogCol = mix(vec3(0.78, 0.92, 0.93), vec3(0.09, 0.17, 0.30), uNight);
  if (uWeather > 2.2) fogCol = mix(fogCol, mix(vec3(0.54, 0.64, 0.70), vec3(0.18, 0.22, 0.30), uNight), 0.52);
  col = mix(col, fogCol, fogAmt);

  float alpha = mix(0.88, 0.66, shallow * 0.62);
  fragColor = vec4(col, alpha);
}`;

export const DRIFT_INST_VS = `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;
layout(location = 2) in vec3 iOffset;
layout(location = 3) in vec3 iScale;
layout(location = 4) in vec4 iColor; // rgb + yaw in a
layout(location = 5) in vec2 iMeta;  // x = emissive, y = windSway
uniform mat4 uViewProj;
uniform float uTime;
out vec3 vNorm;
out vec3 vColor;
out vec3 vWorld;
out float vEmissive;
void main() {
  float c = cos(iColor.a);
  float s = sin(iColor.a);
  vec3 sp = aPos * iScale;
  float swayPhase = uTime * 2.1 + iOffset.x * 0.45 + iOffset.z * 0.37;
  float sway = iMeta.y * clamp(aPos.y + 0.1, 0.0, 1.2) * sin(swayPhase);
  sp.x += sway;
  sp.z += sway * 0.45;
  vec3 rp = vec3(sp.x * c - sp.z * s, sp.y, sp.x * s + sp.z * c);
  vec3 rn = vec3(aNorm.x * c - aNorm.z * s, aNorm.y, aNorm.x * s + aNorm.z * c);
  vec3 wp = iOffset + rp;
  vNorm = normalize(rn);
  vColor = iColor.rgb;
  vWorld = wp;
  vEmissive = iMeta.x;
  gl_Position = uViewProj * vec4(wp, 1.0);
}`;

export const DRIFT_INST_FS = `#version 300 es
precision highp float;
precision highp int;
in vec3 vNorm;
in vec3 vColor;
in vec3 vWorld;
in float vEmissive;
uniform vec3 uSunDir;
uniform float uNight;
uniform vec3 uCamPos;
out vec4 fragColor;
void main() {
  vec3 N = normalize(vNorm);
  vec3 V = normalize(uCamPos - vWorld);
  float ndl = dot(N, normalize(uSunDir));

  // Soft 3-step Studio Ghibli cel-shading
  float b1 = smoothstep(0.02, 0.24, ndl);
  float b2 = smoothstep(0.45, 0.68, ndl);
  float cel = mix(0.48, 0.80, b1);
  cel = mix(cel, 1.08, b2);

  vec3 shd = mix(vec3(0.36, 0.56, 0.70), vec3(0.18, 0.24, 0.38), uNight);
  vec3 sun = mix(vec3(1.0, 0.96, 0.85), vec3(0.54, 0.64, 0.88), uNight);
  vec3 lit = vColor * mix(shd * 1.10, sun, clamp((cel - 0.34) / 0.76, 0.0, 1.0));

  // Subtle warm sunlit Fresnel rim light
  float rim = pow(1.0 - max(dot(N, V), 0.0), 2.8);
  lit += mix(vec3(1.0, 0.96, 0.82), vec3(0.48, 0.62, 0.88), uNight) * rim * 0.16;

  // Per-instance emissive ONLY on campfire flames / warm hut windows / glowing flowers
  lit = mix(lit, vColor * (1.15 + vEmissive * 0.42), clamp(vEmissive, 0.0, 1.0));

  float d = length(vWorld - uCamPos);
  float fogAmt = clamp((d - 74.0) / 165.0, 0.0, 0.64);
  vec3 fogCol = mix(vec3(0.78, 0.92, 0.93), vec3(0.09, 0.17, 0.30), uNight);
  fragColor = vec4(mix(lit, fogCol, fogAmt), 1.0);
}`;
