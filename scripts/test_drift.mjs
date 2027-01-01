// DRIFT v0.2 — Frontend Contract & Voice Verification Suite
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  FOCUS_LEN, TELEMETRY_LEN, OVERHEARD_LEN, ISLAND_STRIDE, RAFT_STRIDE,
  F_ACTIVE, F_ID, F_NAME_SEED, F_AGE, F_SEX, F_SATIETY, F_HYDRATION, F_WARMTH,
  F_GUT_TONE, F_ISL_POP, F_ISL_FIRES,
  O_VALID, O_TOPIC, O_A_ID, O_A_SEED, O_A_AGE, O_A_SEX, O_B_ID, O_B_SEED, O_B_AGE, O_B_SEX, O_RELATION,
} from '../web/js/protocol.js';
import { islandDisplayName, castawayName, formatChronicleLine } from '../web/js/naming.js';
import {
  DRIFT_TRIGGERS, driftVoiceProfile, driftCountKanji,
  generateDriftMonologue, generateDriftNeighborExchange,
  generateOfflineCastawayReply, DriftSpeechScheduler,
} from '../web/js/voice.js';

const FORBIDDEN = /IQ|知能指数|ギフテッド|cog_potential|6シグマ|偏差値|異才の匠|暴君|救世主|カリスマ|支配度|好感度|妊娠率/;

assert.equal(TELEMETRY_LEN, 36);
assert.equal(ISLAND_STRIDE, 18);
assert.equal(RAFT_STRIDE, 10);

// 1. Forbidden wording audit across web/
function walk(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walk(p));
    else if (/\.(js|html|css)$/.test(ent.name)) out.push(p);
  }
  return out;
}
for (const file of walk(path.resolve('web'))) {
  const src = fs.readFileSync(file, 'utf8');
  src.split('\n').forEach((ln, idx) => {
    assert.equal(FORBIDDEN.test(ln), false, `Forbidden term in ${file}:${idx + 1}: ${ln}`);
  });
}

// 2. Naming diversity
const islNames = new Set();
const peopleNames = new Set();
for (let i = 0; i < 40; i++) {
  islNames.add(islandDisplayName(i * 1337 + 17, i % 5, i % 5));
  peopleNames.add(castawayName(i * 7919 + 31, i % 2, i % 2 === 0 ? -0.5 : 0.5));
}
assert.ok(islNames.size >= 20);
assert.ok(peopleNames.size >= 25);

// 3. All 36 triggers × 8 age/sex profiles + child-safe kanji <= 14
assert.equal(DRIFT_TRIGGERS.length, 36, 'expected 36 triggers including 4 voyage triggers');
const profiles = [
  [3, 0, 'young_f'], [4, 1, 'young_m'],
  [10, 0, 'child_f'], [11, 1, 'child_m'],
  [24, 0, 'adult_f'], [26, 1, 'adult_m'],
  [60, 0, 'elder_f'], [62, 1, 'elder_m'],
];
const tel = new Float64Array(TELEMETRY_LEN);
for (const trig of DRIFT_TRIGGERS) {
  for (const [age, sex, expectedProf] of profiles) {
    assert.equal(driftVoiceProfile(age, sex), expectedProf);
    const foc = new Float64Array(FOCUS_LEN);
    foc[F_ACTIVE] = 1; foc[F_ID] = 1; foc[F_NAME_SEED] = 12345;
    foc[F_AGE] = age; foc[F_SEX] = sex;
    foc[F_SATIETY] = 0.7; foc[F_HYDRATION] = 0.7; foc[F_WARMTH] = 0.7;
    foc[F_ISL_POP] = 6; foc[F_ISL_FIRES] = 1;
    const out = generateDriftMonologue(foc, tel, trig, age + sex);
    assert.equal(out.trigger, trig);
    assert.ok(out.text.length >= 8 && !/undefined|NaN|\.\.\.\.|。。|ねね。|かよ。|だだ。|なな。|よよ。|かか。|ようなの。/.test(out.text), `bad monologue: ${out.text}`);
    assert.equal(FORBIDDEN.test(out.text), false);
    if (age < 15) {
      const kc = driftCountKanji(out.text);
      assert.ok(kc <= 14, `too many kanji (${kc}) for age ${age} on ${trig}: ${out.text}`);
    }
  }
}

// 4. Neighbor exchanges
for (let topic = 1; topic <= 12; topic++) {
  const ov = new Float64Array(OVERHEARD_LEN);
  ov[O_VALID] = 1; ov[O_TOPIC] = topic;
  ov[O_A_ID] = 1; ov[O_A_SEED] = 101; ov[O_A_AGE] = 9; ov[O_A_SEX] = 0;
  ov[O_B_ID] = 2; ov[O_B_SEED] = 202; ov[O_B_AGE] = 28; ov[O_B_SEX] = 1;
  ov[O_RELATION] = topic % 3;
  const ex = generateDriftNeighborExchange(ov, topic);
  assert.ok(ex.aText && ex.bText && ex.aName !== ex.bName);
  assert.ok(driftCountKanji(ex.aText) <= 14);
}

// 5. Continuity + voyage reply + no double tail + scheduler
const fTest = new Float64Array(FOCUS_LEN);
fTest[F_ACTIVE] = 1; fTest[F_ID] = 7; fTest[F_NAME_SEED] = 555; fTest[F_AGE] = 25; fTest[F_SEX] = 0;
fTest[F_SATIETY] = 0.65; fTest[F_HYDRATION] = 0.65; fTest[F_WARMTH] = 0.65; fTest[F_GUT_TONE] = 0.2;
const cont = generateOfflineCastawayReply('今の話は？', fTest, tel, { recentSelfSpeech: 'いい火種だ。' });
assert.ok(cont.reply.includes('いい火種だ'));
const nbCont = generateOfflineCastawayReply('今の話は？', fTest, tel, { recentNeighbor: '風がいいね。' });
assert.equal(/ねね。|かよ。/.test(nbCont.reply), false, `double tail in continuity reply: ${nbCont.reply}`);
tel[33] = 2; tel[34] = 1;
const voyRep = generateOfflineCastawayReply('筏で別の島へ行けそう？', fTest, tel, {});
assert.ok(voyRep.reply.includes('出会った'));
assert.equal(/ねね。|かよ。/.test(voyRep.reply), false, `double tail in voyage reply: ${voyRep.reply}`);

const sched = new DriftSpeechScheduler();
assert.equal(sched.canEmit(1000, false, '1-2-1'), true);
sched.markEmitted(1000, '1-2-1');
assert.equal(sched.canEmit(5000, false, '1-2-1'), false);
assert.equal(sched.canEmit(8000, true, '1-2-1'), true);
assert.equal(sched.canEmit(20000, false, '1-2-1'), false);
assert.equal(sched.canEmit(20000, false, '1-3-2'), true);

// 6. Chronicle formatters including v0.2 kinds 10..12
const mockIsl = [{ nameSeed: 42, archetype: 0 }, { nameSeed: 77, archetype: 3 }];
assert.ok(formatChronicleLine({ year: 8, islandId: 0, kind: 10, actorNameSeed: 9, extra: 1 }, mockIsl).includes('出航'));
assert.ok(formatChronicleLine({ year: 9, islandId: 1, kind: 11, actorNameSeed: 9, extra: 0 }, mockIsl).includes('初めて出会った'));
assert.ok(formatChronicleLine({ year: 15, islandId: 1, kind: 12, actorNameSeed: 9, extra: 0 }, mockIsl).includes('再び焚き火'));

// 7. GLSL ES 3.00 precision qualifier check
const shaderSrc = fs.readFileSync(path.resolve('web/js/shaders.js'), 'utf8');
const shaderBlocks = shaderSrc.match(/`#version 300 es[\s\S]*?`/g) || [];
assert.equal(shaderBlocks.length, 8, `expected 8 GLSL shaders, got ${shaderBlocks.length}`);
shaderBlocks.forEach((b, i) => {
  assert.ok(b.includes('precision highp float;'), `shader #${i} missing highp float`);
  assert.ok(b.includes('precision highp int;'), `shader #${i} missing highp int`);
});

console.log(`DRIFT v0.2.1 contract tests PASSED: ${islNames.size} island names, ${peopleNames.size} castaway names, ${DRIFT_TRIGGERS.length}x8 monologues, 12 neighbor topics, 8 GLSL shaders OK.`);
