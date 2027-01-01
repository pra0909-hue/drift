// DRIFT v0.1 — Pure WebGL2 GLSL Shaders (zero dependencies)

export const DRIFT_SKY_VS = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.9999, 1.0);
}`;

export const DRIFT_SKY_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform float uNight;
uniform float uWeather;
uniform float uTime;
out vec4 fragColor;
void main() {
  float h = clamp(vUv.y, 0.0, 1.0);
  vec3 dayTop = vec3(0.18, 0.48, 0.72);
  vec3 dayBot = vec3(0.72, 0.89, 0.94);
  vec3 nightTop = vec3(0.03, 0.06, 0.14);
  vec3 nightBot = vec3(0.08, 0.16, 0.28);
  vec3 dusk = vec3(0.92, 0.56, 0.36);

  vec3 colDay = mix(dayBot, dayTop, pow(h, 0.75));
  vec3 colNight = mix(nightBot, nightTop, pow(h, 0.75));
  vec3 col = mix(colDay, colNight, uNight);

  float twilight = smoothstep(0.15, 0.55, uNight) * (1.0 - smoothstep(0.55, 0.95, uNight));
  col = mix(col, dusk * (1.0 - h * 0.45), twilight * 0.65 * (1.0 - h));

  // Weather overcast / fog tint
  float storm = smoothstep(1.5, 3.2, uWeather);
  float fog = smoothstep(0.4, 1.4, uWeather) * (1.0 - smoothstep(1.6, 2.2, uWeather));
  col = mix(col, vec3(0.56, 0.64, 0.68) * (1.0 - 0.55 * uNight), storm * 0.58);
  col = mix(col, vec3(0.76, 0.82, 0.84) * (1.0 - 0.45 * uNight), fog * 0.42);

  // Subtle sun / moon glow
  vec2 sunPos = vec2(0.72, mix(0.68, 0.78, uNight));
  float sd = length((vUv - sunPos) * vec2(1.6, 1.0));
  vec3 sunCol = mix(vec3(1.0, 0.94, 0.78), vec3(0.78, 0.86, 1.0), uNight);
  col += sunCol * exp(-sd * 9.0) * (1.0 - storm * 0.7) * 0.45;

  // Soft stars at night
  if (uNight > 0.35 && h > 0.25) {
    vec2 g = floor(vUv * vec2(160.0, 90.0));
    float rnd = fract(sin(dot(g, vec2(127.1, 311.7))) * 43758.5453);
    if (rnd > 0.994) {
      float tw = 0.5 + 0.5 * sin(uTime * 2.1 + rnd * 90.0);
      col += vec3(0.9, 0.94, 1.0) * smoothstep(0.35, 0.85, uNight) * tw * 0.85;
    }
  }

  fragColor = vec4(col, 1.0);
}`;

export const DRIFT_TERRAIN_VS = `#version 300 es
precision highp float;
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
in vec3 vPos;
in vec3 vNorm;
in vec4 vAttr;
uniform vec3 uSunDir;
uniform float uNight;
uniform float uWeather;
uniform vec3 uCamPos;
uniform float uTime;
out vec4 fragColor;
void main() {
  float elev = vAttr.x;
  float fw = vAttr.y;
  float arch = vAttr.z;
  float scar = vAttr.w;

  // Biome base color
  vec3 sand = vec3(0.84, 0.77, 0.58);
  vec3 wetSand = vec3(0.68, 0.62, 0.46);
  vec3 grassJungle = vec3(0.24, 0.48, 0.22);
  vec3 grassReef = vec3(0.36, 0.50, 0.30);
  vec3 grassVolc = vec3(0.28, 0.44, 0.24);
  vec3 grassAtoll = vec3(0.42, 0.58, 0.34);
  vec3 grassBarren = vec3(0.56, 0.50, 0.31);
  vec3 basalt = vec3(0.28, 0.27, 0.29);
  vec3 rock = vec3(0.50, 0.49, 0.46);
  vec3 seabeds = vec3(0.14, 0.44, 0.48);

  vec3 land = grassJungle;
  if (arch > 0.5 && arch < 1.5) land = grassReef;
  else if (arch > 1.5 && arch < 2.5) land = grassVolc;
  else if (arch > 2.5 && arch < 3.5) land = grassAtoll;
  else if (arch > 3.5) land = grassBarren;

  vec3 col;
  if (elev < 0.14) {
    col = mix(seabeds, wetSand, smoothstep(0.02, 0.14, elev));
  } else if (elev < 0.23) {
    col = mix(wetSand, sand, smoothstep(0.14, 0.20, elev));
  } else if (elev < 0.33) {
    col = mix(sand, land, smoothstep(0.22, 0.33, elev));
  } else if (elev < 0.68) {
    col = mix(land, rock * 0.92, smoothstep(0.48, 0.68, elev));
  } else {
    col = mix(rock * 0.92, arch > 1.5 && arch < 2.5 ? basalt : vec3(0.60, 0.59, 0.56), smoothstep(0.68, 0.96, elev));
  }

  // Freshwater lushness & spring glimmer
  if (elev >= 0.16) {
    col = mix(col, vec3(0.16, 0.54, 0.42), clamp(fw - 0.38, 0.0, 1.0) * 0.35);
    if (fw > 0.78) {
      float sp = 0.5 + 0.5 * sin(uTime * 3.8 + vPos.x * 1.4 + vPos.z * 1.7);
      col = mix(col, vec3(0.28, 0.78, 0.94), smoothstep(0.78, 0.95, fw) * (0.65 + 0.25 * sp));
    }
  }

  // Volcanic ash scar
  col = mix(col, vec3(0.18, 0.16, 0.16), scar * 0.72);

  // Diffuse + ambient lighting
  vec3 N = normalize(vNorm);
  float diff = max(dot(N, normalize(uSunDir)), 0.0);
  vec3 amb = mix(vec3(0.36, 0.42, 0.48), vec3(0.12, 0.16, 0.26), uNight);
  vec3 sunCol = mix(vec3(1.0, 0.95, 0.86), vec3(0.45, 0.55, 0.78), uNight);
  vec3 lit = col * (amb + sunCol * diff * mix(0.85, 0.42, uNight));

  // Distance sea haze
  float d = length(vPos - uCamPos);
  float fogAmt = clamp((d - 68.0) / 145.0, 0.0, 0.78);
  vec3 fogCol = mix(vec3(0.66, 0.84, 0.90), vec3(0.07, 0.13, 0.22), uNight);
  if (uWeather > 0.5 && uWeather < 1.5) fogAmt = clamp(fogAmt + 0.26, 0.0, 0.86);
  if (uWeather > 2.2) fogCol = mix(fogCol, vec3(0.34, 0.40, 0.46), 0.5);

  fragColor = vec4(mix(lit, fogCol, fogAmt), 1.0);
}`;

export const DRIFT_WATER_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aXZ;
uniform mat4 uViewProj;
uniform float uTime;
out vec2 vXZ;
out vec3 vPos;
void main() {
  float w = sin(aXZ.x * 0.26 + uTime * 1.15) * 0.06
          + cos(aXZ.y * 0.22 - uTime * 0.92) * 0.05;
  vec3 p = vec3(aXZ.x, 0.02 + w, aXZ.y);
  vXZ = aXZ;
  vPos = p;
  gl_Position = uViewProj * vec4(p, 1.0);
}`;

export const DRIFT_WATER_FS = `#version 300 es
precision highp float;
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
void main() {
  vec2 uv = clamp(vXZ / uGridSize, 0.0, 1.0);
  float elev = texture(uHeightTex, uv).r;

  // Hide water completely inside solid high land
  if (elev > 0.155) discard;

  float shallow = smoothstep(0.015, 0.145, elev);
  vec3 deepCol = mix(vec3(0.05, 0.22, 0.36), vec3(0.02, 0.07, 0.14), uNight);
  vec3 reefCol = mix(vec3(0.14, 0.62, 0.66), vec3(0.06, 0.22, 0.28), uNight);
  vec3 col = mix(deepCol, reefCol, shallow * 0.88);

  // Moving surface ripples & specular glint
  float nx = cos(vXZ.x * 0.55 + uTime * 1.6 + vXZ.y * 0.25) * 0.10;
  float nz = sin(vXZ.y * 0.62 - uTime * 1.3 + vXZ.x * 0.18) * 0.10;
  vec3 N = normalize(vec3(nx, 1.0, nz));
  vec3 V = normalize(uCamPos - vPos);
  vec3 H = normalize(normalize(uSunDir) + V);
  float spec = pow(max(dot(N, H), 0.0), 42.0);
  col += mix(vec3(1.0, 0.96, 0.86), vec3(0.65, 0.78, 1.0), uNight) * spec * 0.45;

  // Animated shoreline foam
  float foamWave = 0.5 + 0.5 * sin(elev * 130.0 - uTime * 2.4 + sin(vXZ.x * 0.4));
  float foam = smoothstep(0.112, 0.142, elev) * (0.35 + 0.65 * foamWave);
  col = mix(col, mix(vec3(0.92, 0.97, 0.99), vec3(0.45, 0.54, 0.64), uNight), foam * 0.68);

  float d = length(vPos - uCamPos);
  float fogAmt = clamp((d - 68.0) / 145.0, 0.0, 0.82);
  vec3 fogCol = mix(vec3(0.66, 0.84, 0.90), vec3(0.07, 0.13, 0.22), uNight);
  if (uWeather > 2.2) fogCol = mix(fogCol, vec3(0.34, 0.40, 0.46), 0.5);
  col = mix(col, fogCol, fogAmt);

  float alpha = mix(0.86, 0.58, shallow * 0.65);
  fragColor = vec4(col, alpha);
}`;

export const DRIFT_INST_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;
layout(location = 2) in vec3 iOffset;
layout(location = 3) in vec3 iScale;
layout(location = 4) in vec4 iColor; // rgb + yaw in a
uniform mat4 uViewProj;
out vec3 vNorm;
out vec3 vColor;
out vec3 vWorld;
void main() {
  float c = cos(iColor.a);
  float s = sin(iColor.a);
  vec3 sp = aPos * iScale;
  vec3 rp = vec3(sp.x * c - sp.z * s, sp.y, sp.x * s + sp.z * c);
  vec3 rn = vec3(aNorm.x * c - aNorm.z * s, aNorm.y, aNorm.x * s + aNorm.z * c);
  vec3 wp = iOffset + rp;
  vNorm = normalize(rn);
  vColor = iColor.rgb;
  vWorld = wp;
  gl_Position = uViewProj * vec4(wp, 1.0);
}`;

export const DRIFT_INST_FS = `#version 300 es
precision highp float;
in vec3 vNorm;
in vec3 vColor;
in vec3 vWorld;
uniform vec3 uSunDir;
uniform float uNight;
uniform vec3 uCamPos;
uniform float uEmissive;
out vec4 fragColor;
void main() {
  float diff = max(dot(normalize(vNorm), normalize(uSunDir)), 0.0);
  vec3 amb = mix(vec3(0.42, 0.46, 0.50), vec3(0.16, 0.20, 0.30), uNight);
  vec3 lit = vColor * (amb + mix(vec3(0.98, 0.94, 0.86), vec3(0.46, 0.56, 0.80), uNight) * diff * 0.72);
  lit += vColor * uEmissive;
  float d = length(vWorld - uCamPos);
  float fogAmt = clamp((d - 68.0) / 145.0, 0.0, 0.72);
  vec3 fogCol = mix(vec3(0.66, 0.84, 0.90), vec3(0.07, 0.13, 0.22), uNight);
  fragColor = vec4(mix(lit, fogCol, fogAmt), 1.0);
}`;
