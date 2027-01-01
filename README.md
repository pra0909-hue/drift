# DRIFT v0.3 — 漂着群島テラリウム（HD-2D 水彩×絵本）

同じ青い海の上に浮かぶ **3〜5つの無人島** へ **2〜3組（4〜6人）の漂着者** が流れ着き、1人の住民に寄り添う近景から暮らし・世代交代・丸木筏の往来を静かに眺められる **HD-2D 水彩×絵本テラリウム** です。

STRATA の **川底理論（L0–L3 / SRP v6.0）** と **Markspace 型境界ガード（P40/P42）** を備えた純 Rust/WASM コア（`drift-core`）を維持しつつ、描画は **Three.js（同梱 MIT r170）** の柔らかな光・リアルタイム影・波打ち際 × **手描き風 2D 水彩スプライト住民** へ刷新しました。

- **ライブデモ**: https://drift-islands.kas33.workers.dev

## v0.3 の主な進化

- **HD-2D 水彩×絵本ビジュアル（`renderer3d.js` + `sprites2d.js`）**
  - Three.js r170 の柔らかな `PCFSoftShadowMap` 影・朝昼夕夜で移ろう陽光・揺れる草花タフトカード・4灯の焚き火ポイントライト・入道雲スカイドーム・継ぎ目のないコースティクス海面。
  - 住民を **個体ごとの水彩 2D スプライトシート**（4フレーム：待機・歩行A/B・休息／温かなセピア線画・8種の髪型・染色衣装・スカーフ・乳児〜老人の体格差・白髪と杖・持ち物表示・実影投影）として描画。
- **無UIフルスクリーン絵画モード & 映画字幕風対話**
  - 常時表示は左上の静かな暦（`第N年・季節　朝/夕暮れ/夜`）と右下の小さな丸アイコン3個（環境音／全景切替／メニュー）のみ。
  - 住民をクリックした時だけ、画面下部に映画字幕・絵本風の対話UIが浮かびます。
- **ブラウザ内自動保存・留守中の遅延評価・置き手紙（`persist.rs` + `storage.js`）**
  - ログイン不要で `localStorage` へバイナリ自動保存（`DRFT v3`）。再訪時はリアル1日＝約1季節（最大1.5年分で頭打ち）の遅延評価を走らせ、留守中の出来事を1〜2行の **「置き手紙」** としてそっと表示。
  - 普段の時間進行は「1日＝約5分」の心地よいペース（60fps スムーズ補間）。メニュー内に「次の朝へ／次の季節へ／＋1年だけ進める」を収納。
- **島に残る名残（レガシー）**
  - 焚き火・仮小屋・小屋・保存庫・石積みの墓標に、作った人／眠った人の名前・年・享年・死因を記録。カーソルを合わせる／触れると「〇〇が第4年に組んだ小屋」のように一行浮かびます。
- **控えめな Web Audio 環境音（`audio.js`）**
  - 外部音声ファイル不要。波音・風雨・焚き火のパチパチ音・遠くの海鳥・夜の虫音を生成（ワンタップでON/OFF）。

## 構成

```text
drift/
├── Cargo.toml                  # strip=true / lto=true / opt-level="z"
├── wrangler.jsonc              # Cloudflare Workers (drift-islands, logs+traces)
├── crates/drift-core/src/      # 純 Rust/WASM コア（16/16 テスト）
│   └── world/                  # archipelago / ecology / agents / voyages / focus / pack / persist
├── worker/index.js             # /api/health, /api/chat, /api/chronicle & edge cache assets
├── web/
│   ├── index.html
│   ├── drift_core.wasm         # 186KB stripped
│   ├── vendor/three.module.min.js  # Three.js r170 (MIT License, same-origin)
│   ├── css/drift.css
│   └── js/                     # protocol / naming / voice / dialogue / sprites2d / audio / storage / renderer3d / main
└── scripts/
    ├── test_drift.mjs          # 契約・禁則語・レガシー・置き手紙・36×8発話・GLSL3精度テスト
    ├── test_worker.mjs         # Cloudflare Worker API ユニットテスト
    └── bundle_preview.py       # 単一HTMLプレビュー生成 (drift_v03_preview.html)
```

## ビルドと検証

```bash
cargo test --release -p drift-core -- --nocapture
cargo build --release --target wasm32-unknown-unknown -p drift-core
cp target/wasm32-unknown-unknown/release/drift_core.wasm web/drift_core.wasm
node scripts/test_drift.mjs
node scripts/test_worker.mjs
python3 scripts/bundle_preview.py
```

## ライセンス・謝辞

- 本プロジェクト: MIT License © 2027 `pra0909-hue`
- 同梱ライブラリ: Three.js r170 (`web/vendor/three.module.min.js`) — MIT License © 2010–2024 three.js authors
