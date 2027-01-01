// DRIFT v0.1 — Offline UZU Voice Engine
// 8 age×sex profiles, child-safe kanji rewriting, 32 survival monologue triggers,
// direct 2-turn neighbor dialogue, and scheduler gating.
// Zero forbidden RPG / numeric intelligence / romance / fertility words.

import {
  FEV_DRANK_SPRING, FEV_ATE_FRUIT, FEV_CAUGHT_FISH, FEV_HUNTED_PREY,
  FEV_PICKED_HERB, FEV_FOUND_FLOTSAM, FEV_FOREIGN_WRECK, FEV_LIT_FIRE,
  FEV_TENDED_FIRE, FEV_FIRE_OUT, FEV_BUILT_BIVOUAC, FEV_BUILT_HUT,
  FEV_COHABIT_FORMED, FEV_PREGNANT_START, FEV_BIRTH_GIVEN, FEV_PARTNER_DIED,
  FEV_PASSED_GRAVE, FEV_BEAST_SCARE, FEV_FEVER_ONSET, FEV_RECOVERED,
  FEV_STORM_SHELTER, FEV_DISASTER_FLEE, FEV_VORTEX_EVAP, FEV_HEARD_VOICE,
  FEV_SAW_RAFT, FEV_VOYAGE_SAIL, FEV_FIRST_CONTACT, FEV_RECOLONIZED,
  F_AGE, F_SEX, F_STAGE, F_ENERGY, F_SATIETY, F_HYDRATION, F_WARMTH,
  F_GUT_TONE, F_STATE, F_HEALTH, F_PREG_FRAC, F_PARTNER_ID, F_PARTNER_SEED,
  F_PARTNER_SEX, F_DIALECT, F_EVENTS, F_NEAR_FIRE, F_NEAR_WATER, F_NEAR_HUT,
  F_NEAR_FRUIT, F_NEAR_HERB, F_NEAR_FISH, F_NEAR_FLOTSAM, F_NEAR_GRAVE,
  F_NEAR_PREY, F_NEAR_BEAST, F_NEAR_PEOPLE, F_GRIEF_TICKS, F_ISL_POP,
  F_ISL_FIRES, F_ISL_HUTS, F_ISLAND_ARCH, F_LOCAL_SCAR, F_VORTEX_TTL,
  O_TOPIC, O_A_AGE, O_A_SEX, O_A_SEED, O_A_HEALTH,
  O_B_AGE, O_B_SEX, O_B_SEED, O_B_HEALTH, O_RELATION,
} from './protocol.js';
import { castawayName } from './naming.js';

export const DRIFT_TRIGGERS = [
  'vortex_evap', 'disaster', 'beast_scare', 'fever', 'recovered', 'partner_died',
  'grief', 'birth_given', 'pregnant_start', 'pregnant_late', 'cohabit_formed',
  'foreign_wreck', 'found_flotsam', 'fire_out', 'lit_fire', 'tended_fire',
  'built_hut', 'built_bivouac', 'hunted_prey', 'caught_fish', 'ate_fruit',
  'picked_herb', 'drank_spring', 'passed_grave', 'storm_shelter', 'thirst',
  'hunger', 'cold', 'lonely_island', 'rain_wind', 'night_hearth', 'quiet_shore',
  'saw_raft', 'voyage_sail', 'first_contact', 'recolonized',
];

export const CHILD_WORD_MAP = [
  ['丸木筏', 'いかだ'],
  ['出航', 'しゅっぱつ'],
  ['着岸', 'ついた'],
  ['初接触', 'はじめてのであい'],
  ['航海', 'うみのたび'],
  ['再上陸', 'またついた'],
  ['漂流物', 'ながれもの'],
  ['漂着', 'ながれつき'],
  ['火山', 'ひのやま'],
  ['噴火', 'けむり'],
  ['干ばつ', 'かわき'],
  ['台風', 'おおかぜ'],
  ['薬草', 'にがい草'],
  ['焚き火', 'たきび'],
  ['墓標', 'いしづか'],
  ['魚群', 'さかな'],
  ['野獣', 'けもの'],
  ['獲得', 'ひろった'],
  ['共棲', 'いっしょ'],
  ['妊娠', 'おなか'],
  ['保存庫', 'ものおき'],
  ['木組み', 'きぐみ'],
  ['仮小屋', 'こや'],
  ['獲物', 'えもの'],
  ['破片', 'かけら'],
  ['熱病', 'ねつ'],
  ['海岸', 'はま'],
  ['湧き水', 'わきみず'],
  ['潮騒', 'なみ'],
  ['記憶', 'おぼえ'],
  ['呼吸', 'いき'],
  ['境界', 'さかい'],
  ['孤島', 'しま'],
  ['残響', 'こえ'],
  ['季節', 'ころ'],
  ['静寂', 'しずか'],
];

export function driftVoiceProfile(age, sex) {
  const f = sex === 0;
  if (age < 7) return f ? 'young_f' : 'young_m';
  if (age < 15) return f ? 'child_f' : 'child_m';
  if (age < 46) return f ? 'adult_f' : 'adult_m';
  return f ? 'elder_f' : 'elder_m';
}

export function driftIsChildAge(age) {
  return age < 15;
}

export function driftCountKanji(text) {
  const m = String(text || '').match(/[\u4E00-\u9FFF]/g);
  return m ? m.length : 0;
}

export function driftApplyChildSafety(text, age) {
  if (!driftIsChildAge(age)) return String(text || '');
  let out = String(text || '');
  for (const [kanji, easy] of CHILD_WORD_MAP) {
    out = out.replaceAll(kanji, easy);
  }
  if (age < 7) {
    out = out
      .replaceAll('私たち', 'みんな')
      .replaceAll('私', 'わたし')
      .replaceAll('俺', 'ぼく')
      .replaceAll('明日', 'あした')
      .replaceAll('今日', 'きょう')
      .replaceAll('昨日', 'きのう')
      .replaceAll('本当', 'ほんと')
      .replaceAll('大丈夫', 'だいじょうぶ')
      .replaceAll('少し', 'すこし')
      .replaceAll('一緒', 'いっしょ')
      .replaceAll('寒い', 'さむい')
      .replaceAll('熱い', 'あつい')
      .replaceAll('怖い', 'こわい')
      .replaceAll('嬉しい', 'うれしい')
      .replaceAll('悲しい', 'かなしい');
  }
  return out;
}

function driftTailForProfile(profile, seed) {
  const tails = {
    young_f: ['だよ。', 'なの。', 'ね。'],
    young_m: ['だよ。', 'なんだ。', 'ねえ。'],
    child_f: ['かな。', 'だよ。', 'ね。'],
    child_m: ['だな。', 'かな。', 'さ。'],
    adult_f: ['ね。', 'かな。', 'よ。'],
    adult_m: ['な。', 'よ。', 'さ。'],
    elder_f: ['ねえ。', 'もんさ。', 'よ。'],
    elder_m: ['のう。', 'もんよ。', 'かな。'],
  };
  const pool = tails[profile] || tails.adult_m;
  return pool[Math.abs(seed) % pool.length];
}

function driftPick(arr, seed) {
  return arr[Math.abs(seed | 0) % arr.length];
}

function driftCleanJoin(base, tail) {
  let b = String(base || '').trim();
  b = b.replace(/[。、！？」]+$/g, '');
  if (!b) return tail;
  if (/[よねなさかぞわだの]$/.test(b) || /(もん|よう|くれ|ろ|なきゃ|ないと|ありがとう|いい|ない)$/.test(b)) {
    return `${b}。`;
  }
  if (b.endsWith('そう')) {
    const sm = { 'な。': 'だな。', 'ね。': 'だね。', 'よ。': 'だよ。', 'かな。': 'かな。', 'だよ。': 'だよ。', 'だな。': 'だな。' };
    return `${b}${sm[tail] || 'だ。'}`;
  }
  if (b.endsWith('い')) {
    return /^[なねよの]/.test(tail) ? `${b}${tail}` : `${b}。`;
  }
  if (/[るたうくすむぶぐぬ]$/.test(b)) {
    if (['な。', 'ね。', 'よ。', 'ねえ。', 'のう。', 'かな。'].includes(tail)) {
      return `${b}${tail}`;
    }
    return `${b}。`;
  }
  return `${b}${tail}`;
}

const TRIG_LINES = {
  vortex_evap: [
    'さっき潮風の間から聞こえた気配、もう消えちまった',
    '波の音にまぎれた声、あれは夢だったのか',
    'ふっと耳の奥が軽くなった。また島だけの音だ',
  ],
  disaster: [
    '風がうなってる。火から目を離すなよ',
    '木が折れそうなほど揺れる。低いところへ寄ろう',
    '空が暗い。みんな無事ならそれでいい',
  ],
  beast_scare: [
    '奥の茂みがガサッと鳴った。火のそばから動くな',
    'さっきの足音、鳥じゃない。気をつけろ',
    '目が光った気がした。薪を絶やすな',
  ],
  fever: [
    '体が熱い……湧き水と苦い草がいる',
    'ふらふらする。誰か、火のそばに置いてくれ',
    '息が荒いな。少しだけ横にならせてくれ',
  ],
  recovered: [
    'ふう、やっと潮のにおいがはっきりしてきた',
    '熱が引いたみたいだ。もうひと踏ん張りできる',
    '体が軽くなった。草を摘んでくれたおかげだ',
  ],
  partner_died: [
    '……隣で火を見てたのに、もう返事がない',
    'いしづかを積んでも、まだ帰ってくる気がする',
    '一人ぶん空いた場所が、妙に冷たい',
  ],
  grief: [
    'あの人の好きだった木の実、まだここに実ってる',
    '波が来るたび、声がした気がして振り返ってしまう',
    '火は消さない。そのくらいは続けてやらないと',
  ],
  birth_given: [
    '小さい息だ……この島にも、新しい声が来た',
    'あったかいな。ちゃんと火を守ってやらなきゃ',
    'こんなに小さな手で、しっかり握ってる',
  ],
  pregnant_start: [
    '最近すぐ眠くなる。ちゃんと食べとかないとな',
    'おなかのあたりが妙に温かくて、落ち着くんだ',
    'もう一人分の水と実を、少しずつ残しておこう',
  ],
  pregnant_late: [
    '足が重いけど、火のそばなら安心できる',
    'そろそろみたいだ。あの子も急いでるのかな',
    '風が穏やかなうちに、小屋の草を厚くしておこう',
  ],
  cohabit_formed: [
    '同じ火に当たってるうち、気づいたら隣が定位置になった',
    '一人で拾うより、二人で戻ってくるほうが早い',
    '今夜は雨も入らなさそうだ。並んで休もう',
  ],
  foreign_wreck: [
    '浜のこれ……うちの組み方じゃない。ほかの島から来たのか',
    '見たことのない削り跡がある。海はつながってるんだ',
    'だれかが、もっと向こうで暮らしてるのかもしれない',
  ],
  found_flotsam: [
    'いい流木が寄ったぞ。これで今夜の火が持つ',
    '古びた布と割れ壺だ。まだ使い道はある',
    '見慣れない種が混ざってた。湿った土に落としてみよう',
  ],
  fire_out: [
    'しまった、火が細って消えてる。乾いた枝を探さなきゃ',
    '湿気で灰が冷たい。早く起こし直そう',
    '火がないと夜が一気に心細い',
  ],
  lit_fire: [
    'ついた！ 煙が上がると、やっとここが居場所って感じだ',
    'パチパチ鳴ってきた。この音があるだけでホッとする',
    'いい火種だ。嵐でも簡単には消させない',
  ],
  tended_fire: [
    '枝を足しておいたぞ。まだちゃんと燃えてる',
    '灰をかき寄せたら、また赤く戻った',
    'この火があるうちは、けものも寄ってこない',
  ],
  built_hut: [
    '組んだ柱が立ったぞ。これで雨風が少しはしのげる',
    'やっと屋根らしい形になった。中は意外と温かい',
    'これで少しだけ、島の夜に負けずにすむ',
  ],
  built_bivouac: [
    '葉を寄せただけの仮小屋だけど、風よけにはなる',
    'まずはここで眠ろう。そのうちもっと丈夫にする',
    '湿った砂の上よりずっとマシだ',
  ],
  hunted_prey: [
    'なんとか仕留められた。しばらく腹を持たせられる',
    '数は減ってる気がする。追いすぎるのはよくないな',
    'これでみんなに少しずつ分けられる',
  ],
  caught_fish: [
    '浅瀬にいい群れが来てた。今夜は焼いて食べよう',
    '潮が引く前に引けたぞ。ぴちぴちしてる',
    '海だけは、いつも何かしらくれる',
  ],
  ate_fruit: [
    '甘ずっぱいな。これで少し歩けそうだ',
    '低めの枝にまだ残ってた。ありがたい',
    '種だけ落としておけば、また芽が出るかもしれない',
  ],
  picked_herb: [
    'この葉っぱ、にがいけど熱にはよく効く',
    '水のそばにはちゃんと育つんだな',
    '念のため持っておこう。誰かが倒れる前に',
  ],
  drank_spring: [
    'つめたくてうまい……この水がなかったら終わってた',
    'のどがすっと通った。島で一番大事な場所だ',
    'まだちゃんと湧いてる。涸れなきゃいいんだが',
  ],
  passed_grave: [
    '……このいしづか、風に負けずによく立ってる',
    '少しだけ手を止めていこう。ここを知ってた人のためだ',
    '先にここへ着いた人たちが、まだ見守ってる気がする',
  ],
  storm_shelter: [
    '屋根の下にいると、雨の音が少し遠く聞こえる',
    '吹け吹け、今は中が乾いてるからな',
    '外はひどい風だ。おさまるまで火を見てよう',
  ],
  thirst: [
    'くちびるが乾いてきた。湧き水はどっちだったか',
    'のどが張りつく。早く水場へ戻らなきゃ',
    '塩っぽい風ばかりだと、余計に水が恋しい',
  ],
  hunger: [
    '腹が鳴りっぱなしだ。浜に実か魚が残ってないか',
    '足がふらつく。何でもいい、噛めるものを探そう',
    '食べ物が減ってくると、島の広さが急に小さく感じる',
  ],
  cold: [
    '指先がかじかむ。火のそばへ行かないと',
    '潮風がやけに冷たい。薪がまだあったかな',
    '肩がすくんで動けない。早く温まりたい',
  ],
  lonely_island: [
    '……ずいぶん静かになった。残ってるのは俺たちだけか',
    '声を出しても、返ってくるのは波ばっかりだ',
    '火を小さくしてもいいけど、消したくはない',
  ],
  rain_wind: [
    'しとしと降るな。葉っぱのしずくも悪くないけど',
    '海霧が低い。遠くの島影も見えない',
    '風が入れ替わった。そろそろ季節が移る頃か',
  ],
  night_hearth: [
    '夜は波の音ばっかり大きくなる。火があってよかった',
    '星がやけに近い。向こうの島からも見えるのかな',
    'パチッて鳴る火のそば、案外きらいじゃない',
  ],
  quiet_shore: [
    '今日は波がおだやかだ。少しだけ遠くまで歩いてみよう',
    '海鳥がさっき向こうへ飛んでった。あっちにも陸があるのか',
    '砂がさらさらしてる。まあ、今日も生きてるってことだ',
  ],
  saw_raft: [
    '丸木筏の帆が、潮風にふくらんで遠ざかっていく',
    'あの人たち、ほんとうに水平線の向こうへ行くんだな',
    '無事に着いたら、きっと新しい火を灯してくれる',
  ],
  voyage_sail: [
    '波が揺れるな。帆を絞って、あの島影をめざそう',
    '見上げると入道雲が大きい。風は味方してくれてる',
    '塩しぶきがまぶしい。もうすぐ新しい浜が見えるはず',
  ],
  first_contact: [
    '……よその島から人が来た！ ほんとうに海はつながってた',
    '見たことのない色の布だ。少しなまりが違うけど通じるな',
    '同じ海のあっちとこっちで、ずっと暮らしてたんだな',
  ],
  recolonized: [
    '古い石積みと冷えた灰が残ってる……ここにまた火を灯そう',
    'だれもいない島だと思ってたけど、先に来た人の跡がある',
    '静かな浜だな。ここからまた新しい暮らしを始めよう',
  ],
};

export function pickDriftTrigger(focus, telemetry, rngVal = 0) {
  const ev = Number(focus[F_EVENTS]) | 0;
  const age = Number(focus[F_AGE]) || 20;
  const health = Number(focus[F_HEALTH]) || 0;
  const preg = Number(focus[F_PREG_FRAC]) || 0;
  const sat = Number(focus[F_SATIETY]) || 0;
  const hyd = Number(focus[F_HYDRATION]) || 0;
  const warm = Number(focus[F_WARMTH]) || 0;
  const grief = Number(focus[F_GRIEF_TICKS]) || 0;
  const islPop = Number(focus[F_ISL_POP]) || 1;
  const fires = Number(focus[F_ISL_FIRES]) || 0;
  const weather = Number(telemetry[13]) || 0;
  const night = Number(telemetry[15]) || 0;
  const disaster = Number(telemetry[16]) > 0.5;

  if (ev & FEV_VORTEX_EVAP) return 'vortex_evap';
  if (disaster || (ev & FEV_DISASTER_FLEE)) return 'disaster';
  if (ev & FEV_FIRST_CONTACT) return 'first_contact';
  if (ev & FEV_RECOLONIZED) return 'recolonized';
  if (ev & FEV_VOYAGE_SAIL) return 'voyage_sail';
  if (ev & FEV_SAW_RAFT) return 'saw_raft';
  if (ev & FEV_BEAST_SCARE) return 'beast_scare';
  if (ev & FEV_PARTNER_DIED) return 'partner_died';
  if (ev & FEV_BIRTH_GIVEN) return 'birth_given';
  if (ev & FEV_FOREIGN_WRECK) return 'foreign_wreck';
  if (ev & FEV_FEVER_ONSET) return 'fever';
  if (ev & FEV_RECOVERED) return 'recovered';
  if (ev & FEV_PREGNANT_START) return 'pregnant_start';
  if (ev & FEV_COHABIT_FORMED) return 'cohabit_formed';
  if (ev & FEV_BUILT_HUT) return 'built_hut';
  if (ev & FEV_BUILT_BIVOUAC) return 'built_bivouac';
  if (ev & FEV_LIT_FIRE) return 'lit_fire';
  if (ev & FEV_FOUND_FLOTSAM) return 'found_flotsam';
  if (ev & FEV_HUNTED_PREY) return 'hunted_prey';
  if (ev & FEV_CAUGHT_FISH) return 'caught_fish';
  if (ev & FEV_PASSED_GRAVE) return 'passed_grave';
  if (ev & FEV_STORM_SHELTER) return 'storm_shelter';
  if (ev & FEV_TENDED_FIRE) return 'tended_fire';
  if (ev & FEV_PICKED_HERB) return 'picked_herb';
  if (ev & FEV_ATE_FRUIT) return 'ate_fruit';
  if (ev & FEV_DRANK_SPRING) return 'drank_spring';
  if (health === 2) return 'fever';
  if (grief > 0) return 'grief';
  if (preg > 0.65) return 'pregnant_late';
  if (fires === 0) return 'fire_out';
  if (hyd < 0.35) return 'thirst';
  if (sat < 0.35) return 'hunger';
  if (warm < 0.35) return 'cold';
  if (islPop <= 2 && age >= 10) return 'lonely_island';
  if (weather >= 1 && weather <= 4 && (rngVal & 1) === 0) return 'rain_wind';
  if (night > 0.55) return 'night_hearth';
  return 'quiet_shore';
}

export function generateDriftMonologue(focus, telemetry, triggerOverride = '', seed = 0) {
  const age = Number(focus[F_AGE]) || 20;
  const sex = Number(focus[F_SEX]) || 0;
  const profile = driftVoiceProfile(age, sex);
  const trigger = triggerOverride || pickDriftTrigger(focus, telemetry, seed);
  const lines = TRIG_LINES[trigger] || TRIG_LINES.quiet_shore;
  const base = driftPick(lines, seed + trigger.length * 7);
  const tail = driftTailForProfile(profile, seed + 3);
  let text = driftCleanJoin(base, tail);
  text = driftApplyChildSafety(text, age);
  return {
    trigger,
    profile,
    text,
    ticker: text.length > 34 ? text.slice(0, 33) + '…' : text,
  };
}

const NEIGHBOR_EXCHANGES = {
  1: [
    ['火のそば、あったかいな。', 'ああ、今夜は風が通らなくていい。'],
    ['薪、まだ足りるか？', 'もう一本だけ足しとけば朝まで持つよ。'],
  ],
  2: [
    ['なんだか冷えてきたね。', 'もっと火に寄ってな。背中からあったまるぞ。'],
    ['潮風が冷たいな。', '小屋の葉を少し厚くしておこう。'],
  ],
  3: [
    ['腹が減ってきたな。', 'さっき浜の西側に実が残ってたぞ。行ってみよう。'],
    ['今日、魚見えた？', '潮が引くころ浅瀬へ出れば引けそうさ。'],
  ],
  4: [
    ['のどがからからだ。', '湧き水まで一緒に行こう。ついでに葉も摘める。'],
    ['水が減ってきたな。', 'まだ涸れてはいないから大丈夫だ。'],
  ],
  5: [
    ['また降ってきそうだね。', '火が濡れないうちに枝を寄せておこう。'],
    ['海霧が濃いな。', '遠くの島も今日は見えないね。'],
  ],
  6: [
    ['浜に新しいながれものが来てたよ。', 'おっ、木か布なら助かるな。見に行こう。'],
    ['さっき見たかけら、変な模様だったな。', 'よその島にも誰かいるのかもね。'],
  ],
  7: [
    ['無理するなよ、重そうじゃないか。', 'ありがとう。火のそばにいれば落ち着くんだ。'],
    ['もうすぐ新しい声が聞けるね。', 'その前に薪と水、しっかり集めとかなきゃ。'],
  ],
  8: [
    ['いしづか、増えたね。', '忘れなければ、まだここにいるのと同じさ。'],
    ['……今日は波が静かだな。', 'ああ、少しだけ火の前で黙っていよう。'],
  ],
  9: [
    ['額が熱いな。動かないでくれ。', 'ごめん……少しだけ水を飲ませて。'],
    ['にがい草、すりつぶしてきたよ。', '助かる。明日にはきっと立てるさ。'],
  ],
  10: [
    ['風が強すぎる！ こっちへ寄れ！', '大丈夫、火種だけは布でかばってる！'],
    ['木が倒れそうだ！', '小屋の影に身を低くしてやりすごそう！'],
  ],
  11: [
    ['ねえ、これなんの実？', '甘いやつだよ。種はそのまま落としとくんだ。'],
    ['火、さわっちゃだめ？', 'あったかいけど、近づきすぎると痛いからな。'],
  ],
  12: [
    ['海鳥がさっき向こうへ飛んでったよ。', 'あっちにも同じみたいな島があるのかな。'],
    ['今日も穏やかだね。', 'こんな日が長く続けばいいんだが。'],
  ],
};

export function generateDriftNeighborExchange(ov, seed = 0) {
  const topic = Number(ov[O_TOPIC]) || 12;
  const aAge = Number(ov[O_A_AGE]) || 20;
  const bAge = Number(ov[O_B_AGE]) || 20;
  const aSex = Number(ov[O_A_SEX]) || 0;
  const bSex = Number(ov[O_B_SEX]) || 0;
  const aSeed = Number(ov[O_A_SEED]) >>> 0;
  const bSeed = Number(ov[O_B_SEED]) >>> 0;
  const rel = Number(ov[O_RELATION]) || 0;
  const pool = NEIGHBOR_EXCHANGES[topic] || NEIGHBOR_EXCHANGES[12];
  const pair = driftPick(pool, seed + topic * 5);
  const aName = castawayName(aSeed, aSex, 0);
  const bName = castawayName(bSeed, bSex, 0);
  const aText = driftApplyChildSafety(pair[0], aAge);
  const bText = driftApplyChildSafety(pair[1], bAge);
  return {
    topic,
    rel,
    aName,
    bName,
    aText,
    bText,
  };
}

export function generateOfflineCastawayReply(userText, focus, telemetry, ctx = {}) {
  const msg = String(userText || '').trim();
  const age = Number(focus[F_AGE]) || 20;
  const sex = Number(focus[F_SEX]) || 0;
  const profile = driftVoiceProfile(age, sex);
  const gut = Number(focus[F_GUT_TONE]) || 0;
  const sat = Number(focus[F_SATIETY]) || 0;
  const hyd = Number(focus[F_HYDRATION]) || 0;
  const warm = Number(focus[F_WARMTH]) || 0;
  const health = Number(focus[F_HEALTH]) || 0;
  const preg = Number(focus[F_PREG_FRAC]) || 0;
  const partnerId = Number(focus[F_PARTNER_ID]) || 0;
  const partnerSeed = Number(focus[F_PARTNER_SEED]) >>> 0;
  const partnerSex = Number(focus[F_PARTNER_SEX]) || 0;
  const nearFire = Number(focus[F_NEAR_FIRE]) > 0.5;
  const nearFlotsam = Number(focus[F_NEAR_FLOTSAM]) > 0.5;
  const nearBeast = Number(focus[F_NEAR_BEAST]) > 0.5;
  const nearGrave = Number(focus[F_NEAR_GRAVE]) > 0.5;
  const arch = Number(focus[F_ISLAND_ARCH]) || 0;
  const islPop = Number(focus[F_ISL_POP]) || 1;
  const recentSelfSpeech = String(ctx.recentSelfSpeech || '');
  const recentNeighbor = String(ctx.recentNeighbor || '');

  let reply = '';
  let sentiment = 0.0;

  if (/今の話|さっきの|独り言|なんて言った|何の話/.test(msg)) {
    if (recentSelfSpeech) {
      reply = `さっきの？ 「${recentSelfSpeech.replace(/[。！]$/g, '')}」って、つい口に出たんだ`;
    } else if (recentNeighbor) {
      reply = `ああ、隣と話してたんだ。「${recentNeighbor.replace(/[。！]$/g, '')}」ってね`;
    } else {
      reply = 'ん？ 特に大したことじゃないよ。波を見てただけだ';
    }
    sentiment = 0.25;
  } else if (/誰|相棒|家族|パートナー|恋人|そばの人/.test(msg)) {
    if (partnerId > 0) {
      const pn = castawayName(partnerSeed, partnerSex, Number(focus[F_DIALECT]) || 0);
      reply = `最近は${pn}と同じ火に当たってることが多いな。そばにいると落ち着く`;
    } else {
      reply = `今は決まった相棒はいないかな。島の${islPop}人でなんとか回してる`;
    }
    sentiment = 0.2;
  } else if (/火|焚き火|寒い|暖/.test(msg)) {
    reply = nearFire
      ? 'ちょうど火のそばだからあったかいよ。これが消えたら心細いからな'
      : '少し冷えてきたな。乾いた枝を拾って火のそばへ戻ろう';
    sentiment = 0.15;
  } else if (/飯|食べ|腹|実|魚|狩/.test(msg)) {
    reply = sat < 0.40
      ? '腹がへって力が出ないんだ。実か魚を見つけないとな'
      : 'なんとか食い繋いでるよ。獲物を取りすぎないようには気をつけてる';
    sentiment = sat < 0.40 ? -0.1 : 0.2;
  } else if (/水|のど|渇/.test(msg)) {
    reply = hyd < 0.40
      ? 'のどがカラカラでね。湧き水のある方へ歩こうと思ってたところだ'
      : '島の水場はまだちゃんと湧いてる。あそこが涸れたら終わりだからな';
    sentiment = 0.1;
  } else if (/筏|いかだ|船|帆|航海|渡る|出会い|よその島/.test(msg)) {
    const voyages = Number(telemetry[33]) || 0;
    const contacts = Number(telemetry[34]) || 0;
    reply = contacts > 0
      ? `もうよその島の連中と出会ったんだ。同じ海の向こうにも暮らしがあるって不思議だな`
      : voyages > 0
        ? `丸木筏が海へ出たところさ。風の機嫌がよければ、向こうの浜へ届くだろう`
        : `いつか丸木筏を組んで、霧の向こうの島影を確かめてみたいな`;
    sentiment = 0.32;
  } else if (/漂流|浜|島|外|他の島|破片/.test(msg)) {
    reply = nearFlotsam
      ? 'ちょうど浜にながれものが来てたんだ。波が運んでくれるものはありがたい'
      : arch === 3
        ? '霧の向こうにも、別の島があるのかもしれないな'
        : '海は広いけど、ときどき変なかけらが寄ってくるんだ';
    sentiment = 0.18;
  } else if (/獣|怖|危険|森/.test(msg)) {
    reply = nearBeast
      ? 'しっ、さっき茂みが動いたんだ。火から離れないでくれ'
      : '森の奥にはたまにけものがいる。火があればたいてい近づかない';
    sentiment = -0.15;
  } else if (/体|熱|具合|大丈夫|元気/.test(msg)) {
    if (health === 2) {
      reply = 'ちょっと熱っぽくてね。苦い草と水があれば治まるはずだ';
      sentiment = -0.2;
    } else if (preg > 0.01) {
      reply = '少し体が重いけど、不思議と落ち着いてるんだ。暖かくしてたい';
      sentiment = 0.3;
    } else if (warm < 0.35 || sat < 0.35) {
      reply = '正直、少ししんどいな。火に当たって何か食べれば持ち直す';
      sentiment = -0.1;
    } else {
      reply = '悪くないよ。今日もこうして波の音を聞けてる';
      sentiment = 0.25;
    }
  } else if (/墓|死|いなくなった|寂しい/.test(msg)) {
    reply = nearGrave
      ? 'いしづかのそばにいると、先にここで生きてた人のことを思い出す'
      : 'だれかがいなくなっても、島はまた朝が来るんだな';
    sentiment = -0.12;
  } else if (/頑張|応援|好き|優しい|ありがとう|大丈夫/.test(msg)) {
    reply = gut > 0
      ? 'その声、なんか波の音より安心するな。ありがとう'
      : 'きつい時だけど、そう言われると少し肩の力が抜けるよ';
    sentiment = 0.65;
  } else if (/うるさい|ダメ|嫌い|怒/.test(msg)) {
    reply = '……っ、急にそんなふうに言われると胸がざわつく';
    sentiment = -0.6;
  } else {
    const mon = generateDriftMonologue(focus, telemetry, '', msg.length * 13);
    reply = mon.text;
    sentiment = 0.1;
  }

  reply = driftCleanJoin(reply, driftTailForProfile(profile, msg.length + 1));
  reply = driftApplyChildSafety(reply, age);
  return { reply, sentiment, profile };
}

export class DriftSpeechScheduler {
  constructor() {
    this.lastEmitMs = 0;
    this.cooldownMs = 15000;
    this.lastPairKey = '';
  }

  reset() {
    this.lastEmitMs = 0;
    this.lastPairKey = '';
  }

  canEmit(nowMs, urgent = false, pairKey = '') {
    if (this.lastEmitMs === 0) return true;
    const minGap = urgent ? 6000 : this.cooldownMs;
    if (nowMs - this.lastEmitMs < minGap) return false;
    if (!urgent && pairKey && pairKey === this.lastPairKey && nowMs - this.lastEmitMs < 28000) {
      return false;
    }
    return true;
  }

  markEmitted(nowMs, pairKey = '') {
    this.lastEmitMs = nowMs;
    if (pairKey) this.lastPairKey = pairKey;
  }
}
