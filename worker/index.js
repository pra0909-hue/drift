/**
 * DRIFT v0.3 Cloudflare Worker
 * - Serves HD-2D Three.js + watercolor 2D + Rust/WASM assets (env.ASSETS or edge-cached GitHub fallback)
 * - GET  /api/health     : Health, version, default model, and pinned asset ref
 * - POST /api/chat       : Focused castaway dialogue (optional Gemini API / BYOK + deterministic fallback)
 * - POST /api/chronicle  : Coastal field-journal note (optional Gemini API / BYOK + deterministic fallback)
 */

const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";
const ALLOWED_BYOK_MODELS = new Set([
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite"
]);

const FORBIDDEN_TERMS = [
  "川底", "L0", "L1", "L2", "L3", "SRP", "DeltaNet", "WASM", "gut_tone", "OU過程",
  "パラメータ", "アルゴリズム", "シミュレーション", "エージェント", "NPC", "プロンプト", "システム",
  "IQ", "知能指数", "ギフテッド", "6シグマ", "偏差値", "異才の匠",
  "暴君", "救世主", "カリスマ", "支配度", "好感度", "妊娠率"
];

const CHILD_WORD_MAP = [
  ["丸木筏", "いかだ"], ["出航", "しゅっぱつ"], ["着岸", "ついた"],
  ["初接触", "はじめてのであい"], ["航海", "うみのたび"], ["再上陸", "またついた"],
  ["漂流物", "ながれもの"], ["漂着", "ながれつき"], ["火山", "ひのやま"],
  ["噴火", "けむり"], ["干ばつ", "かわき"], ["台風", "おおかぜ"],
  ["薬草", "にがい草"], ["焚き火", "たきび"], ["墓標", "いしづか"],
  ["保存庫", "ものおき"], ["木組み", "きぐみ"], ["仮小屋", "こや"],
  ["獲物", "えもの"], ["破片", "かけら"], ["熱病", "ねつ"],
  ["海岸", "はま"], ["湧き水", "わきみず"], ["潮騒", "なみ"]
];

function sanitizeJargon(text) {
  let out = String(text || "").trim();
  for (const term of FORBIDDEN_TERMS) {
    if (out.includes(term)) out = out.split(term).join("島の気配");
  }
  return out;
}

function applyChildSafe(text, ageYears) {
  if (Number(ageYears) >= 15) return String(text || "");
  let out = String(text || "");
  for (const [k, v] of CHILD_WORD_MAP) out = out.replaceAll(k, v);
  return out;
}

function clampInt(v, min, max, fallback = 0) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function clampFloat(v, min, max, fallback = 0) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function resolveModel(env, reqModel) {
  const m = String(reqModel || "").trim();
  if (m && ALLOWED_BYOK_MODELS.has(m)) return m;
  const envM = String(env.LLM_MODEL || "").trim();
  if (envM && ALLOWED_BYOK_MODELS.has(envM)) return envM;
  return DEFAULT_GEMINI_MODEL;
}

function corsHeaders(methods = "POST, OPTIONS") {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": methods,
    "Access-Control-Allow-Headers": "Content-Type"
  };
}

const RATE_BUCKETS = new Map();
const MAX_RATE_KEYS = 2000;

function checkRateLimit(request, bucketName, limit, windowMs) {
  const ip =
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
    "local";
  const now = Date.now();
  const key = `${bucketName}:${ip}`;
  let entry = RATE_BUCKETS.get(key);
  if (!entry || now - entry.windowStart >= windowMs) {
    entry = { count: 0, windowStart: now };
  }
  entry.count += 1;
  RATE_BUCKETS.set(key, entry);
  if (RATE_BUCKETS.size > MAX_RATE_KEYS) {
    for (const [k, v] of RATE_BUCKETS.entries()) {
      if (now - v.windowStart >= windowMs || RATE_BUCKETS.size > MAX_RATE_KEYS) {
        RATE_BUCKETS.delete(k);
      }
      if (RATE_BUCKETS.size <= Math.floor(MAX_RATE_KEYS * 0.75)) break;
    }
  }
  if (entry.count > limit) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.windowStart + windowMs - now) / 1000)) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function extractCandidateJson(data) {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return null;
  const text = parts
    .filter((pt) => pt && !pt.thought && typeof pt.text === "string")
    .map((pt) => pt.text)
    .join("")
    .trim();
  if (!text) return null;
  return JSON.parse(text);
}

function tailForVoice(age, sex) {
  if (age < 7) return sex === 0 ? "だよ。" : "なんだ。";
  if (age < 15) return sex === 0 ? "かな。" : "だな。";
  if (age < 46) return sex === 0 ? "ね。" : "な。";
  return sex === 0 ? "もんさ。" : "のう。";
}

function cleanJoinVoice(body, tail) {
  const b = String(body || "").trim().replace(/[。、！？」]+$/g, "");
  if (!b) return tail;
  if (/[よねなさかぞわだの]$/.test(b) || /(もん|よう|くれ|ろ|なきゃ|ないと|ありがとう|いい|ない)$/.test(b)) {
    return `${b}。`;
  }
  if (b.endsWith("そう")) {
    const sm = { "な。": "だな。", "ね。": "だね。", "よ。": "だよ。", "かな。": "かな。", "だよ。": "だよ。", "だな。": "だな。" };
    return `${b}${sm[tail] || "だ。"}`;
  }
  if (b.endsWith("い")) {
    return /^[なねよの]/.test(tail) ? `${b}${tail}` : `${b}。`;
  }
  if (/[るたうくすむぶぐぬ]$/.test(b)) {
    if (["な。", "ね。", "よ。", "ねえ。", "のう。", "かな。"].includes(tail)) {
      return `${b}${tail}`;
    }
    return `${b}。`;
  }
  return `${b}${tail}`;
}

function synthesizeOfflineChat(userMsg, p) {
  const msg = String(userMsg || "").trim();
  const age = clampFloat(p.age_years, 0, 120, 24);
  const sex = clampInt(p.sex, 0, 1, 0);
  const sat = clampFloat(p.satiety, 0, 1, 0.7);
  const hyd = clampFloat(p.hydration, 0, 1, 0.7);
  const warm = clampFloat(p.warmth, 0, 1, 0.7);
  const health = clampInt(p.health, 0, 3, 0);
  const preg = clampFloat(p.preg_frac, 0, 1, 0);
  const voyages = clampInt(p.voyages, 0, 10000, 0);
  const contacts = clampInt(p.contacts, 0, 10000, 0);
  const recentSelf = String(p.recent_self_speech || "").trim();
  const recentNb = String(p.recent_neighbor || "").trim();

  let body = "";
  let sentiment = 0.1;

  if (/今の話|さっきの|独り言|なんて言った|何の話/.test(msg)) {
    if (recentSelf) {
      body = `さっきの？ 「${recentSelf.replace(/[。！]$/g, "")}」って、つい口に出たんだ`;
    } else if (recentNb) {
      body = `ああ、隣と話してたんだ。「${recentNb.replace(/[。！]$/g, "")}」ってね`;
    } else {
      body = "ん？ 特に大したことじゃないよ。波を見てただけだ";
    }
    sentiment = 0.25;
  } else if (/筏|いかだ|船|帆|航海|渡る|出会い|よその島/.test(msg)) {
    body = contacts > 0
      ? "もうよその島の連中と出会ったんだ。同じ海の向こうにも暮らしがあるんだな"
      : voyages > 0
        ? "丸木筏が海へ出たところさ。風の機嫌がよければ向こうの浜へ届くだろう"
        : "いつか丸木筏を組んで、霧の向こうの島影を確かめてみたいな";
    sentiment = 0.30;
  } else if (/火|焚き火|寒い|暖/.test(msg)) {
    body = warm < 0.40
      ? "潮風が冷えてきたな。乾いた枝を拾って火のそばへ戻ろう"
      : "火がちゃんと燃えてるから安心さ。これが消えると夜が心細いからな";
    sentiment = 0.15;
  } else if (/飯|食べ|腹|実|魚|狩/.test(msg)) {
    body = sat < 0.40
      ? "腹が減って力が出ないんだ。木の実か浅瀬の魚を見つけないと"
      : "なんとか食い繋いでるよ。獲物を取りすぎないように気をつけてる";
    sentiment = sat < 0.40 ? -0.10 : 0.20;
  } else if (/水|のど|渇/.test(msg)) {
    body = hyd < 0.40
      ? "のどがカラカラでね。湧き水のある方へ歩こうと思ってたところだ"
      : "島の水場はまだちゃんと湧いてる。あそこが涸れたら終わりだからな";
    sentiment = 0.10;
  } else if (/誰|相棒|家族|パートナー|そば/.test(msg)) {
    body = p.has_partner
      ? "同じ火に当たってるうちに、気づけば隣にいてくれる人ができたんだ"
      : "今は決まった相棒はいないかな。島の仲間と助け合ってる";
    sentiment = 0.22;
  } else if (/熱|具合|体|元気|大丈夫/.test(msg)) {
    body = health === 2
      ? "ちょっと熱っぽくてね。にがい草と水があれば落ち着くはずだ"
      : preg > 0.01
        ? "少し体が重いけど、不思議と穏やかな気分なんだ"
        : "まあまあだよ。こうして入道雲の下を歩けてるし";
    sentiment = health === 2 ? -0.18 : 0.25;
  } else if (/ありがとう|頑張|優しい|好き/.test(msg)) {
    body = "その声、波の音よりほっとするな。ありがとう";
    sentiment = 0.65;
  } else if (/うるさい|ダメ|嫌い|怒/.test(msg)) {
    body = "……急にそう言われると、少し胸がざわつく";
    sentiment = -0.55;
  } else {
    body = p.mood_desc
      ? `いまは「${p.mood_desc}」って感じさ。風がいい匂いを運んでくる`
      : "波の音が静かでいい日だ。今日もなんとかやっていけそう";
    sentiment = 0.12;
  }

  let reply = cleanJoinVoice(body, tailForVoice(age, sex));
  reply = applyChildSafe(sanitizeJargon(reply), age);
  return { reply, sentiment, source: "cf-worker-uzu" };
}

async function generateChatWithGemini(userMsg, p, env, apiKey, model) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const age = clampFloat(p.age_years, 0, 120, 24);
  const sexLabel = clampInt(p.sex, 0, 1, 0) === 0 ? "女性" : "男性";
  const childRule = age < 15
    ? "小学1〜3年までのやさしい漢字とひらがなだけで話す。難しい熟語は禁止。"
    : "自然な口語日本語で話す。";
  const sys = [
    `あなたは無人島の群島に流れ着いて暮らす漂着者「${sanitizeJargon(String(p.name || "島民").slice(0, 16))}」（${Math.floor(age)}歳・${sexLabel}）。`,
    childRule,
    "理論用語やシステム用語・数値ステータス・RPG用語は絶対に使わず、風・波・焚き火・木の実・丸木筏の暮らしの手触りだけで短く（40〜110文字）返す。"
  ].join("\n");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5500);
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: sys }] },
        contents: [{ role: "user", parts: [{ text: JSON.stringify({ state: p, incoming_voice: userMsg }) }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseJsonSchema: {
            type: "object",
            properties: {
              reply: { type: "string" },
              sentiment: { type: "number" }
            },
            required: ["reply", "sentiment"]
          }
        }
      }),
      signal: controller.signal
    });
    if (!res.ok) return null;
    const data = await res.json();
    const parsed = extractCandidateJson(data);
    if (!parsed?.reply) return null;
    return {
      reply: applyChildSafe(sanitizeJargon(parsed.reply), age),
      sentiment: clampFloat(parsed.sentiment, -1, 1, 0),
      source: model
    };
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function synthesizeChronicle(d) {
  const title = d.contacts > 0
    ? `第${d.year}年・帆がつないだ群島`
    : d.alive_islands === 0
      ? `第${d.year}年・静かな海の記録`
      : `第${d.year}年・${d.season}の航海メモ`;
  const parts = [
    `${d.alive_islands}/${d.island_count}の島に計${d.total_pop}人が暮らし、${d.fires}基の焚き火と${d.huts}軒の小屋が灯る。`,
    `これまで${d.births}人が生まれ、${d.deaths}人が石積みの墓標（${d.graves}基）の下に眠った。`
  ];
  if (d.voyages > 0) {
    parts.push(`丸木筏は${d.voyages}度海を渡り、初接触は${d.contacts}回、無人島への再上陸は${d.recolonizations}回を記録した。`);
  }
  const whisper = d.contacts > 0
    ? "「別の色の帆が水平線に浮かんだ朝、浜じゅうが潮風より先にざわめいた」"
    : "「入道雲が映る浅瀬の上を、白い海鳥だけが島と島の間へ渡っていく」";
  return {
    title: sanitizeJargon(title),
    note: sanitizeJargon(parts.join("")),
    whisper: sanitizeJargon(whisper),
    source: "cf-worker-L3"
  };
}

async function generateChronicleWithGemini(d, apiKey, model) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const prompt = [
    "あなたは海の観察者です。以下の群島データだけを根拠に、明るく叙情的な短い航海記を日本語JSONで書いてください。",
    "専門用語・システム用語・数値評価用語は一切禁止。",
    JSON.stringify(d)
  ].join("\n");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseJsonSchema: {
            type: "object",
            properties: {
              title: { type: "string" },
              note: { type: "string" },
              whisper: { type: "string" }
            },
            required: ["title", "note", "whisper"]
          }
        }
      }),
      signal: controller.signal
    });
    if (!res.ok) return null;
    const data = await res.json();
    const parsed = extractCandidateJson(data);
    if (!parsed?.title || !parsed?.note) return null;
    return {
      title: sanitizeJargon(parsed.title),
      note: sanitizeJargon(parsed.note),
      whisper: sanitizeJargon(parsed.whisper || ""),
      source: model
    };
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

const ASSET_MAP = {
  "/": { file: "index.html", contentType: "text/html; charset=utf-8" },
  "/index.html": { file: "index.html", contentType: "text/html; charset=utf-8" },
  "/drift_core.wasm": { file: "drift_core.wasm", contentType: "application/wasm" },
  "/vendor/three.module.min.js": { file: "vendor/three.module.min.js", contentType: "application/javascript; charset=utf-8" },
  "/css/drift.css": { file: "css/drift.css", contentType: "text/css; charset=utf-8" },
  "/js/protocol.js": { file: "js/protocol.js", contentType: "application/javascript; charset=utf-8" },
  "/js/naming.js": { file: "js/naming.js", contentType: "application/javascript; charset=utf-8" },
  "/js/voice.js": { file: "js/voice.js", contentType: "application/javascript; charset=utf-8" },
  "/js/dialogue.js": { file: "js/dialogue.js", contentType: "application/javascript; charset=utf-8" },
  "/js/sprites2d.js": { file: "js/sprites2d.js", contentType: "application/javascript; charset=utf-8" },
  "/js/audio.js": { file: "js/audio.js", contentType: "application/javascript; charset=utf-8" },
  "/js/storage.js": { file: "js/storage.js", contentType: "application/javascript; charset=utf-8" },
  "/js/renderer3d.js": { file: "js/renderer3d.js", contentType: "application/javascript; charset=utf-8" },
  "/js/main.js": { file: "js/main.js", contentType: "application/javascript; charset=utf-8" }
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const startMs = Date.now();

    if (url.pathname === "/api/health") {
      return Response.json({
        status: "ok",
        service: "drift-islands",
        version: "0.3.0",
        default_model: resolveModel(env, null),
        asset_ref: env.ASSET_GIT_REF || "main",
        llm_configured: Boolean(env.GEMINI_API_KEY),
        features: [
          "hd2d_threejs_watercolor_sprites",
          "close_up_companion_fullscreen",
          "binary_autosave_and_away_letter",
          "structure_and_grave_legacies",
          "procedural_ambient_soundscape",
          "seamless_caustics_ocean",
          "raft_voyages_and_first_contact",
          "spontaneous_36_trigger_voice",
          "child_safe_dialogue"
        ]
      });
    }

    if (url.pathname === "/api/chat") {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: corsHeaders("POST, OPTIONS") });
      }
      if (request.method !== "POST") {
        return Response.json({ error: "Method not allowed" }, { status: 405, headers: corsHeaders("POST, OPTIONS") });
      }
      const rl = checkRateLimit(request, "chat", 45, 60_000);
      if (!rl.allowed) {
        return Response.json({ error: "Too many requests", retry_after_sec: rl.retryAfterSec }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } });
      }
      let raw;
      try { raw = await request.json(); } catch (_) { return Response.json({ error: "Invalid JSON payload" }, { status: 400 }); }
      if (!raw || typeof raw.user_message !== "string" || !raw.user_message.trim() || !raw.perception || typeof raw.perception !== "object") {
        return Response.json({ error: "Invalid chat request" }, { status: 400, headers: corsHeaders("POST, OPTIONS") });
      }
      const userMsg = raw.user_message.trim().slice(0, 300);
      const model = resolveModel(env, raw.model);
      const apiKey = (typeof raw.api_key === "string" && raw.api_key.trim()) || env.GEMINI_API_KEY || "";
      const result = (apiKey ? await generateChatWithGemini(userMsg, raw.perception, env, apiKey, model) : null)
        || synthesizeOfflineChat(userMsg, raw.perception);
      console.log(JSON.stringify({ event: "drift_chat_turn", source: result.source, duration_ms: Date.now() - startMs }));
      return Response.json(result, { headers: { "Cache-Control": "no-store", ...corsHeaders("POST, OPTIONS") } });
    }

    if (url.pathname === "/api/chronicle") {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: corsHeaders("POST, OPTIONS") });
      }
      if (request.method !== "POST") {
        return Response.json({ error: "Method not allowed" }, { status: 405, headers: corsHeaders("POST, OPTIONS") });
      }
      const rl = checkRateLimit(request, "chronicle", 15, 60_000);
      if (!rl.allowed) {
        return Response.json({ error: "Too many requests", retry_after_sec: rl.retryAfterSec }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } });
      }
      let raw;
      try { raw = await request.json(); } catch (_) { return Response.json({ error: "Invalid JSON payload" }, { status: 400 }); }
      if (!raw || typeof raw !== "object") {
        return Response.json({ error: "Invalid chronicle payload" }, { status: 400, headers: corsHeaders("POST, OPTIONS") });
      }
      const digest = {
        year: clampInt(raw.year, 1, 100000, 1),
        season: sanitizeJargon(String(raw.season || "春").slice(0, 12)),
        total_pop: clampInt(raw.total_pop, 0, 10000, 0),
        alive_islands: clampInt(raw.alive_islands, 0, 10, 0),
        island_count: clampInt(raw.island_count, 1, 10, 3),
        fires: clampInt(raw.fires, 0, 1000, 0),
        huts: clampInt(raw.huts, 0, 2000, 0),
        graves: clampInt(raw.graves, 0, 5000, 0),
        births: clampInt(raw.births, 0, 100000, 0),
        deaths: clampInt(raw.deaths, 0, 100000, 0),
        voyages: clampInt(raw.voyages, 0, 100000, 0),
        contacts: clampInt(raw.contacts, 0, 1000, 0),
        recolonizations: clampInt(raw.recolonizations, 0, 1000, 0),
        weather: sanitizeJargon(String(raw.weather || "晴れ").slice(0, 16))
      };
      const model = resolveModel(env, raw.model);
      const apiKey = (typeof raw.api_key === "string" && raw.api_key.trim()) || env.GEMINI_API_KEY || "";
      const result = (apiKey ? await generateChronicleWithGemini(digest, apiKey, model) : null)
        || synthesizeChronicle(digest);
      console.log(JSON.stringify({ event: "drift_chronicle_written", year: digest.year, source: result.source, duration_ms: Date.now() - startMs }));
      return Response.json(result, { headers: { "Cache-Control": "no-store", ...corsHeaders("POST, OPTIONS") } });
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    const asset = ASSET_MAP[url.pathname];
    if (!asset) {
      return new Response("Not Found", { status: 404 });
    }

    const ref = env.ASSET_GIT_REF || "main";
    const etag = `"${ref}"`;
    const cacheControl = "public, max-age=0, s-maxage=3600, must-revalidate";
    if (request.headers.get("If-None-Match") === etag) {
      return new Response(null, { status: 304, headers: { "ETag": etag, "Cache-Control": cacheControl, "X-Drift-Asset-Source": ref } });
    }

    const cache = typeof caches !== "undefined" ? caches.default : null;
    const cacheKey = new Request(`${url.origin}${url.pathname}?v=${encodeURIComponent(ref)}`, { method: "GET" });
    if (cache) {
      const cached = await cache.match(cacheKey);
      if (cached) return cached;
    }

    const upstreamUrls = [
      `https://raw.githubusercontent.com/pra0909-hue/drift/${ref}/web/${asset.file}`,
      `https://cdn.jsdelivr.net/gh/pra0909-hue/drift@${ref}/web/${asset.file}`
    ];
    for (const upstream of upstreamUrls) {
      try {
        const up = await fetch(upstream, { cf: { cacheTtl: 3600, cacheEverything: true } });
        if (up.ok) {
          const resp = new Response(up.body, {
            status: 200,
            headers: {
              "Content-Type": asset.contentType,
              "Cache-Control": cacheControl,
              "ETag": etag,
              "X-Drift-Asset-Source": ref
            }
          });
          if (cache && ctx?.waitUntil) ctx.waitUntil(cache.put(cacheKey, resp.clone()));
          return resp;
        }
      } catch (_) {}
    }

    return new Response("DRIFT upstream asset temporarily unavailable", { status: 502 });
  }
};
