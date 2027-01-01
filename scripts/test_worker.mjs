// DRIFT v0.2 — Cloudflare Worker Unit & Contract Tests
import assert from 'node:assert/strict';
import worker from '../worker/index.js';

const FORBIDDEN = /IQ|知能指数|ギフテッド|cog_potential|6シグマ|偏差値|異才の匠|暴君|救世主|カリスマ|支配度|好感度|妊娠率/;

async function call(path, opts = {}) {
  const req = new Request(`https://drift-islands.example${path}`, opts);
  const res = await worker.fetch(req, { ASSET_GIT_REF: 'testsha' }, { waitUntil() {} });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) {}
  return { status: res.status, json, text };
}

// 1. /api/health
const h = await call('/api/health');
assert.equal(h.status, 200);
assert.equal(h.json.service, 'drift-islands');
assert.equal(h.json.version, '0.3.0');
assert.equal(h.json.default_model, 'gemini-4-hydrogen');
assert.equal(h.json.asset_ref, 'testsha');

// 2. /api/chat adult continuity + jargon sanitizer + no double tail
const c1 = await call('/api/chat', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    user_message: '今の話は？',
    perception: {
      name: 'カミナ',
      age_years: 26,
      sex: 0,
      recent_self_speech: '入道雲が大きいな。',
      voyages: 1,
      contacts: 0,
    },
  }),
});
assert.equal(c1.status, 200);
assert.ok(c1.json.reply.includes('入道雲が大きいな'), `expected continuity: ${c1.json.reply}`);
assert.equal(/ねね。|かよ。/.test(c1.json.reply), false, `double tail in c1: ${c1.json.reply}`);
assert.equal(FORBIDDEN.test(c1.json.reply), false);

const c1Nb = await call('/api/chat', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    user_message: '今の話は？',
    perception: {
      name: 'カミナ',
      age_years: 26,
      sex: 0,
      recent_neighbor: '潮風が心地いいね。',
    },
  }),
});
assert.equal(c1Nb.status, 200);
assert.equal(/ねね。|かよ。/.test(c1Nb.json.reply), false, `double tail in c1Nb: ${c1Nb.json.reply}`);

// 3. /api/chat child-safe rewrite
const c2 = await call('/api/chat', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    user_message: '筏で別の島へ行けそう？',
    perception: { name: 'ミナ', age_years: 8, sex: 0, voyages: 1, contacts: 0 },
  }),
});
assert.equal(c2.status, 200);
assert.equal(c2.json.reply.includes('丸木筏'), false, `child reply kept hard kanji: ${c2.json.reply}`);
assert.equal(/ねね。|かよ。/.test(c2.json.reply), false, `double tail in c2: ${c2.json.reply}`);
assert.equal(FORBIDDEN.test(c2.json.reply), false);

// 3b. /api/chat そう tail grammar guard
const cSou = await call('/api/chat', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    user_message: '暮らしはどう？',
    perception: { name: 'ミルホ', age_years: 28, sex: 1, satiety: 0.7, hydration: 0.7, warmth: 0.6 },
  }),
});
assert.equal(cSou.status, 200);
assert.equal(/そう[なねよさ]。/.test(cSou.json.reply), false, `bad そう tail in cSou: ${cSou.json.reply}`);

// 4. /api/chat invalid 400
const cBad = await call('/api/chat', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ user_message: '' }),
});
assert.equal(cBad.status, 400);

// 5. /api/chronicle
const ch = await call('/api/chronicle', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    year: 14, season: '夏', total_pop: 48, alive_islands: 4, island_count: 4,
    fires: 9, huts: 14, graves: 7, births: 34, deaths: 10,
    voyages: 3, contacts: 2, recolonizations: 1, weather: '晴れ',
  }),
});
assert.equal(ch.status, 200);
assert.ok(ch.json.title && ch.json.note && ch.json.whisper);
assert.ok(ch.json.note.includes('初接触は2回'));
assert.equal(FORBIDDEN.test(ch.json.title + ch.json.note + ch.json.whisper), false);

console.log('DRIFT Worker tests PASSED: /api/health, /api/chat (continuity, child-safe, 400), /api/chronicle OK.');
