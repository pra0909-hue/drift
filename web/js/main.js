// DRIFT v0.2.1 — Main Application Loop (zero dependencies)

import {
  DRIFT_GRID, TELEMETRY_LEN, ISLAND_STRIDE, TILE_STRIDE, STRUCT_STRIDE, FLOTSAM_STRIDE,
  AGENT_STRIDE, WILDLIFE_STRIDE, FOCUS_LEN, CHRONICLE_STRIDE, OVERHEARD_LEN, RAFT_STRIDE,
  T_YEAR, T_SEASON, T_TOTAL_POP, T_ALIVE_ISLANDS, T_ISLAND_COUNT, T_TOTAL_FIRES,
  T_TOTAL_HUTS, T_TOTAL_GRAVES, T_TOTAL_BIRTHS, T_TOTAL_DEATHS, T_TOTAL_PREY,
  T_TOTAL_BEASTS, T_TOTAL_FLOTSAM, T_WEATHER_KIND, T_DISASTER_ACTIVE, T_DISASTER_KIND,
  T_DISASTER_ISLAND, T_GUARD_BLOCKED, T_PEBBLE_BUDGET, T_SRP_OOV, T_ALL_EXTINCT,
  T_EPILOGUE_YEAR, T_LAST_SURVIVOR_SEED, T_LAST_SURVIVOR_AGE, T_DAY_SECONDS,
  T_ACTIVE_RAFTS, T_TOTAL_VOYAGES, T_TOTAL_FIRST_CONTACTS, T_TOTAL_RECOLONIZATIONS,
  ISL_ARCH, ISL_CX, ISL_CY, ISL_POP, ISL_PEAK_POP, ISL_FIRES, ISL_HUTS, ISL_PREY,
  ISL_ALIVE, ISL_MAX_GEN, ISL_NAME_SEED, ISL_CONTACTS, ISL_VOYAGES,
  ARCH_BADGES, ARCH_NAMES, SEASON_NAMES, WEATHER_NAMES, DISASTER_NAMES,
} from './protocol.js';
import { islandDisplayName, castawayName, driftShortTime, formatChronicleLine } from './naming.js';
import { CastawayDialogueUZU } from './dialogue.js';
import { DriftRenderer } from './renderer.js';

const $ = (id) => document.getElementById(id);

class DriftApp {
  constructor() {
    this.wasm = null;
    this.ptr = 0;
    this.renderer = null;
    this.dialogue = null;
    this.speedMult = 1;
    this.selectedTool = 0;
    this.history = [];
    this.lastHistYear = 0;
    this.lastChartLen = -1;
    this.lastFrameMs = 0;
    this.lastUiMs = 0;
    this.lastFloraMs = 0;
    this.lastChronSeq = -1;
    this.terrainDirty = true;
    this.islandCardNodes = [];
    this.dragging = false;
    this.dragMoved = false;
    this.lastPointer = [0, 0];
    this.epilogueDismissed = false;
  }

  _getAiConfig() {
    try {
      return {
        apiKey: localStorage.getItem('drift_gemini_key') || '',
        model: localStorage.getItem('drift_gemini_model') || 'gemini-4-hydrogen',
      };
    } catch (_) {
      return { apiKey: '', model: 'gemini-4-hydrogen' };
    }
  }

  async init() {
    let bytes;
    if (typeof window.__DRIFT_WASM_BASE64__ === 'string' && window.__DRIFT_WASM_BASE64__.length > 0) {
      const bin = atob(window.__DRIFT_WASM_BASE64__);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      bytes = arr.buffer;
    } else {
      const resp = await fetch('./drift_core.wasm');
      if (!resp.ok) throw new Error('WASM load failed: ' + resp.status);
      bytes = await resp.arrayBuffer();
    }
    const { instance } = await WebAssembly.instantiate(bytes, {});
    this.wasm = instance.exports;

    this.renderer = new DriftRenderer($('glCanvas'), $('hudCanvas'));
    this.dialogue = new CastawayDialogueUZU({
      focusEmpty: $('focusEmpty'),
      focusCard: $('focusCard'),
      focusName: $('focusName'),
      focusSub: $('focusSub'),
      focusBody: $('focusBody'),
      focusMood: $('focusMood'),
      focusAct: $('focusAct'),
      focusPartner: $('focusPartner'),
      focusVortex: $('focusVortex'),
      autoSpeakBtn: $('autoSpeakBtn'),
      chatLog: $('chatLog'),
    }, {
      onSendVoice: (s) => this.wasm.drift_focus_receive_voice(this.ptr, s),
      onJumpAgent: (id) => this.jumpToAgent(id),
      onShowBubble: (b) => this.renderer.addBubble(b),
      onUpdateTicker: (txt) => {
        const el = $('spontTicker');
        if (!el) return;
        if (txt) {
          el.textContent = txt;
          el.classList.add('show');
        } else {
          el.classList.remove('show');
        }
      },
    });

    const cfg = this._getAiConfig();
    if ($('aiKeyInput')) $('aiKeyInput').value = cfg.apiKey;
    if ($('aiModelSelect')) $('aiModelSelect').value = cfg.model;

    this._bindEvents();
    this.createWorld(Number($('seedInput').value) || 2027);
    this.lastFrameMs = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  createWorld(seed) {
    if (this.ptr) this.wasm.drift_destroy(this.ptr);
    this.ptr = this.wasm.drift_create(seed >>> 0, DRIFT_GRID);
    this.history = [];
    this.lastHistYear = 0;
    this.lastChronSeq = -1;
    this.terrainDirty = true;
    this.epilogueDismissed = false;
    $('seaEpilogue').classList.remove('show');
    if ($('journalList')) $('journalList').innerHTML = '';
    this.dialogue.resetForNewFocus(new Float64Array(FOCUS_LEN));
    this.renderer.focusOverview();
    const snap = this._readSnapshot();
    this.renderer.updateTerrain(snap.tiles, snap.islands);
    this.renderer.updateFlora(snap.tiles);
    this.terrainDirty = false;
    this.lastFloraMs = performance.now();
    this.lastChartLen = -1;
    this._islandCardNodes = [];
    this._recordHistory(snap);
    this._refreshUi(snap, performance.now());
  }

  _setDrawerCollapsed(collapsed) {
    document.body.classList.toggle('drawer-collapsed', Boolean(collapsed));
  }

  _updateDrawerOpenLabel(snap) {
    const btn = $('drawerOpenBtn');
    if (!btn) return;
    const active = snap && snap.focus && snap.focus[0] > 0.5;
    const nm = active ? ($('focusName')?.textContent || '').trim() : '';
    btn.textContent = nm && nm !== '—' ? `⟨ 情報（${nm}）` : '⟨ 情報';
  }

  _readSnapshot() {
    const w = this.wasm;
    const p = this.ptr;
    const mem = w.memory.buffer;
    const telPtr = w.drift_telemetry_ptr(p);
    const islPtr = w.drift_island_ptr(p);
    const islCount = w.drift_island_count(p);
    const tilePtr = w.drift_tile_ptr(p);
    const stPtr = w.drift_struct_ptr(p);
    const stCount = w.drift_struct_count(p);
    const flPtr = w.drift_flotsam_ptr(p);
    const flCount = w.drift_flotsam_count(p);
    const agPtr = w.drift_agent_ptr(p);
    const agCount = w.drift_agent_count(p);
    const wlPtr = w.drift_wildlife_ptr(p);
    const wlCount = w.drift_wildlife_count(p);
    const rfPtr = w.drift_raft_ptr(p);
    const rfCount = w.drift_raft_count(p);
    const focPtr = w.drift_focus_ptr(p);
    const chPtr = w.drift_chronicle_ptr(p);
    const chCount = w.drift_chronicle_count(p);
    const ovPtr = w.drift_overheard_ptr(p);

    return {
      telemetry: new Float64Array(mem, telPtr, TELEMETRY_LEN),
      islands: new Float64Array(mem, islPtr, islCount * ISLAND_STRIDE),
      islandCount: islCount,
      tiles: new Float32Array(mem, tilePtr, DRIFT_GRID * DRIFT_GRID * TILE_STRIDE),
      structs: new Float32Array(mem, stPtr, stCount * STRUCT_STRIDE),
      structCount: stCount,
      flotsam: new Float32Array(mem, flPtr, flCount * FLOTSAM_STRIDE),
      flotsamCount: flCount,
      agents: new Float32Array(mem, agPtr, agCount * AGENT_STRIDE),
      agentCount: agCount,
      wildlife: new Float32Array(mem, wlPtr, wlCount * WILDLIFE_STRIDE),
      wildlifeCount: wlCount,
      rafts: new Float32Array(mem, rfPtr, rfCount * RAFT_STRIDE),
      raftCount: rfCount,
      focus: new Float64Array(mem, focPtr, FOCUS_LEN),
      chronicle: new Float64Array(mem, chPtr, chCount * CHRONICLE_STRIDE),
      chronicleCount: chCount,
      overheard: new Float64Array(mem, ovPtr, OVERHEARD_LEN),
    };
  }

  _switchTab(tabName) {
    document.querySelectorAll('.tab-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tabName);
    });
    document.querySelectorAll('.tab-panel').forEach((p) => {
      p.classList.toggle('active', p.id === `tab-${tabName}`);
    });
    if (tabName === 'ecology') {
      this._drawChart();
      this.lastChartLen = this.history.length;
    }
  }

  jumpToAgent(id) {
    if (!this.wasm.drift_focus_by_id(this.ptr, id)) return;
    this.renderer.followFocus = true;
    this.renderer.distance = 17.5;
    this._switchTab('dialogue');
    const snap = this._readSnapshot();
    this.dialogue.updateFromState(snap.focus, snap.telemetry, snap.overheard, performance.now(), true);
    this._updateDrawerOpenLabel(snap);
  }

  _recordHistory(snap) {
    const yr = Math.round(snap.telemetry[T_YEAR]);
    if (yr === this.lastHistYear && this.history.length > 0) return;
    this.lastHistYear = yr;
    const pops = [];
    for (let i = 0; i < snap.islandCount; i++) {
      pops.push(Math.round(snap.islands[i * ISLAND_STRIDE + ISL_POP]));
    }
    this.history.push({ year: yr, total: Math.round(snap.telemetry[T_TOTAL_POP]), pops });
    if (this.history.length > 80) this.history.shift();
  }

  _drawChart() {
    const cv = $('archChart');
    if (!cv) return;
    const ctx = cv.getContext('2d');
    const w = cv.width, h = cv.height;
    ctx.clearRect(0, 0, w, h);
    if (this.history.length < 2) {
      ctx.fillStyle = '#c2d4d8';
      ctx.font = '11px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText('年を重ねると群島の推移が描かれます', w * 0.5, h * 0.5);
      return;
    }
    let maxP = 12;
    for (const pt of this.history) {
      for (const p of pt.pops) maxP = Math.max(maxP, p);
    }
    const colors = ['#62d18e', '#6cb6ee', '#f29563', '#b89ff0', '#f2cf8d'];
    const nIsl = this.history[0].pops.length;
    const pad = 14;
    for (let i = 0; i < nIsl; i++) {
      ctx.strokeStyle = colors[i % colors.length];
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let k = 0; k < this.history.length; k++) {
        const x = pad + (k / (this.history.length - 1)) * (w - pad * 2);
        const y = h - pad - ((this.history[k].pops[i] || 0) / maxP) * (h - pad * 2);
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  async _writeJournalEntry() {
    const btn = $('journalBtn');
    if (!btn) return;
    btn.disabled = true;
    btn.textContent = '綴り中…';
    const snap = this._readSnapshot();
    const t = snap.telemetry;
    const payload = {
      year: Math.round(t[T_YEAR]),
      season: SEASON_NAMES[Math.round(t[T_SEASON])] || '春',
      total_pop: Math.round(t[T_TOTAL_POP]),
      alive_islands: Math.round(t[T_ALIVE_ISLANDS]),
      island_count: Math.round(t[T_ISLAND_COUNT]),
      fires: Math.round(t[T_TOTAL_FIRES]),
      huts: Math.round(t[T_TOTAL_HUTS]),
      graves: Math.round(t[T_TOTAL_GRAVES]),
      births: Math.round(t[T_TOTAL_BIRTHS]),
      deaths: Math.round(t[T_TOTAL_DEATHS]),
      voyages: Math.round(t[T_TOTAL_VOYAGES]),
      contacts: Math.round(t[T_TOTAL_FIRST_CONTACTS]),
      recolonizations: Math.round(t[T_TOTAL_RECOLONIZATIONS]),
      weather: WEATHER_NAMES[Math.round(t[T_WEATHER_KIND])] || '晴れ',
      api_key: this._getAiConfig().apiKey,
      model: this._getAiConfig().model,
    };

    let entry = null;
    if (/^https?:$/.test(window.location.protocol)) {
      try {
        const res = await fetch('/api/chronicle', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (res.ok) entry = await res.json();
      } catch (_) {}
    }
    if (!entry) {
      entry = {
        title: `第${payload.year}年の航海メモ`,
        note: `${payload.alive_islands}/${payload.island_count}の島に${payload.total_pop}人が暮らす。焚き火${payload.fires}、小屋${payload.huts}、墓標${payload.graves}。丸木筏の航海${payload.voyages}回、島どうしの初接触${payload.contacts}回。`,
        whisper: '「白い入道雲の下を、今日も海鳥が渡っていく」',
      };
    }

    const jl = $('journalList');
    if (jl) {
      const card = document.createElement('div');
      card.className = 'chron-line journal';
      card.innerHTML = `<strong>${entry.title}</strong><br />${entry.note}${entry.whisper ? `<br /><span style="color:#d4e4e8;">${entry.whisper}</span>` : ''}`;
      jl.prepend(card);
      while (jl.children.length > 6) jl.removeChild(jl.lastChild);
    }
    btn.disabled = false;
    btn.textContent = '🌊 航海記を綴る';
  }

  _refreshUi(snap, nowMs) {
    const t = snap.telemetry;
    const yr = Math.round(t[T_YEAR]);
    const sea = Math.round(t[T_SEASON]);
    const wk = Math.round(t[T_WEATHER_KIND]);
    const pop = Math.round(t[T_TOTAL_POP]);
    const aliveIsl = Math.round(t[T_ALIVE_ISLANDS]);
    const islCount = Math.round(t[T_ISLAND_COUNT]);
    const disActive = t[T_DISASTER_ACTIVE] > 0.5;
    const budget = Math.round(t[T_PEBBLE_BUDGET]);

    $('calLabel').textContent = `第${yr}年・${SEASON_NAMES[sea] || '春'} ${driftShortTime(t[T_DAY_SECONDS])}`;
    $('weatherPill').textContent = WEATHER_NAMES[wk] || '晴れ';
    $('popPill').textContent = `生存 ${pop}人`;
    $('mAliveIsl').textContent = `${aliveIsl}/${islCount}`;
    $('mFires').textContent = String(Math.round(t[T_TOTAL_FIRES]));
    $('mGraves').textContent = String(Math.round(t[T_TOTAL_GRAVES]));
    $('budgetBadge').textContent = `余力 ${budget}/3`;
    $('lockBadge').style.display = disActive ? 'inline-block' : 'none';
    document.querySelectorAll('.tool-btn').forEach((b) => {
      b.disabled = disActive || budget < 1;
      if (disActive) b.classList.remove('active');
    });

    const db = $('disasterBanner');
    if (disActive) {
      const dk = DISASTER_NAMES[Math.round(t[T_DISASTER_KIND])] || '災害';
      const di = Math.round(t[T_DISASTER_ISLAND]);
      const nm = di >= 0 && di < snap.islandCount
        ? islandDisplayName(snap.islands[di * ISLAND_STRIDE + ISL_NAME_SEED] >>> 0, snap.islands[di * ISLAND_STRIDE + ISL_ARCH], di)
        : '群島';
      db.textContent = `🔒 ${nm}で${dk}が発生中（介入ロック）`;
      db.classList.add('show');
    } else {
      db.classList.remove('show');
    }

    // Island cards (zero-thrash: create DOM once per world / island count, mutate in place)
    const il = $('islandList');
    if (this.islandCardNodes.length !== snap.islandCount) {
      il.innerHTML = '';
      this.islandCardNodes = [];
      for (let i = 0; i < snap.islandCount; i++) {
        const card = document.createElement('div');
        card.className = 'island-card';
        card.innerHTML = `
          <div class="isl-head">
            <span class="isl-title"></span>
            <span class="isl-arch"></span>
          </div>
          <div class="isl-stats">
            <span class="s-pop"></span>
            <span class="s-fire"></span>
            <span class="s-hut"></span>
            <span class="s-prey"></span>
            <span class="s-gen"></span>
            <span class="s-voy" style="display:none;"></span>
          </div>
          <div class="isl-actions">
            <button type="button" class="isl-cam-btn">寄る</button>
            <button type="button" class="isl-foc-btn">一人を注目</button>
          </div>
        `;
        const entry = {
          card,
          title: card.querySelector('.isl-title'),
          arch: card.querySelector('.isl-arch'),
          sPop: card.querySelector('.s-pop'),
          sFire: card.querySelector('.s-fire'),
          sHut: card.querySelector('.s-hut'),
          sPrey: card.querySelector('.s-prey'),
          sGen: card.querySelector('.s-gen'),
          sVoy: card.querySelector('.s-voy'),
          focBtn: card.querySelector('.isl-foc-btn'),
          cx: 0,
          cy: 0,
        };
        card.querySelector('.isl-cam-btn').addEventListener('click', (e) => {
          e.stopPropagation();
          this.renderer.focusIsland(entry.cx, entry.cy);
        });
        entry.focBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const fid = this.wasm.drift_focus_island_rep(this.ptr, i);
          if (fid) {
            this.renderer.followFocus = true;
            this.renderer.distance = 17.5;
            $('followBtn')?.classList.add('active');
            this._setDrawerCollapsed(false);
            this._switchTab('dialogue');
            this._refreshUi(this._readSnapshot(), performance.now());
          }
        });
        card.addEventListener('click', () => this.renderer.focusIsland(entry.cx, entry.cy));
        il.appendChild(card);
        this.islandCardNodes.push(entry);
      }
    }
    for (let i = 0; i < snap.islandCount; i++) {
      const o = i * ISLAND_STRIDE;
      const arch = Math.round(snap.islands[o + ISL_ARCH]);
      const cx = snap.islands[o + ISL_CX], cy = snap.islands[o + ISL_CY];
      const ipop = Math.round(snap.islands[o + ISL_POP]);
      const peak = Math.round(snap.islands[o + ISL_PEAK_POP]);
      const fires = Math.round(snap.islands[o + ISL_FIRES]);
      const huts = Math.round(snap.islands[o + ISL_HUTS]);
      const prey = Math.round(snap.islands[o + ISL_PREY]);
      const alive = snap.islands[o + ISL_ALIVE] > 0.5;
      const maxGen = Math.round(snap.islands[o + ISL_MAX_GEN]);
      const contacts = snap.islands[o + ISL_CONTACTS] | 0;
      const voyages = Math.round(snap.islands[o + ISL_VOYAGES]);
      const nm = islandDisplayName(snap.islands[o + ISL_NAME_SEED] >>> 0, arch, i);

      const node = this.islandCardNodes[i];
      node.cx = cx;
      node.cy = cy;
      node.card.className = `island-card${alive ? '' : ' extinct'}`;
      node.title.textContent = `${ARCH_BADGES[arch] || '🏝'} ${nm}${contacts > 0 ? ' ⛵' : ''}`;
      node.arch.textContent = ARCH_NAMES[arch] || '';
      node.sPop.textContent = alive ? `${ipop}人（最高${peak}）` : `無人（最盛期${peak}）`;
      node.sFire.textContent = `🔥${fires}`;
      node.sHut.textContent = `⌂${huts}`;
      node.sPrey.textContent = `獲物${prey}`;
      node.sGen.textContent = `第${maxGen || 1}世代`;
      if (voyages > 0) {
        node.sVoy.style.display = 'inline';
        node.sVoy.textContent = `⛵${voyages}`;
      } else {
        node.sVoy.style.display = 'none';
      }
      node.focBtn.style.display = alive ? 'inline-block' : 'none';
    }

    // Chronicle
    if (snap.chronicleCount > 0) {
      const topSeq = snap.chronicle[0];
      if (topSeq !== this.lastChronSeq) {
        this.lastChronSeq = topSeq;
        const cl = $('chronicleList');
        cl.innerHTML = '';
        const islArr = [];
        for (let i = 0; i < snap.islandCount; i++) {
          const o = i * ISLAND_STRIDE;
          islArr.push({ nameSeed: snap.islands[o + ISL_NAME_SEED] >>> 0, archetype: Math.round(snap.islands[o + ISL_ARCH]) });
        }
        for (let i = 0; i < snap.chronicleCount; i++) {
          const o = i * CHRONICLE_STRIDE;
          const entry = {
            seq: snap.chronicle[o],
            year: Math.round(snap.chronicle[o + 1]),
            islandId: Math.round(snap.chronicle[o + 2]),
            kind: Math.round(snap.chronicle[o + 3]),
            actorId: Math.round(snap.chronicle[o + 4]),
            actorNameSeed: snap.chronicle[o + 5] >>> 0,
            actorAge: snap.chronicle[o + 6],
            extra: Math.round(snap.chronicle[o + 7]),
          };
          const row = document.createElement('div');
          const cls = (entry.kind === 8 || entry.kind === 9) ? ' extinct'
            : (entry.kind === 10 || entry.kind === 11 || entry.kind === 12) ? ' voyage' : '';
          row.className = `chron-line${cls}`;
          row.textContent = formatChronicleLine(entry, islArr);
          cl.appendChild(row);
        }
      }
    }

    // Ecology metrics & chart (redraw chart only when active tab and history changed)
    if ($('ecoVoyage')) {
      $('ecoVoyage').textContent = `${Math.round(t[T_TOTAL_VOYAGES])} / ${Math.round(t[T_TOTAL_FIRST_CONTACTS])} / ${Math.round(t[T_TOTAL_RECOLONIZATIONS])}`;
    }
    $('ecoPrey').textContent = String(Math.round(t[T_TOTAL_PREY]));
    $('ecoBeasts').textContent = String(Math.round(t[T_TOTAL_BEASTS]));
    $('ecoFlotsam').textContent = String(Math.round(t[T_TOTAL_FLOTSAM]));
    $('ecoBD').textContent = `${Math.round(t[T_TOTAL_BIRTHS])} / ${Math.round(t[T_TOTAL_DEATHS])}`;
    $('ecoHuts').textContent = String(Math.round(t[T_TOTAL_HUTS]));
    $('ecoGuard').textContent = `${Math.round(t[T_GUARD_BLOCKED])} / ${Math.round(t[T_SRP_OOV])}`;
    if ($('tab-ecology')?.classList.contains('active') && this.history.length !== this.lastChartLen) {
      this._drawChart();
      this.lastChartLen = this.history.length;
    }

    if (t[T_ALL_EXTINCT] > 0.5 && !this.epilogueDismissed) {
      const epYr = Math.round(t[T_EPILOGUE_YEAR]);
      const ls = castawayName(t[T_LAST_SURVIVOR_SEED] >>> 0, 0, 0);
      const la = Math.round(t[T_LAST_SURVIVOR_AGE]);
      $('epilogueLine').textContent = `第${epYr}年、すべての島から最後の焚き火が消えました。`;
      $('epilogueDetail').textContent = `最後に眠ったのは ${ls}（${la}歳）。累計誕生 ${Math.round(t[T_TOTAL_BIRTHS])}人、残された墓標 ${Math.round(t[T_TOTAL_GRAVES])}基。`;
      $('seaEpilogue').classList.add('show');
    }

    this.dialogue.updateFromState(snap.focus, snap.telemetry, snap.overheard, nowMs, true);
    this._updateDrawerOpenLabel(snap);
  }

  _bindEvents() {
    window.addEventListener('resize', () => this.renderer.resize());

    $('drawerCloseBtn')?.addEventListener('click', () => this._setDrawerCollapsed(true));
    $('drawerOpenBtn')?.addEventListener('click', () => this._setDrawerCollapsed(false));

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => this._switchTab(btn.dataset.tab));
    });

    document.querySelectorAll('.gear-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.speedMult = Number(btn.dataset.speed) || 0;
        document.querySelectorAll('.gear-btn').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

    const runFF = (years) => {
      this.wasm.drift_fast_forward_years(this.ptr, years);
      this.terrainDirty = true;
      const snap = this._readSnapshot();
      this.renderer.updateTerrain(snap.tiles, snap.islands);
      this.renderer.updateFlora(snap.tiles);
      this.terrainDirty = false;
      this.lastFloraMs = performance.now();
      this._recordHistory(snap);
      this._refreshUi(snap, performance.now());
    };
    $('ff1Btn').addEventListener('click', () => runFF(1));
    $('ff10Btn').addEventListener('click', () => runFF(10));

    $('newSeaBtn').addEventListener('click', () => {
      const nextSeed = (Number($('seedInput').value) + 1) || Math.floor(Math.random() * 99999 + 1);
      $('seedInput').value = String(nextSeed);
      this.createWorld(nextSeed);
    });
    $('epilogueNewBtn').addEventListener('click', () => {
      const nextSeed = Math.floor(Math.random() * 99999 + 1);
      $('seedInput').value = String(nextSeed);
      this.createWorld(nextSeed);
    });

    $('overviewBtn').addEventListener('click', () => this.renderer.focusOverview());
    $('followBtn').addEventListener('click', () => {
      this.renderer.followFocus = !this.renderer.followFocus;
      $('followBtn').classList.toggle('active', this.renderer.followFocus);
    });
    const pickFocus = () => {
      const id = this.wasm.drift_focus_pick_interesting(this.ptr);
      if (id) {
        this.renderer.followFocus = true;
        this.renderer.distance = 17.5;
        $('followBtn').classList.add('active');
        this._setDrawerCollapsed(false);
        this._switchTab('dialogue');
        this._refreshUi(this._readSnapshot(), performance.now());
      }
    };
    $('pickFocusBtn').addEventListener('click', pickFocus);
    $('pickNextBtn').addEventListener('click', pickFocus);
    $('clearFocusBtn').addEventListener('click', () => {
      this.wasm.drift_focus_clear(this.ptr);
      this.renderer.followFocus = false;
      $('followBtn').classList.remove('active');
      this._refreshUi(this._readSnapshot(), performance.now());
    });
    $('autoSpeakBtn').addEventListener('click', () => this.dialogue.toggleAutoSpeak());
    if ($('aiCfgBtn')) {
      $('aiCfgBtn').addEventListener('click', () => $('aiConfigBox')?.classList.toggle('show'));
    }
    if ($('aiKeyInput')) {
      $('aiKeyInput').addEventListener('change', (e) => {
        try { localStorage.setItem('drift_gemini_key', e.target.value.trim()); } catch (_) {}
      });
    }
    if ($('aiModelSelect')) {
      $('aiModelSelect').addEventListener('change', (e) => {
        try { localStorage.setItem('drift_gemini_model', e.target.value); } catch (_) {}
      });
    }
    if ($('journalBtn')) {
      $('journalBtn').addEventListener('click', () => this._writeJournalEntry());
    }
    $('focusPartner').addEventListener('click', () => {
      const jid = Number($('focusPartner').dataset.jumpId) || 0;
      if (jid) this.jumpToAgent(jid);
    });

    document.querySelectorAll('.tool-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tid = Number(btn.dataset.tool) || 0;
        this.selectedTool = this.selectedTool === tid ? 0 : tid;
        document.querySelectorAll('.tool-btn').forEach((b) => {
          b.classList.toggle('active', Number(b.dataset.tool) === this.selectedTool);
        });
      });
    });

    const sendChat = () => {
      const input = $('chatInput');
      const txt = input.value.trim();
      if (!txt) return;
      input.value = '';
      const snap = this._readSnapshot();
      this.dialogue.handleUserSend(txt, snap.focus, snap.telemetry, this._getAiConfig());
    };
    $('chatSendBtn').addEventListener('click', sendChat);
    $('chatInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') sendChat();
    });
    document.querySelectorAll('.prompt-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const snap = this._readSnapshot();
        this.dialogue.handleUserSend(chip.dataset.q, snap.focus, snap.telemetry, this._getAiConfig());
      });
    });

    const cv = $('glCanvas');
    cv.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.dragMoved = false;
      this.lastPointer = [e.clientX, e.clientY];
      cv.setPointerCapture(e.pointerId);
    });
    cv.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastPointer[0];
      const dy = e.clientY - this.lastPointer[1];
      if (Math.hypot(dx, dy) > 3) this.dragMoved = true;
      this.lastPointer = [e.clientX, e.clientY];
      this.renderer.yaw -= dx * 0.007;
      this.renderer.pitch = Math.max(0.24, Math.min(1.42, this.renderer.pitch + dy * 0.006));
    });
    cv.addEventListener('pointerup', (e) => {
      this.dragging = false;
      if (this.dragMoved) return;

      const rect = cv.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      for (const pill of this.renderer.lastIslandPills) {
        if (px >= pill.x && px <= pill.x + pill.w && py >= pill.y && py <= pill.y + pill.h) {
          this.renderer.focusIsland(pill.cx, pill.cy);
          return;
        }
      }

      const wp = this.renderer.pickWorldPoint(e.clientX, e.clientY);
      if (!wp) return;
      const tx = Math.max(0, Math.min(DRIFT_GRID - 1, Math.round(wp[0])));
      const ty = Math.max(0, Math.min(DRIFT_GRID - 1, Math.round(wp[1])));

      if (this.selectedTool > 0) {
        const res = this.wasm.drift_intervene(this.ptr, tx, ty, this.selectedTool);
        if (res === 0) {
          const cols = ['', '#f2cf8d', '#58daf4', '#e8f9ff'];
          this.renderer.addRipple(tx, ty, cols[this.selectedTool] || '#fff');
          this.terrainDirty = true;
          this.selectedTool = 0;
          document.querySelectorAll('.tool-btn').forEach((b) => b.classList.remove('active'));
          const snap = this._readSnapshot();
          this.renderer.updateTerrain(snap.tiles, snap.islands);
          this.renderer.updateFlora(snap.tiles);
          this.terrainDirty = false;
          this.lastFloraMs = performance.now();
          this._refreshUi(snap, performance.now());
        }
        return;
      }

      const picked = this.wasm.drift_focus_nearest(this.ptr, wp[0], wp[1], 6.5);
      if (picked) {
        this._setDrawerCollapsed(false);
        this._switchTab('dialogue');
        this._refreshUi(this._readSnapshot(), performance.now());
      }
    });
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.renderer.distance = Math.max(8.0, Math.min(280.0, this.renderer.distance + e.deltaY * 0.1));
    }, { passive: false });
  }

  _loop(nowMs) {
    const dtSec = Math.min(0.1, (nowMs - this.lastFrameMs) / 1000);
    this.lastFrameMs = nowMs;

    const stepped = this.wasm.drift_step_realtime(this.ptr, dtSec, this.speedMult);
    const snap = this._readSnapshot();
    if (this.terrainDirty) {
      this.renderer.updateTerrain(snap.tiles, snap.islands);
      this.renderer.updateFlora(snap.tiles);
      this.terrainDirty = false;
      this.lastFloraMs = nowMs;
    } else if (stepped > 0 && nowMs - this.lastFloraMs >= 1500) {
      this.renderer.updateFlora(snap.tiles);
      this.lastFloraMs = nowMs;
    }
    this.renderer.render(snap, nowMs / 1000, dtSec);

    if (nowMs - this.lastUiMs >= 650) {
      this.lastUiMs = nowMs;
      this._recordHistory(snap);
      this._refreshUi(snap, nowMs);
    }

    requestAnimationFrame((t) => this._loop(t));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  const app = new DriftApp();
  app.init().catch((err) => {
    console.error('[DRIFT init error]', err);
    const empty = $('focusEmpty');
    if (empty) empty.textContent = '初期化に失敗しました: ' + err.message;
  });
});
