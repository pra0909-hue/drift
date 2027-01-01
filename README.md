# DRIFT v0.2.1 — 漂着群島テラリウム

同じ青い海の上に浮かぶ **3〜5つの無人島** へ **2〜3組（4〜6人）の漂着者** が流れ着き、人の手をほとんど介さず **暮らし・繁殖・丸木筏の航海・初接触・絶滅と再上陸** を繰り返す自律型サバイバル・テラリウムです。

STRATA の **川底理論（L0–L3 / SRP v6.0）** と **Markspace 型境界ガード（P40/P42）** の思想を引き継ぎ、**外部依存ゼロ（Rust + WASM + 生 WebGL2 + Cloudflare Workers）** で構築されています。

- **ライブデモ**: https://drift-islands.kas33.workers.dev

## v0.2.1 の主な改善

- **高FPS化（カクつき解消）**: 静止・実時間アイドルの `O(1)` ステップ化、森林・花草・岩の静的 GPU VBO キャッシュ、20面体スムーズパフ、Uniform ロケーション事前キャッシュ、Early-Z スカイドーム描画、`32×32` 海面メッシュ、WebGL DPR `1.5` 上限、DOM カード差分更新、非アクティブ時のグラフ描画スキップ。
- **広大な海峡 & ミニチュア比率**: `192×192` グリッドへ拡張し、島どうしの間隔を `r_i + r_j + 24` 単位以上確保。島半径 `16.2〜23.5`・標高 `11.5×` に対し、人物・小屋・樹木・筏を約 `0.50` 単位の調和したスケールへ調整（ズーム範囲 `8〜280`）。
- **開閉可能な右情報バー**: 右上の「`畳む ⟩`」で情報バーを滑らかに収納し、全幅ビューで海と群島を眺められます（収納中は `⟨ 情報（注目中の名前）` から即座に復帰）。
- **語尾と雨粒の自然化**: 「ってねね。」「頃かよ。」などの二重語尾を `voice.js` / `worker/index.js` 両方で防止し、嵐の雨粒を不規則な斜めストリーク化。

## v0.2 の主な進化

- **スタジオジブリ風の絵画的 WebGL2 ビジュアル**
  - 青空と季節風に流れる立体的な **入道雲（fBM）**、黄昏の茜グラデーション、満天の星空。
  - クリーム色の暖かな日差しと青緑の影で描く **3段階セルシェーディング**、風に波打つ草原、筆致風の微細テクスチャ。
  - うねる海面、浅瀬でゆらめく **コースティクス（集光模様）**、二重の白い波打ち際フォーム、アニメ調の陽光きらめき。
  - 滑らかな多面体パフによる丸みのある広葉樹・果樹・花草・苔むした岩、藁ぶき小屋と **夜に灯る琥珀色の窓**、立ち上る焚き火の煙、羽ばたく白い海鳥、昼の風の粒子・斜めの雨・夜の蛍。
- **丸木筏の航海・初接触・無人島への再上陸**
  - 成長した島（または他島の破片を拾った島）から、帆に島ごとの色帯を張った **丸木筏** が出航。
  - 別の島へ着岸すると **初接触** が年表に刻まれ、無人化した島へ着くと再び焚き火が灯る **再上陸** が発生します。
- **36トリガーの自発発話 & Cloudflare Worker AI プロキシ**
  - 筏の出航・航海・初接触・再上陸を含む36種のひとりごとトリガー × 8声質プロファイル（15歳未満の漢字14字制限）。
  - `/api/chat`・`/api/chronicle` を Cloudflare Worker に実装（未設定時は高品質オフライン決定論応答。任意で自分の Gemini API キーをブラウザ内保存可能、デフォルトモデル `gemini-4-hydrogen`）。
- **日中の明るいデフォルト時刻（`10:30`）**
  - 初期表示や `＋1年` / `＋10年` 進化後が澄んだ朝の光（`10:30`）に着地するよう調整。

## 構成

```text
drift/
├── Cargo.toml                  # strip=true / lto=true / opt-level="z"
├── wrangler.jsonc              # Cloudflare Workers (drift-islands, logs+traces)
├── crates/drift-core/
│   ├── src/
│   │   ├── rng.rs              # 決定論的 Mulberry32 + OU過程
│   │   ├── srp.rs              # SRP v6.0 固定小数点整数 Fast-Weight
│   │   ├── guard.rs            # P40/P42 境界ガード + Welford エンベロープ
│   │   ├── wasm_ffi.rs         # ゼロコピー WASM FFI エクスポート
│   │   ├── lib.rs              # 14種の決定論的テスト・30年分岐検証
│   │   └── world/              # archipelago / ecology / agents / voyages / focus / pack
├── worker/
│   └── index.js                # /api/health, /api/chat, /api/chronicle & edge cache assets
├── web/
│   ├── index.html
│   ├── drift_core.wasm         # 163KB stripped
│   ├── css/drift.css
│   └── js/                     # protocol / math / naming / voice / dialogue / shaders / renderer / main
└── scripts/
    ├── test_drift.mjs          # 契約・禁則語・36×8発話・GLSL精度テスト
    ├── test_worker.mjs         # Cloudflare Worker API ユニットテスト
    └── bundle_preview.py       # 単一HTMLプレビュー生成
```

## ビルドと検証

```bash
# Rust 単体・30年分岐テスト (14/14)
cargo test --release -p drift-core -- --nocapture

# WASM ビルド (163KB)
cargo build --release --target wasm32-unknown-unknown -p drift-core
cp target/wasm32-unknown-unknown/release/drift_core.wasm web/drift_core.wasm

# フロントエンド / Worker テスト & プレビュー生成
node scripts/test_drift.mjs
node scripts/test_worker.mjs
python3 scripts/bundle_preview.py
```

## ライセンス

MIT License © 2027 `pra0909-hue`
