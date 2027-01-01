// DRIFT v0.3 — Watercolor Storybook 2D Sprite Atelier
// Procedurally paints expressive, hand-inked Ghibli/picture-book 2D sprite sheets
// (4 frames: idle, walkA, walkB, action/rest) with warm sepia outlines and watercolor shading.

import * as THREE from 'three';

function hash32(x) {
  let h = (x >>> 0) || 1;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

const HAIR_COLORS = ['#3b2c25', '#5a3a26', '#2a2a33', '#7a5234', '#4d322b', '#66482b'];
const ELDER_HAIR = ['#d7d1c6', '#c2beb6', '#9d988f', '#e5e0d5'];
const SKIN_TONES = ['#f5d7be', '#ecc8aa', '#e2b793', '#f0cfb5'];
const TUNIC_COLORS = [
  '#4e8a7f', // coastal teal
  '#d27b5e', // terracotta coral
  '#e0b45c', // saffron ochre
  '#6a8cb5', // sea slate blue
  '#7d9c61', // sage moss
  '#b57282', // berry rose
  '#d9cfc0', // undyed linen
  '#8c7763', // warm bark
];
const SCARF_COLORS = ['#f4e6c9', '#d8664e', '#4c7ea8', '#86b57c', '#e6c064', '#c97b8d'];

function drawSoftEllipse(ctx, cx, cy, rx, ry, fill, stroke = null, lw = 2.0) {
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

function drawRoundedLimb(ctx, x1, y1, x2, y2, w, color, ink = '#3c2b23') {
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = ink;
  ctx.lineWidth = w + 3.2;
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.stroke();
}

function paintCharacterFrame(ctx, ox, frameIdx, spec) {
  const {
    nameSeed, sex, stage, isElder, carryWood, carryHerb, carryFood,
    health, isPregnant, gutTone,
  } = spec;
  const h = hash32(nameSeed);
  const ink = '#3b2a22';
  const skin = SKIN_TONES[(h >>> 2) % SKIN_TONES.length];
  const hair = isElder
    ? ELDER_HAIR[(h >>> 5) % ELDER_HAIR.length]
    : HAIR_COLORS[(h >>> 5) % HAIR_COLORS.length];
  const hairStyle = (h >>> 9) % 8;
  const tunic = TUNIC_COLORS[(h >>> 12) % TUNIC_COLORS.length];
  const scarf = SCARF_COLORS[(h >>> 16) % SCARF_COLORS.length];
  const isFemale = sex === 0;

  ctx.save();
  ctx.translate(ox + 64, 114);

  // Subtle watercolor ground anchor shadow inside frame
  ctx.fillStyle = 'rgba(42, 34, 28, 0.14)';
  ctx.beginPath();
  ctx.ellipse(0, 2, stage === 0 ? 13 : 19, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Pose offsets per frame: 0=idle, 1=walkA, 2=walkB, 3=action/sit
  const bob = frameIdx === 1 || frameIdx === 2 ? -3.0 : frameIdx === 3 ? 6.5 : 0;
  const legSwing = frameIdx === 1 ? 8 : frameIdx === 2 ? -8 : 0;
  const armSwing = frameIdx === 1 ? -7 : frameIdx === 2 ? 7 : frameIdx === 3 ? 5 : 0;
  const lean = isElder ? 2.5 : frameIdx === 3 ? 4.0 : 0;

  ctx.translate(lean, bob);

  // Infant swaddled bundle
  if (stage === 0) {
    drawSoftEllipse(ctx, 0, -14, 15, 11, scarf, ink, 2.2);
    drawSoftEllipse(ctx, 0, -18, 12, 8, '#faf2e1', 'rgba(90,65,48,0.22)', 1.2);
    drawSoftEllipse(ctx, 2, -26, 11, 10, skin, ink, 2.2);
    // tiny tuft of hair
    ctx.beginPath();
    ctx.arc(0, -34, 4, 0, Math.PI * 2);
    ctx.fillStyle = hair;
    ctx.fill();
    // sleepy eyes + rosy cheeks
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, -25, 1.5, 0.1, Math.PI - 0.1);
    ctx.arc(7, -25, 1.5, 0.1, Math.PI - 0.1);
    ctx.stroke();
    ctx.fillStyle = 'rgba(235, 140, 122, 0.45)';
    ctx.beginPath();
    ctx.ellipse(-2, -22, 2.6, 1.5, 0, 0, Math.PI * 2);
    ctx.ellipse(9, -22, 2.6, 1.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  // Age scaling proportions
  const sc = stage === 1 ? 0.66 : stage === 2 ? 0.84 : 1.0;
  const headR = stage === 1 ? 19.5 : stage === 2 ? 17.5 : 16.5;
  const torsoH = stage === 1 ? 24 : stage === 2 ? 31 : isElder ? 34 : 38;
  const legLen = stage === 1 ? 12 : stage === 2 ? 19 : 23;
  const torsoW = (isPregnant ? 19 : isFemale ? 15.5 : 16.5) * sc;
  const hipY = -legLen - (frameIdx === 3 ? 2 : 0);
  const shY = hipY - torsoH;
  const headY = shY - headR * 0.86;

  // Elder wooden walking staff (behind hand)
  if (isElder && frameIdx !== 3) {
    ctx.strokeStyle = ink;
    ctx.lineWidth = 4.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(22, 2);
    ctx.lineTo(17, shY - 12);
    ctx.stroke();
    ctx.strokeStyle = '#7d5a3b';
    ctx.lineWidth = 2.6;
    ctx.stroke();
  }

  // Back hair layer for long hairstyles
  if (hairStyle === 1 || hairStyle === 3 || hairStyle === 6) {
    ctx.fillStyle = hair;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.ellipse(-5, headY + 12, headR * 0.92, headR * 1.15, 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Legs (skip full extension when resting/sitting)
  const pantCol = '#5c4b3f';
  if (frameIdx === 3) {
    drawRoundedLimb(ctx, -4, hipY + 2, -10, -2, 7 * sc, pantCol, ink);
    drawRoundedLimb(ctx, 5, hipY + 2, 11, -2, 7 * sc, pantCol, ink);
  } else {
    drawRoundedLimb(ctx, -4, hipY, -4 - legSwing, -2, 6.8 * sc, pantCol, ink);
    drawRoundedLimb(ctx, 5, hipY, 5 + legSwing, -2, 6.8 * sc, pantCol, ink);
    // Warm leather sandals / boots
    drawSoftEllipse(ctx, -4 - legSwing + 2, -1, 5.2 * sc, 3.0 * sc, '#6e4c36', ink, 1.5);
    drawSoftEllipse(ctx, 5 + legSwing + 2, -1, 5.2 * sc, 3.0 * sc, '#6e4c36', ink, 1.5);
  }

  // Back arm
  drawRoundedLimb(ctx, -torsoW * 0.72, shY + 6, -torsoW * 0.9 - armSwing * 0.7, hipY - 2, 5.6 * sc, skin, ink);

  // Tunic / dress body with watercolor gradient + subtle shade
  ctx.beginPath();
  if (isFemale) {
    ctx.moveTo(-torsoW * 0.72, shY);
    ctx.quadraticCurveTo(-torsoW * 1.28, hipY + 4, -torsoW * 1.22, hipY + 8);
    ctx.lineTo(torsoW * 1.22, hipY + 8);
    ctx.quadraticCurveTo(torsoW * 1.28 + (isPregnant ? 6 : 0), hipY + 2, torsoW * 0.72, shY);
    ctx.closePath();
  } else {
    ctx.moveTo(-torsoW * 0.78, shY);
    ctx.quadraticCurveTo(-torsoW * 0.98, hipY - 2, -torsoW * 0.92, hipY + 3);
    ctx.lineTo(torsoW * 0.92, hipY + 3);
    ctx.quadraticCurveTo(torsoW * 0.98, hipY - 2, torsoW * 0.78, shY);
    ctx.closePath();
  }
  const tGrad = ctx.createLinearGradient(-torsoW, shY, torsoW, hipY + 8);
  tGrad.addColorStop(0, '#fff7e8');
  tGrad.addColorStop(0.18, tunic);
  tGrad.addColorStop(1, '#3b4a4e');
  ctx.fillStyle = tunic;
  ctx.fill();
  ctx.save();
  ctx.globalAlpha = 0.22;
  ctx.fillStyle = tGrad;
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Scarf / sash / shawl accent (gives distinct Ghibli folk costume silhouette)
  ctx.fillStyle = scarf;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.ellipse(0, shY + 3, torsoW * 0.85, 5.2 * sc, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  if ((h >>> 20) % 2 === 0) {
    // fluttering scarf tail
    ctx.beginPath();
    ctx.moveTo(-torsoW * 0.45, shY + 5);
    ctx.quadraticCurveTo(-torsoW * 1.15, shY + 13, -torsoW * 1.35 + (frameIdx === 1 ? -4 : 0), shY + 21);
    ctx.lineTo(-torsoW * 0.75, shY + 18);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  // Waist belt
  ctx.strokeStyle = '#4e3628';
  ctx.lineWidth = 2.8 * sc;
  ctx.beginPath();
  ctx.moveTo(-torsoW * 0.82, hipY - 5);
  ctx.lineTo(torsoW * 0.82 + (isPregnant ? 4 : 0), hipY - 5);
  ctx.stroke();

  // Front arm
  const fxHand = torsoW * 0.85 + armSwing * 0.7;
  const fyHand = frameIdx === 3 ? shY + 22 : hipY - 4;
  drawRoundedLimb(ctx, torsoW * 0.65, shY + 6, fxHand, fyHand, 5.6 * sc, skin, ink);

  // Visible carried items!
  if (carryWood) {
    ctx.save();
    ctx.translate(fxHand + 2, fyHand - 4);
    ctx.rotate(-0.35);
    for (let k = -1; k <= 1; k++) {
      ctx.fillStyle = k === 0 ? '#8c6239' : '#6e4a2b';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.4;
      ctx.fillRect(-10, k * 4.2, 20, 4.2);
      ctx.strokeRect(-10, k * 4.2, 20, 4.2);
    }
    ctx.restore();
  } else if (carryHerb) {
    ctx.save();
    ctx.translate(fxHand + 4, fyHand - 5);
    ctx.fillStyle = '#49a870';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.ellipse(0, -4, 4, 8, 0.35, 0, Math.PI * 2);
    ctx.ellipse(4, -2, 3.5, 6.5, -0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  } else if (carryFood) {
    drawSoftEllipse(ctx, fxHand + 4, fyHand - 3, 5.2, 4.6, '#eb6b4c', ink, 1.5);
  }

  // Head with warm watercolor highlight
  drawSoftEllipse(ctx, 1, headY, headR, headR * 0.94, skin, ink, 2.4);
  ctx.save();
  ctx.globalAlpha = 0.25;
  drawSoftEllipse(ctx, -headR * 0.26, headY - headR * 0.22, headR * 0.45, headR * 0.36, '#fff8ea');
  ctx.restore();

  // Rosy cheek (warmer / brighter if feverish)
  ctx.fillStyle = health === 2 ? 'rgba(235, 86, 72, 0.62)' : 'rgba(235, 145, 126, 0.38)';
  ctx.beginPath();
  ctx.ellipse(-2, headY + 4, 3.6, 2.1, 0, 0, Math.PI * 2);
  ctx.ellipse(10.5, headY + 4, 3.2, 1.9, 0, 0, Math.PI * 2);
  ctx.fill();

  // Expressive eyes & mouth
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.lineWidth = 1.9;
  if (frameIdx === 3 || health === 2) {
    // resting / feverish closed curved eyes
    ctx.beginPath();
    ctx.arc(0, headY + 0.5, 2.2, 0.15, Math.PI - 0.15);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(9, headY + 0.5, 2.2, 0.15, Math.PI - 0.15);
    ctx.stroke();
  } else {
    drawSoftEllipse(ctx, 0.5, headY - 0.5, 2.0, 2.5, ink);
    drawSoftEllipse(ctx, 9.2, headY - 0.5, 2.0, 2.5, ink);
    ctx.fillStyle = '#fff9ee';
    ctx.beginPath();
    ctx.arc(1.1, headY - 1.4, 0.85, 0, Math.PI * 2);
    ctx.arc(9.8, headY - 1.4, 0.85, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.beginPath();
  if (gutTone > 0.18 && health !== 2) {
    ctx.arc(5, headY + 4.8, 3.1, 0.2, Math.PI - 0.2);
  } else if (gutTone < -0.25 || health === 2) {
    ctx.arc(5, headY + 8.0, 2.8, Math.PI + 0.35, -0.35);
  } else {
    ctx.moveTo(2.8, headY + 6.2);
    ctx.lineTo(7.2, headY + 6.0);
  }
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Hair cap / distinct Ghibli hairstyle silhouettes
  ctx.fillStyle = hair;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(0.5, headY - 2.5, headR * 1.03, Math.PI * 0.94, Math.PI * 2.08);
  ctx.quadraticCurveTo(headR * 0.72, headY - headR * 0.22, headR * 0.30, headY - headR * 0.42);
  ctx.quadraticCurveTo(-headR * 0.12, headY - headR * 0.18, -headR * 0.45, headY - headR * 0.46);
  ctx.quadraticCurveTo(-headR * 0.90, headY - headR * 0.12, -headR * 1.0, headY + 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (hairStyle === 2 || hairStyle === 5) {
    // charming top bun / knot
    drawSoftEllipse(ctx, -4, headY - headR * 0.95, 6.2, 5.4, hair, ink, 2.0);
  } else if (hairStyle === 4) {
    // tousled ahoge leaf strand
    ctx.beginPath();
    ctx.moveTo(-2, headY - headR * 0.92);
    ctx.quadraticCurveTo(4, headY - headR * 1.48, 9, headY - headR * 1.24);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3.2;
    ctx.stroke();
    ctx.strokeStyle = hair;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  } else if (hairStyle === 7) {
    // woven straw/leaf bandana
    ctx.fillStyle = scarf;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(0.5, headY - headR * 0.45, headR * 1.04, 4.0, -0.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Sunlit top-left watercolor highlight on hair
  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = '#fff5dc';
  ctx.beginPath();
  ctx.ellipse(-headR * 0.35, headY - headR * 0.65, headR * 0.36, 3.0, -0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.restore();
}

export class WatercolorSpriteAtelier {
  constructor() {
    this.charCache = new Map();
    this.maxCache = 120;
  }

  getCharacterTexture(spec) {
    const key = [
      spec.nameSeed, spec.sex, spec.stage,
      spec.isElder ? 1 : 0,
      spec.carryWood ? 1 : 0,
      spec.carryHerb ? 1 : 0,
      spec.carryFood ? 1 : 0,
      spec.health === 2 ? 1 : 0,
      spec.isPregnant ? 1 : 0,
      spec.gutTone > 0.18 ? 1 : spec.gutTone < -0.25 ? -1 : 0,
    ].join('_');

    const hit = this.charCache.get(key);
    if (hit) {
      // LRU bump
      this.charCache.delete(key);
      this.charCache.set(key, hit);
      return hit;
    }

    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 128;
    const ctx = cv.getContext('2d');
    for (let f = 0; f < 4; f++) {
      paintCharacterFrame(ctx, f * 128, f, spec);
    }

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.repeat.set(0.25, 1.0);
    tex.needsUpdate = true;

    this.charCache.set(key, tex);
    if (this.charCache.size > this.maxCache) {
      const oldestKey = this.charCache.keys().next().value;
      const oldest = this.charCache.get(oldestKey);
      if (oldest) oldest.dispose();
      this.charCache.delete(oldestKey);
    }
    return tex;
  }

  makeWatercolorPaperTexture() {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 256;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#f4f0e6';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 650; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const r = 4 + Math.random() * 14;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,252,240,0.22)' : 'rgba(130,150,138,0.08)';
      ctx.beginPath();
      ctx.ellipse(x, y, r * 1.4, r * 0.75, Math.random() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(14, 14);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  makeGrassTuftTexture() {
    const cv = document.createElement('canvas');
    cv.width = 128;
    cv.height = 128;
    const ctx = cv.getContext('2d');
    const ink = 'rgba(34, 62, 34, 0.42)';
    const blades = [
      [26, 126, 16, 62, '#4e8a43'],
      [44, 126, 38, 42, '#62a44c'],
      [60, 126, 56, 32, '#73b856'],
      [74, 126, 82, 46, '#5c9d49'],
      [92, 126, 108, 66, '#48823e'],
      [52, 126, 70, 56, '#84c45c'],
    ];
    for (const [bx, by, tx, ty, col] of blades) {
      ctx.beginPath();
      ctx.moveTo(bx - 7, by);
      ctx.quadraticCurveTo((bx + tx) * 0.5 - 3, (by + ty) * 0.5, tx, ty);
      ctx.quadraticCurveTo((bx + tx) * 0.5 + 4, (by + ty) * 0.5, bx + 7, by);
      ctx.closePath();
      ctx.fillStyle = col;
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    // tiny storybook wildflowers
    const flowers = [[40, 50, '#fff7dc'], [83, 56, '#ffd27f'], [62, 38, '#f9e4a0']];
    for (const [fx, fy, fc] of flowers) {
      ctx.fillStyle = fc;
      ctx.beginPath();
      ctx.arc(fx, fy, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d98f46';
      ctx.beginPath();
      ctx.arc(fx, fy, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  makeShadowDiscTexture() {
    const cv = document.createElement('canvas');
    cv.width = 64;
    cv.height = 64;
    const ctx = cv.getContext('2d');
    const gr = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
    gr.addColorStop(0, 'rgba(22, 34, 42, 0.42)');
    gr.addColorStop(0.65, 'rgba(22, 34, 42, 0.16)');
    gr.addColorStop(1, 'rgba(22, 34, 42, 0)');
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(cv);
  }

  makeFlameTexture() {
    const cv = document.createElement('canvas');
    cv.width = 128;
    cv.height = 128;
    const ctx = cv.getContext('2d');
    const gOuter = ctx.createRadialGradient(64, 92, 8, 64, 70, 52);
    gOuter.addColorStop(0, 'rgba(255, 240, 175, 0.98)');
    gOuter.addColorStop(0.45, 'rgba(255, 146, 54, 0.92)');
    gOuter.addColorStop(0.82, 'rgba(224, 72, 32, 0.46)');
    gOuter.addColorStop(1, 'rgba(224, 72, 32, 0)');
    ctx.fillStyle = gOuter;
    ctx.beginPath();
    ctx.moveTo(26, 114);
    ctx.quadraticCurveTo(22, 62, 64, 14);
    ctx.quadraticCurveTo(106, 62, 102, 114);
    ctx.quadraticCurveTo(64, 126, 26, 114);
    ctx.fill();
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  makeSmokeTexture() {
    const cv = document.createElement('canvas');
    cv.width = 64;
    cv.height = 64;
    const ctx = cv.getContext('2d');
    const gr = ctx.createRadialGradient(32, 32, 3, 32, 32, 30);
    gr.addColorStop(0, 'rgba(248, 244, 236, 0.56)');
    gr.addColorStop(0.6, 'rgba(232, 228, 222, 0.25)');
    gr.addColorStop(1, 'rgba(232, 228, 222, 0)');
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  makeWildlifeTexture(kind) {
    // 0 = island deer/rabbit prey, 1 = dark forest boar/beast, 2 = white seabird
    const cv = document.createElement('canvas');
    cv.width = 128;
    cv.height = 128;
    const ctx = cv.getContext('2d');
    const ink = '#3b2a22';
    ctx.translate(64, 104);
    if (kind === 0) {
      // cream-fawn gentle island deer
      ctx.fillStyle = '#c89b6e';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.4;
      drawRoundedLimb(ctx, -14, -14, -16, 2, 5, '#8c6443', ink);
      drawRoundedLimb(ctx, 12, -14, 14, 2, 5, '#8c6443', ink);
      drawSoftEllipse(ctx, 0, -24, 22, 13, '#d7ac7f', ink, 2.4);
      ctx.fillStyle = '#faf0df';
      ctx.beginPath();
      ctx.arc(-6, -27, 2.6, 0, Math.PI * 2);
      ctx.arc(3, -24, 2.2, 0, Math.PI * 2);
      ctx.arc(-20, -28, 4.2, 0, Math.PI * 2);
      ctx.fill();
      drawRoundedLimb(ctx, 12, -30, 18, -46, 8, '#d7ac7f', ink);
      drawSoftEllipse(ctx, 24, -48, 10, 7, '#d7ac7f', ink, 2.2);
      drawSoftEllipse(ctx, 27, -49, 2, 2, ink);
      ctx.beginPath();
      ctx.moveTo(16, -54); ctx.lineTo(13, -64);
      ctx.moveTo(19, -54); ctx.lineTo(24, -63);
      ctx.strokeStyle = ink; ctx.lineWidth = 2.2; ctx.stroke();
    } else if (kind === 1) {
      // mossy dark wild boar/forest shadow beast
      drawRoundedLimb(ctx, -14, -12, -16, 2, 6, '#362e32', ink);
      drawRoundedLimb(ctx, 12, -12, 15, 2, 6, '#362e32', ink);
      drawSoftEllipse(ctx, 0, -24, 26, 17, '#4c4146', ink, 2.6);
      drawSoftEllipse(ctx, 22, -26, 11, 10, '#4c4146', ink, 2.4);
      ctx.fillStyle = '#f2ead9';
      ctx.beginPath();
      ctx.moveTo(28, -22); ctx.lineTo(36, -28); ctx.lineTo(30, -18);
      ctx.fill();
      drawSoftEllipse(ctx, 24, -29, 2.2, 2.2, '#ffda78');
    } else {
      // sunlit white seabird
      ctx.translate(0, -40);
      ctx.fillStyle = '#fffdf7';
      ctx.strokeStyle = '#5d6b75';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-42, -12);
      ctx.quadraticCurveTo(-18, -32, 0, -2);
      ctx.quadraticCurveTo(18, -32, 42, -12);
      ctx.quadraticCurveTo(16, -8, 0, 8);
      ctx.quadraticCurveTo(-16, -8, -42, -12);
      ctx.fill();
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  dispose() {
    for (const tex of this.charCache.values()) tex.dispose();
    this.charCache.clear();
  }
}
