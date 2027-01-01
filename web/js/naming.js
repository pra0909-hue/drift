// DRIFT v0.1 — Deterministic Naming & Qualitative Descriptors
// Strictly avoids forbidden RPG / numeric intelligence / romance / fertility terminology.

import { ARCH_NAMES, CAUSE_NAMES } from './protocol.js';

function nameHash(x) {
  let h = (x >>> 0) || 1;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

const ISL_PREFIX = [
  'アサギリ', 'シオサイ', 'ミドリノ', 'クロイワ', 'スミカゼ', 'ハナミ', 'ユウナギ', 'アカネ',
  'コハク', 'ワカバ', 'アオバ', 'キリサメ', 'ヒビキ', 'トコヨ', 'ウミホタル', 'サザナミ',
  'カスミ', 'ホノオ', 'イブキ', 'タカナミ', 'モエギ', 'ミヤコ', 'クサビ', 'シラハ',
];
const ISL_SUFFIX = [
  '島', '岬島', '礁', '環島', 'の孤島', 'の入江', 'の峰', 'ヶ島',
];

const DIALECT_HEAD_A = ['カ', 'キ', 'ク', 'サ', 'シ', 'タ', 'ト', 'ハ', 'ミ', 'ヨ', 'ラ', 'ル'];
const DIALECT_HEAD_B = ['ア', 'イ', 'ウ', 'エ', 'オ', 'ナ', 'ニ', 'ノ', 'マ', 'メ', 'モ', 'ワ'];
const DIALECT_MID = ['ナ', 'リ', 'ル', 'ラ', 'サ', 'ソ', 'テ', 'ト', 'ハ', 'ヒ', 'ノ', 'マ', 'ム', 'コ', 'ケ', 'セ'];
const DIALECT_TAIL_F = ['ア', 'イ', 'ナ', 'ノ', 'ネ', 'リ', 'ミ', 'ヤ', 'エ', 'オ', 'ラ'];
const DIALECT_TAIL_M = ['ト', 'ロ', 'ク', 'ン', 'ス', 'ラ', 'オ', 'タ', 'ル', 'ホ', 'メ'];

export function islandDisplayName(nameSeed, archetype, idx) {
  const h = nameHash((nameSeed >>> 0) ^ ((idx + 1) * 0x9e3779b1));
  const pre = ISL_PREFIX[h % ISL_PREFIX.length];
  const suf = ISL_SUFFIX[(h >>> 8) % ISL_SUFFIX.length];
  const arch = ARCH_NAMES[archetype] || '孤島';
  if (suf === '島' || suf === '礁' || suf === '環島' || suf === 'ヶ島' || suf === '岬島') {
    return `${pre}${suf}`;
  }
  return `${pre}${suf}`.replace('の孤島', archetype === 3 ? '環島' : '島');
}

export function islandArchetypeName(archetype) {
  return ARCH_NAMES[archetype] || '未知の島';
}

export function castawayName(nameSeed, sex = 0, dialect = 0) {
  const h = nameHash(nameSeed >>> 0);
  const headPool = dialect < 0 ? DIALECT_HEAD_A : DIALECT_HEAD_B;
  const head = headPool[h % headPool.length];
  const len3 = ((h >>> 12) & 3) !== 0;
  const mid = DIALECT_MID[(h >>> 5) % DIALECT_MID.length];
  const tailPool = sex === 0 ? DIALECT_TAIL_F : DIALECT_TAIL_M;
  const tail = tailPool[(h >>> 16) % tailPool.length];
  if (!len3) {
    return head + tail;
  }
  if (head === mid && mid === tail) {
    return head + DIALECT_MID[((h >>> 5) + 3) % DIALECT_MID.length] + tail;
  }
  return head + mid + tail;
}

export function driftShortTime(daySeconds) {
  const s = Math.max(0, Number(daySeconds) || 0);
  const hh = Math.floor(s / 3600) % 24;
  const mm = Math.floor((s % 3600) / 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function describeLifePhase(age, sex) {
  if (age < 2) return '乳児（親の腕のそば）';
  if (age < 7) return '幼児（火のそばで育つ）';
  if (age < 15) return sex === 0 ? '少女（拾い物を覚える頃）' : '少年（波打ち際を駆ける頃）';
  if (age < 28) return sex === 0 ? '若い女' : '若い男';
  if (age < 52) return sex === 0 ? '成熟した女' : '成熟した男';
  return sex === 0 ? '年老いた女' : '年老いた男';
}

export function describeBodyState(satiety, hydration, warmth, energy, health, pregFrac) {
  if (health === 2) return '熱にうなされている';
  if (health === 1) return '少し体が重そう';
  if (health === 3) return '熱が引きかけている';
  if (pregFrac > 0.66) return 'もうすぐ新しい命を迎えそう';
  if (pregFrac > 0.01) return '静かに体をいたわっている';
  if (hydration < 0.30) return 'のどの渇きがひどそう';
  if (satiety < 0.30) return '腹が減ってふらついている';
  if (warmth < 0.30) return '寒さで肩をすくめている';
  if (energy < 0.25) return '深く疲れて休みたがっている';
  if (satiety > 0.72 && warmth > 0.66) return '満ち足りて落ち着いている';
  return '島の呼吸に合わせて歩いている';
}

export function describeGutTone(gut) {
  if (gut >= 0.45) return '穏やかでほっとしている';
  if (gut >= 0.12) return '少し安心している';
  if (gut <= -0.45) return '胸の奥が張りつめている';
  if (gut <= -0.15) return 'どこかうわずっている';
  return '波を見つめるように静か';
}

export function describeActionState(state, pregFrac) {
  if (state === 5) return '獣の気配に身構えて離れている';
  if (state === 4) return '火のそばで体を休めている';
  if (state === 3) return '小屋や囲いに手を動かしている';
  if (state === 2) return '焚き火を見守っている';
  if (state === 1) return '食べ物や薬草を探している';
  if (pregFrac > 0.45) return 'ゆっくりと歩みを整えている';
  return '島の中を巡って様子をうかがっている';
}

export function formatChronicleLine(entry, islands) {
  const islName = entry.islandId < islands.length
    ? islandDisplayName(islands[entry.islandId].nameSeed, islands[entry.islandId].archetype, entry.islandId)
    : '遠い海';
  const actor = entry.actorNameSeed ? castawayName(entry.actorNameSeed, 0, 0) : '';
  switch (entry.kind) {
    case 1:
      return `第${entry.year}年・${islName}に ${entry.extra}人の漂着者が流れ着いた。`;
    case 2:
      return `第${entry.year}年・${islName}で初めての焚き火が灯った（${actor || '漂着者'}）。`;
    case 3:
      return `第${entry.year}年・${islName}で最初の赤ん坊（${actor || '子'}）が生まれた。`;
    case 4:
      return `第${entry.year}年・${islName}に初めての木組みの小屋が立った。`;
    case 5:
      return `第${entry.year}年・${islName}の森から、野生の獲物が姿を消した。`;
    case 6: {
      const dk = entry.extra === 2 ? '火山噴火' : entry.extra === 3 ? '干ばつ' : '台風';
      return `第${entry.year}年・${islName}を${dk}が見舞った。`;
    }
    case 7:
      return `第${entry.year}年・${islName}の浜に、見知らぬ島の破片が流れ着いた。`;
    case 8:
      return `第${entry.year}年・${islName}から最後の灯が消えた（最盛期 ${entry.extra}人）。`;
    case 9:
      return `第${entry.year}年・群島のすべてが静かな海へ還った。`;
    case 10: {
      const dstName = entry.extra < islands.length
        ? islandDisplayName(islands[entry.extra].nameSeed, islands[entry.extra].archetype, entry.extra)
        : '水平線の向こう';
      return `第${entry.year}年・${islName}から${actor || '若者'}たちの丸木筏が${dstName}へ出航した。`;
    }
    case 11: {
      const srcName = entry.extra < islands.length
        ? islandDisplayName(islands[entry.extra].nameSeed, islands[entry.extra].archetype, entry.extra)
        : '別の島';
      return `第${entry.year}年・${srcName}の筏が${islName}へ着岸し、二つの島が初めて出会った。`;
    }
    case 12: {
      const srcName = entry.extra < islands.length
        ? islandDisplayName(islands[entry.extra].nameSeed, islands[entry.extra].archetype, entry.extra)
        : '別の島';
      return `第${entry.year}年・無人の${islName}へ${srcName}の筏が着き、再び焚き火が灯った。`;
    }
    default:
      return `第${entry.year}年・${islName}で静かな節目があった。`;
  }
}

export function describeAncestorCause(cause) {
  return CAUSE_NAMES[cause] || '老い';
}

export function castawayNameFromMeta(nameSeed, ownerMeta = 0) {
  const m = Number(ownerMeta) | 0;
  const sex = m & 1;
  const dialect = (m & 2) ? -1 : 1;
  return castawayName(Number(nameSeed) >>> 0, sex, dialect);
}

export function describeTimeOfDay(daySeconds) {
  const hr = (Math.max(0, Number(daySeconds) || 0) / 3600) % 24;
  if (hr < 4.5 || hr >= 20.5) return '夜';
  if (hr < 6.8) return '夜明け';
  if (hr < 11.2) return '朝';
  if (hr < 15.8) return '昼下がり';
  if (hr < 18.6) return '夕暮れ';
  return '宵';
}

export function formatStructureLegacy(st) {
  if (!st) return '';
  const kind = Math.round(st.kind || 0);
  const year = Math.max(1, Math.round(st.builtYear || 1));
  const owner = st.ownerSeed > 0 ? castawayNameFromMeta(st.ownerSeed, st.ownerMeta) : '誰か';
  const age = Math.round(st.ownerAge || 0);
  const extra = Math.round(st.extra || 0);
  switch (kind) {
    case 1:
      return extra > 0
        ? `${owner}が第${year}年に起こした焚き火`
        : `${owner}の残した冷えた灰跡（第${year}年）`;
    case 2:
      return `${owner}が第${year}年に編んだ仮小屋`;
    case 3:
      return `${owner}が第${year}年に組んだ小屋`;
    case 4:
      return `${owner}が第${year}年に立てた保存庫`;
    case 5: {
      const cause = CAUSE_NAMES[extra] || '老衰';
      return `第${year}年、${cause}で眠った${owner}${age > 0 ? `（${age}歳）` : ''}の石積み`;
    }
    default:
      return '';
  }
}

export function formatAwayPostcard(delta) {
  if (!delta) return '';
  const parts = [];
  const seasons = Math.max(0, Math.round(delta.seasonsPassed || 0));
  const births = Math.max(0, Math.round(delta.births || 0));
  const deaths = Math.max(0, Math.round(delta.deaths || 0));
  const huts = Math.max(0, Math.round(delta.hutsDelta || 0));
  const voyages = Math.max(0, Math.round(delta.voyages || 0));
  const contacts = Math.max(0, Math.round(delta.contacts || 0));

  if (seasons >= 4) {
    parts.push(`留守の間に、島には${Math.round(seasons / 4)}年あまりの風と潮が巡りました。`);
  } else if (seasons >= 1) {
    parts.push(`留守の間に、${seasons}つ季節が移ろいました。`);
  } else {
    parts.push('留守の間にも、島では静かに朝と夜が巡りました。');
  }

  const events = [];
  if (births > 0) events.push(`${births}人の新しい声が生まれ`);
  if (huts > 0) events.push(`${huts}軒の小屋が増え`);
  if (contacts > 0) events.push('よその島と初めて出会い');
  else if (voyages > 0) events.push('丸木筏が海へ出');
  if (deaths > 0) events.push(`${deaths}つの石積みが残され`);

  if (delta.lostFocusName) {
    parts.push(`追っていた${delta.lostFocusName}は島に眠り、次の暮らしが灯を受け継いでいます。`);
  } else if (events.length > 0) {
    parts.push(`${events.join('、')}ました。`);
  } else {
    parts.push('焚き火はまだ静かに燃えています。');
  }
  return parts.join('\n');
}
