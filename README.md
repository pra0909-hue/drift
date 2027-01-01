# DRIFT v0.1 — 漂着群島テラリウム

同じ海の上に浮かぶ **3〜5つの無人島** へ、それぞれ **2〜3組（4〜6人）の漂着者** が流れ着き、人の手をほとんど介さず **暮らし・繁殖・絶滅・記憶** を繰り返す自律型サバイバル・テラリウムです。

STRATA の **川底理論（L0–L3 / SRP v6.0）** と **Markspace 型境界ガード（P40/P42）** の思想をそのまま引き継ぎ、**外部依存ゼロ（Rust + WASM + 生 WebGL2）** で構築されています。

## 主な特徴 (v0.1)

- **3〜5島のランダム群島生成 (`128×128`)**
  - 5つの地形アーキタイプ（`密林の島` / `岩礁の漁島` / `火山の肥沃島` / `霧の環礁島` / `枯れ草の荒島`）をシードごとに重複なく配置。
  - 島ごとに固有の日本語島名と、方言気質のカタカナ住民名を決定論的に生成。
- **サバイバル基盤と生きた生態系**
  - 湧き水、焚き火（燃料消費・雨や嵐による消火・薪での再点火）、住居の段階変化（`仮小屋 → 木組みの小屋 → 保存庫`）、石積みの墓標。
  - 浜辺に打ち上がる漂流物（`流木 / 古布・割れ壺 / 外来の種 / 他島の破片`）。
  - 採集と再生を繰り返す3層の植物（果樹・材木林・薬草）、浅瀬の魚群、島を跨いで滑空する海鳥、乱獲するとその島から二度と戻らない野生の獲物、火を恐れる森のけもの。
- **数値ゲージを持たない自然な世代交代**
  - 同じ焚き火や小屋のそばで過ごすうちに静かに共棲が始まり、約3季節の妊娠期間（歩幅の低下・相棒の帰巣傾向）を経て赤ん坊が誕生。
  - `乳児（親のそば） → 幼児 → 子ども → 大人 → 老いと墓標` の4段階成長と、血筋が重なりすぎた時のわずかな脆弱性。
  - ゴールやゲームオーバーはなく、人口0人になった島は廃墟と墓標を残して静かに無人化します。すべての島の灯が消えると、静かな「静かな海」のエピローグが表示されます。
- **一人へのフォーカスと UZU オフライン対話**
  - 32種のサバイバル連動ひとりごとトリガーと、近くの住民との直接会話（2ターン）。
  - 年齢×性別の8声質プロファイルと、子ども（15歳未満）向けの漢字平易化フィルター（漢字14文字以下）。
  - 話しかけた声は一時的な余韻として約27秒後に蒸発します。
- **最小介入と P40 災害ロック**
  - `漂流物` / `湧き水` / `海風` の3つのみ（余力 `3/3`）。
  - 台風・火山噴火・干ばつの間は介入がロックされ、SRP 側でも OOV 隔離（`skip_state = true`）が働きます。

## 構成

```text
drift/
├── Cargo.toml
├── crates/drift-core/
│   ├── src/
│   │   ├── rng.rs          # 決定論的 Mulberry32 + OU過程
│   │   ├── srp.rs          # SRP v6.0 固定小数点整数 Fast-Weight
│   │   ├── guard.rs        # P40/P42 境界ガード + Welford エンベロープ
│   │   ├── wasm_ffi.rs     # ゼロコピー WASM FFI エクスポート
│   │   ├── lib.rs          # 12種の決定論的テスト・30年分岐検証
│   │   └── world/          # archipelago / ecology / agents / focus / pack
├── web/
│   ├── index.html
│   ├── drift_core.wasm
│   ├── css/drift.css
│   └── js/                 # protocol / math / naming / voice / dialogue / shaders / renderer / main
└── scripts/
    ├── test_drift.mjs      # 契約・禁則語・32×8発話・子ども安全テスト
    └── bundle_preview.py   # 単一HTMLプレビュー生成
```

## ビルドと検証

```bash
# Rust 単体・30年分岐テスト (12/12)
cargo test --release -p drift-core -- --nocapture

# WASM ビルド
cargo build --release --target wasm32-unknown-unknown -p drift-core
cp target/wasm32-unknown-unknown/release/drift_core.wasm web/drift_core.wasm

# フロントエンド契約テスト & プレビュー生成
node scripts/test_drift.mjs
python3 scripts/bundle_preview.py

# ローカル確認
python3 -m http.server 8765 --directory web
```

## v0.2 以降の構想

- 筏による島間の航海・移住・初接触
- 任意設定の LLM 接続 / Cloudflare Workers デプロイ
- 島ごとの文化差（道具・語り口・伝承）のさらなる分岐

## ライセンス

MIT License © 2027 `pra0909-hue`
