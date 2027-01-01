// DRIFT v0.1 — Frontend Contract & Voice Verification Suite
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  FOCUS_LEN, TELEMETRY_LEN, OVERHEARD_LEN,
  F_ACTIVE, F_ID, F_NAME_SEED, F_AGE, F_SEX, F_SATIETY, F_HYDRATION, F_WARMTH,
  F_GUT_TONE, F_ISL_POP, F_ISL_FIRES, F_EVENTS,
  O_VALID, O_TOPIC, O_A_ID, O_A_SEED, O_A_AGE, O_A_SEX, O_B_ID, O_B_SEED, O_B_AGE, O_B_SEX, O_RELATION,
} from '../web/js/protocol.js';
import { islandDisplayName, castawayName, formatChronicleLine } from '../web/js/naming.js';
import {
  DRIFT_TRIGGERS, driftVoiceProfile, driftCountKanji,
  generateDriftMonologue, generateDriftNeighborExchange,
  generateOfflineCastawayReply, DriftSpeechScheduler,
} from '../web/js/voice.js';

const FORBIDDEN = /IQ|知能指数|ギフテッド|cog_potential|6シグマ|偏差値|異才の匠|暴君|救世主|カリスマ|支配度|好感度|妊娠率/;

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
  const lines = src.split('\n');
  lines.forEach((ln, idx) => {
    // Allow explicit explanatory comment in naming.js/voice.js only if no forbidden literals
    assert.equal(FORBIDDEN.test(ln), false, `Forbidden term in ${file}:${idx + 1}: ${ln}`);
  });
}

// 2. Naming diversity across seeds
const islNames = new Set();
const peopleNames = new Set();
for (let i = 0; i < 40; i++) {
  islNames.add(islandDisplayName(i * 1337 + 17, i % 5, i % 5));
  peopleNames.add(castawayName(i * 7919 + 31, i % 2, i % 2 === 0 ? -0.5 : 0.5));
}
assert.ok(islNames.size >= 20, `expected diverse island names, got ${islNames.size}`);
assert.ok(peopleNames.size >= 25, `expected diverse castaway names, got ${peopleNames.size}`);

// 3. All 32 triggers × 8 age/sex profiles + child-safe kanji <= 14 + zero broken joins
assert.equal(DRIFT_TRIGGERS.length, 32, 'expected exactly 32 survival monologue triggers');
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
    foc[F_ACTIVE] = 1;
    foc[F_ID] = 1;
    foc[F_NAME_SEED] = 12345;
    foc[F_AGE] = age;
    foc[F_SEX] = sex;
    foc[F_SATIETY] = 0.7;
    foc[F_HYDRATION] = 0.7;
    foc[F_WARMTH] = 0.7;
    foc[F_ISL_POP] = 6;
    foc[F_ISL_FIRES] = 1;
    const out = generateDriftMonologue(foc, tel, trig, age + sex);
    assert.equal(out.trigger, trig);
    assert.ok(out.text.length >= 8 && !/undefined|NaN|\.\.\.\.|。。/.test(out.text), `bad monologue: ${out.text}`);
    assert.equal(FORBIDDEN.test(out.text), false, `forbidden term in monologue: ${out.text}`);
    if (age < 15) {
      const kc = driftCountKanji(out.text);
      assert.ok(kc <= 14, `too many kanji (${kc}) for age ${age} on ${trig}: ${out.text}`);
    }
  }
}

// 4. Direct neighbor exchanges across all 12 topics
for (let topic = 1; topic <= 12; topic++) {
  const ov = new Float64Array(OVERHEARD_LEN);
  ov[O_VALID] = 1;
  ov[O_TOPIC] = topic;
  ov[O_A_ID] = 1; ov[O_A_SEED] = 101; ov[O_A_AGE] = 9; ov[O_A_SEX] = 0;
  ov[O_B_ID] = 2; ov[O_B_SEED] = 202; ov[O_B_AGE] = 28; ov[O_B_SEX] = 1;
  ov[O_RELATION] = topic % 3;
  const ex = generateDriftNeighborExchange(ov, topic);
  assert.ok(ex.aText && ex.bText && ex.aName !== ex.bName);
  assert.ok(driftCountKanji(ex.aText) <= 14, `child neighbor kanji overflow topic ${topic}: ${ex.aText}`);
  assert.equal(FORBIDDEN.test(ex.aText + ex.bText), false);
}

// 5. "今の話は？" continuity + sentiment response + scheduler gating
const fTest = new Float64Array(FOCUS_LEN);
fTest[F_ACTIVE] = 1; fTest[F_ID] = 7; fTest[F_NAME_SEED] = 555; fTest[F_AGE] = 25; fTest[F_SEX] = 0;
fTest[F_SATIETY] = 0.65; fTest[F_HYDRATION] = 0.65; fTest[F_WARMTH] = 0.65; fTest[F_GUT_TONE] = 0.2;
const cont = generateOfflineCastawayReply('今の話は？', fTest, tel, { recentSelfSpeech: 'いい火種だ。嵐でも簡単には消させない。' });
assert.ok(cont.reply.includes('いい火種だ'), `continuity missing: ${cont.reply}`);
assert.ok(cont.sentiment > 0);

const warmRep = generateOfflineCastawayReply('ありがとう、頑張ってね', fTest, tel, {});
assert.ok(warmRep.sentiment > 0.5);

const sched = new DriftSpeechScheduler();
assert.equal(sched.canEmit(1000, false, '1-2-1'), true);
sched.markEmitted(1000, '1-2-1');
assert.equal(sched.canEmit(5000, false, '1-2-1'), false);
assert.equal(sched.canEmit(8000, true, '1-2-1'), true);
assert.equal(sched.canEmit(20000, false, '1-2-1'), false); // same pair deduped within 28s
assert.equal(sched.canEmit(20000, false, '1-3-2'), true);

// 6. Chronicle line formatting
const ln = formatChronicleLine({ year: 12, islandId: 0, kind: 8, actorNameSeed: 0, extra: 18 }, [{ nameSeed: 42, archetype: 4 }]);
assert.ok(ln.includes('12年') && ln.includes('18人') && ln.includes('最後の灯'));

console.log(`DRIFT contract tests PASSED: ${islNames.size} island names, ${peopleNames.size} castaway names, ${DRIFT_TRIGGERS.length}x8 monologues, 12 neighbor topics, continuity & scheduler OK.`);
