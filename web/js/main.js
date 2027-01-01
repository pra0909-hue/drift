// DRIFT v0.3 — Fullscreen HD-2D Watercolor Storybook Terrarium Loop

import {
  DRIFT_GRID, TELEMETRY_LEN, ISLAND_STRIDE, TILE_STRIDE, STRUCT_STRIDE, FLOTSAM_STRIDE,
  AGENT_STRIDE, WILDLIFE_STRIDE, FOCUS_LEN, CHRONICLE_STRIDE, OVERHEARD_LEN, RAFT_STRIDE,
  T_YEAR, T_SEASON, T_TOTAL_POP, T_ALIVE_ISLANDS, T_ISLAND_COUNT, T_TOTAL_FIRES,
  T_TOTAL_HUTS, T_TOTAL_GRAVES, T_TOTAL_BIRTHS, T_TOTAL_DEATHS,
  T_WEATHER_KIND, T_DISASTER_ACTIVE, T_DISASTER_KIND, T_DISASTER_ISLAND,
  T_PEBBLE_BUDGET, T_ALL_EXTINCT, T_EPILOGUE_YEAR, T_LAST_SURVIVOR_SEED,
  T_LAST_SURVIVOR_AGE, T_DAY_SECONDS, T_TOTAL_VOYAGES, T_TOTAL_FIRST_CONTACTS,
  T_TOTAL_RECOLONIZATIONS,
  ISL_ARCH, ISL_CX, ISL_CY, ISL_POP, ISL_ALIVE, ISL_NAME_SEED,
  F_ACTIVE, F_ID,
  ARCH_BADGES, SEASON_NAMES, WEATHER_NAMES, DISASTER_NAMES,
} from './protocol.js';
import {
  islandDisplayName, castawayName, describeTimeOfDay,
  formatChronicleLine, formatStructureLegacy, formatAwayPostcard,
} from './naming.js';
import { CastawayDialogueUZU } from './dialogue.js';
import { DriftRenderer3D } from './renderer3d.js';
import { DriftSoundscape } from './audio.js';
import { saveWorldToStorage, loadWorldFromStorage, clearWorldStorage } from './storage.js';

const $ = (id) => document.getElementById(id);

const SVG_SOUND_ON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/></svg>';
const SVG_SOUND_OFF = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H2v6h4l5 4V5z"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>';
const SVG_VIEW_OVERVIEW = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3.6 14.5c2.2-1.4 4.8-1.4 7 0s4.8 1.4 7 0a8.5 8.5 0 0 0 2.8-2.2"/><path d="M10.5 11.5l1.5-4 1.5 4"/></svg>';
const SVG_VIEW_COMPANION = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="7.5" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/></svg>';

class DriftAppV3 {
  constructor() {
    this.wasm = null;
    this.ptr = 0;
    this.renderer = null;
    this.dialogue = null;
    this.audio = new DriftSoundscape();
    this.paused = false;
    this.selectedTool = 0;
    this.lastFrameMs = 0;
    this.lastUiMs = 0;
    this.lastFloraMs = 0;
    this.lastSaveMs = 0;
    this.lastHoverMs = 0;
    this.lastSeason = 0;
    this.lastChronSeq = -1;
    this.terrainDirty = true;
    this.dragging = false;
    this.dragMoved = false;
    this.lastPointer = [0, 0];
    this.focusName = '';
    this.focusId = 0;
    this.awayTimer = null;
    this.legacyTimer = null;
    this.epilogueDismissed = false;
    this.islandButtons = [];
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

    this.renderer = new DriftRenderer3D($('glCanvas'), $('hudCanvas'));
    this.dialogue = new CastawayDialogueUZU({
      focusName: $('focusName'),
      focusSub: $('focusSub'),
      focusMeta: $('focusMeta'),
      focusPartner: $('focusPartner'),
      autoSpeakBtn: $('autoSpeakBtn'),
      chatLog: $('chatLog'),
    }, {
      onSendVoice: (s) => this.wasm.drift_focus_receive_voice(this.ptr, s),
      onJumpAgent: (id) => this.jumpToAgent(id, true),
      onShowBubble: (b) => this.renderer.addBubble(b),
      onFocusChange: (nm, id) => {
        this.focusName = nm;
        this.focusId = id;
        const w = $('focusWhisper');
        if (w) w.textContent = nm || '';
      },
    });

    const cfg = this._getAiConfig();
    if ($('aiKeyInput')) $('aiKeyInput').value = cfg.apiKey;
    if ($('aiModelSelect')) $('aiModelSelect').value = cfg.model;

    this._bindEvents();

    // Auto-restore saved living terrarium + apply away-time catch-up postcard!
    const loaded = loadWorldFromStorage(this.wasm);
    if (loaded) {
      this.ptr = loaded.ptr;
      const before = this._readSnapshot();
      const bYear = Math.round(before.telemetry[T_YEAR]);
      const bSeason = Math.round(before.telemetry[T_SEASON]);
      const bBirths = Math.round(before.telemetry[T_TOTAL_BIRTHS]);
      const bDeaths = Math.round(before.telemetry[T_TOTAL_DEATHS]);
      const bHuts = Math.round(before.telemetry[T_TOTAL_HUTS]);
      const bVoy = Math.round(before.telemetry[T_TOTAL_VOYAGES]);
      const bCon = Math.round(before.telemetry[T_TOTAL_FIRST_CONTACTS]);

      if (loaded.awayTicks > 0) {
        this.wasm.drift_step_n(this.ptr, loaded.awayTicks);
      }

      if (loaded.focusId && this.wasm.drift_focus_by_id(this.ptr, loaded.focusId)) {
        // Restored focused companion
      } else {
        this.wasm.drift_focus_pick_interesting(this.ptr);
      }
      if (loaded.recentLog.length > 0) this.dialogue.restoreSavedLog(loaded.recentLog);

      const after = this._readSnapshot();
      const aYear = Math.round(after.telemetry[T_YEAR]);
      const aSeason = Math.round(after.telemetry[T_SEASON]);
      const seasonsPassed = Math.max(0, (aYear - bYear) * 4 + (aSeason - bSeason));
      const lostFocus = loaded.focusId > 0 && Number(after.focus[F_ID]) !== loaded.focusId ? loaded.focusName : '';
      if (loaded.awayTicks > 0 || lostFocus) {
        this._showAwayLetter(formatAwayPostcard({
          seasonsPassed,
          births: Math.round(after.telemetry[T_TOTAL_BIRTHS]) - bBirths,
          deaths: Math.round(after.telemetry[T_TOTAL_DEATHS]) - bDeaths,
          hutsDelta: Math.round(after.telemetry[T_TOTAL_HUTS]) - bHuts,
          voyages: Math.round(after.telemetry[T_TOTAL_VOYAGES]) - bVoy,
          contacts: Math.round(after.telemetry[T_TOTAL_FIRST_CONTACTS]) - bCon,
          lostFocusName: lostFocus,
        }));
      }

      this.renderer.setMode('closeup');
      this._syncTerrainAndFlora(after);
      this._refreshUi(after, performance.now());
      this._saveNow();
    } else {
      this.createWorld(2027, true);
    }

    this.lastFrameMs = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  createWorld(seed, warmUp = true) {
    if (this.ptr) this.wasm.drift_destroy(this.ptr);
    this.ptr = this.wasm.drift_create(seed >>> 0, DRIFT_GRID);
    if (warmUp) {
      // Advance 18 gentle ticks so the first hearth fire is lit and life feels underway on frame 1
      this.wasm.drift_step_n(this.ptr, 18);
    }
    this.wasm.drift_focus_pick_interesting(this.ptr);
    this.epilogueDismissed = false;
    this.lastChronSeq = -1;
    this.lastSeason = 0;
    this.islandButtons = [];
    $('seaEpilogue')?.classList.remove('show');
    if ($('journalList')) $('journalList').innerHTML = '';
    this._setSubtitleOpen(false);
    this._setMenuOpen(false);

    const snap = this._readSnapshot();
    this.dialogue.resetForNewFocus(snap.focus);
    this.renderer.setMode('closeup');
    this._syncViewBtn();
    this._syncTerrainAndFlora(snap);
    this._refreshUi(snap, performance.now());
    this._saveNow();
  }

  _syncTerrainAndFlora(snap) {
    const season = Math.round(snap.telemetry[T_SEASON]) || 1;
    this.lastSeason = season;
    this.renderer.updateTerrain(snap.tiles, snap.islands, season);
    this.renderer.updateFlora(snap.tiles, season, snap.structs, snap.structCount);
    this.terrainDirty = false;
    this.lastFloraMs = performance.now();
  }

  _saveNow() {
    saveWorldToStorage(this.wasm, this.ptr, {
      focusId: this.focusId,
      focusName: this.focusName,
      soundEnabled: !this.audio.muted,
      recentLog: this.dialogue.savedLog,
    });
    this.lastSaveMs = performance.now();
  }

  _showAwayLetter(text) {
    const el = $('awayLetter');
    const body = $('awayLetterText');
    if (!el || !body || !text) return;
    body.textContent = text;
    el.classList.add('show');
    clearTimeout(this.awayTimer);
    this.awayTimer = setTimeout(() => el.classList.remove('show'), 8000);
  }

  _showLegacyToast(text, sx, sy, autoMs = 3200) {
    const el = $('legacyToast');
    if (!el || !text) return;
    el.textContent = text;
    el.style.left = `${Math.max(120, Math.min(window.innerWidth - 120, sx))}px`;
    el.style.top = `${Math.max(58, sy - 16)}px`;
    el.classList.add('show');
    clearTimeout(this.legacyTimer);
    if (autoMs > 0) {
      this.legacyTimer = setTimeout(() => el.classList.remove('show'), autoMs);
    }
  }

  _hideLegacyToast() {
    $('legacyToast')?.classList.remove('show');
  }

  _setSubtitleOpen(open) {
    $('subtitleDialogue')?.classList.toggle('show', Boolean(open));
  }

  _setMenuOpen(open) {
    $('quietMenu')?.classList.toggle('show', Boolean(open));
    $('menuBtn')?.classList.toggle('active', Boolean(open));
  }

  _syncViewBtn() {
    const btn = $('viewBtn');
    if (!btn) return;
    const isOv = this.renderer.mode === 'overview';
    btn.innerHTML = isOv ? SVG_VIEW_COMPANION : SVG_VIEW_OVERVIEW;
    btn.title = isOv ? '住民に寄り添う' : '全景を見る';
    btn.setAttribute('aria-label', btn.title);
  }

  jumpToAgent(id, openSubtitle = false) {
    if (!this.wasm.drift_focus_by_id(this.ptr, id)) return;
    this.renderer.focusResident(11.8);
    this._syncViewBtn();
    const snap = this._readSnapshot();
    this.dialogue.updateFromState(snap.focus, snap.telemetry, snap.overheard, performance.now(), true);
    if (openSubtitle) this._setSubtitleOpen(true);
    this._saveNow();
  }

  _readSnapshot() {
    const w = this.wasm;
    const p = this.ptr;
    const mem = w.memory.buffer;
    const islCount = w.drift_island_count(p);
    const stCount = w.drift_struct_count(p);
    const flCount = w.drift_flotsam_count(p);
    const agCount = w.drift_agent_count(p);
    const wlCount = w.drift_wildlife_count(p);
    const rfCount = w.drift_raft_count(p);
    const chCount = w.drift_chronicle_count(p);
    return {
      telemetry: new Float64Array(mem, w.drift_telemetry_ptr(p), TELEMETRY_LEN),
      islands: new Float64Array(mem, w.drift_island_ptr(p), islCount * ISLAND_STRIDE),
      islandCount: islCount,
      tiles: new Float32Array(mem, w.drift_tile_ptr(p), DRIFT_GRID * DRIFT_GRID * TILE_STRIDE),
      structs: new Float32Array(mem, w.drift_struct_ptr(p), stCount * STRUCT_STRIDE),
      structCount: stCount,
      flotsam: new Float32Array(mem, w.drift_flotsam_ptr(p), flCount * FLOTSAM_STRIDE),
      flotsamCount: flCount,
      agents: new Float32Array(mem, w.drift_agent_ptr(p), agCount * AGENT_STRIDE),
      agentCount: agCount,
      wildlife: new Float32Array(mem, w.drift_wildlife_ptr(p), wlCount * WILDLIFE_STRIDE),
      wildlifeCount: wlCount,
      rafts: new Float32Array(mem, w.drift_raft_ptr(p), rfCount * RAFT_STRIDE),
      raftCount: rfCount,
      focus: new Float64Array(mem, w.drift_focus_ptr(p), FOCUS_LEN),
      chronicle: new Float64Array(mem, w.drift_chronicle_ptr(p), chCount * CHRONICLE_STRIDE),
      chronicleCount: chCount,
      overheard: new Float64Array(mem, w.drift_overheard_ptr(p), OVERHEARD_LEN),
    };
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
        title: `第${payload.year}年・${payload.season}の航海メモ`,
        note: `${payload.alive_islands}/${payload.island_count}の島に${payload.total_pop}人が暮らし、焚き火${payload.fires}、小屋${payload.huts}、石積み${payload.graves}。`,
        whisper: '「白い入道雲の下を、今日も海鳥が渡っていく」',
      };
    }

    const jl = $('journalList');
    if (jl) {
      jl.style.display = 'flex';
      const card = document.createElement('div');
      card.className = 'chron-line journal';
      card.innerHTML = `<strong>${entry.title}</strong><br />${entry.note}${entry.whisper ? `<br /><span style="opacity:0.85;">${entry.whisper}</span>` : ''}`;
      jl.prepend(card);
      while (jl.children.length > 4) jl.removeChild(jl.lastChild);
    }
    btn.disabled = false;
    btn.textContent = '航海記を綴る';
  }

  _refreshUi(snap, nowMs) {
    const t = snap.telemetry;
    const yr = Math.round(t[T_YEAR]);
    const sea = Math.round(t[T_SEASON]);
    const wk = Math.round(t[T_WEATHER_KIND]);
    const pop = Math.round(t[T_TOTAL_POP]);
    const disActive = t[T_DISASTER_ACTIVE] > 0.5;
    const budget = Math.round(t[T_PEBBLE_BUDGET]);

    $('clockLine').textContent = `第${yr}年・${SEASON_NAMES[sea] || '春'}　${describeTimeOfDay(t[T_DAY_SECONDS])}`;
    $('weatherGlyph').textContent = WEATHER_NAMES[wk] || '晴れ';
    if ($('menuPopHint')) $('menuPopHint').textContent = `${Math.round(t[T_ALIVE_ISLANDS])}/${Math.round(t[T_ISLAND_COUNT])}島 · ${pop}人`;
    if ($('budgetBadge')) $('budgetBadge').textContent = `余力 ${budget}/3`;
    if ($('lockNote')) $('lockNote').style.display = disActive ? 'block' : 'none';
    document.querySelectorAll('.tool-btn').forEach((b) => {
      b.disabled = disActive || budget < 1;
      if (disActive) b.classList.remove('active');
    });

    const dt = $('disasterToast');
    if (dt) {
      if (disActive) {
        const dk = DISASTER_NAMES[Math.round(t[T_DISASTER_KIND])] || '災害';
        const di = Math.round(t[T_DISASTER_ISLAND]);
        const nm = di >= 0 && di < snap.islandCount
          ? islandDisplayName(snap.islands[di * ISLAND_STRIDE + ISL_NAME_SEED] >>> 0, snap.islands[di * ISLAND_STRIDE + ISL_ARCH], di)
          : '群島';
        dt.textContent = `${nm}で${dk}が発生中`;
        dt.classList.add('show');
      } else {
        dt.classList.remove('show');
      }
    }

    // Minimal island list inside quietMenu (zero-thrash reuse)
    const il = $('islandList');
    if (il) {
      if (this.islandButtons.length !== snap.islandCount) {
        il.innerHTML = '';
        this.islandButtons = [];
        for (let i = 0; i < snap.islandCount; i++) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'isl-mini-btn';
          const spL = document.createElement('span');
          const spR = document.createElement('span');
          spR.style.opacity = '0.78';
          btn.appendChild(spL);
          btn.appendChild(spR);
          btn.addEventListener('click', () => {
            const fid = this.wasm.drift_focus_island_rep(this.ptr, i);
            if (fid) {
              this.renderer.focusResident(11.8);
            } else {
              const o = i * ISLAND_STRIDE;
              this.renderer.focusIsland(snap.islands[o + ISL_CX], snap.islands[o + ISL_CY]);
            }
            this._syncViewBtn();
            this._setMenuOpen(false);
            this._refreshUi(this._readSnapshot(), performance.now());
          });
          il.appendChild(btn);
          this.islandButtons.push({ btn, spL, spR });
        }
      }
      for (let i = 0; i < snap.islandCount; i++) {
        const o = i * ISLAND_STRIDE;
        const arch = Math.round(snap.islands[o + ISL_ARCH]);
        const alive = snap.islands[o + ISL_ALIVE] > 0.5;
        const ipop = Math.round(snap.islands[o + ISL_POP]);
        const nm = islandDisplayName(snap.islands[o + ISL_NAME_SEED] >>> 0, arch, i);
        const node = this.islandButtons[i];
        node.btn.className = `isl-mini-btn${alive ? '' : ' extinct'}`;
        node.spL.textContent = `${ARCH_BADGES[arch] || '🏝'} ${nm}`;
        node.spR.textContent = alive ? `${ipop}人` : '無人';
      }
    }

    // Chronicle inside quietMenu
    if (snap.chronicleCount > 0 && snap.chronicle[0] !== this.lastChronSeq) {
      this.lastChronSeq = snap.chronicle[0];
      const cl = $('chronicleList');
      if (cl) {
        cl.innerHTML = '';
        const islArr = [];
        for (let i = 0; i < snap.islandCount; i++) {
          const o = i * ISLAND_STRIDE;
          islArr.push({ nameSeed: snap.islands[o + ISL_NAME_SEED] >>> 0, archetype: Math.round(snap.islands[o + ISL_ARCH]) });
        }
        const limit = Math.min(18, snap.chronicleCount);
        for (let i = 0; i < limit; i++) {
          const o = i * CHRONICLE_STRIDE;
          const entry = {
            year: Math.round(snap.chronicle[o + 1]),
            islandId: Math.round(snap.chronicle[o + 2]),
            kind: Math.round(snap.chronicle[o + 3]),
            actorNameSeed: snap.chronicle[o + 5] >>> 0,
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

    if (t[T_ALL_EXTINCT] > 0.5 && !this.epilogueDismissed) {
      const epYr = Math.round(t[T_EPILOGUE_YEAR]);
      const ls = castawayName(t[T_LAST_SURVIVOR_SEED] >>> 0, 0, 0);
      const la = Math.round(t[T_LAST_SURVIVOR_AGE]);
      $('epilogueLine').textContent = `第${epYr}年、すべての島から最後の焚き火が消えました。`;
      $('epilogueDetail').textContent = `最後に眠ったのは ${ls}（${la}歳）。残された石積み ${Math.round(t[T_TOTAL_GRAVES])}基。`;
      $('seaEpilogue')?.classList.add('show');
    }

    this.dialogue.updateFromState(snap.focus, snap.telemetry, snap.overheard, nowMs, !this.paused);
  }

  _bindEvents() {
    window.addEventListener('resize', () => this.renderer.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this._saveNow();
    });
    window.addEventListener('pagehide', () => this._saveNow());

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this._setSubtitleOpen(false);
        this._setMenuOpen(false);
        this._hideLegacyToast();
      }
    });

    $('awayLetter')?.addEventListener('click', () => $('awayLetter').classList.remove('show'));
    $('subCloseBtn')?.addEventListener('click', () => this._setSubtitleOpen(false));
    $('menuBtn')?.addEventListener('click', () => {
      this._setMenuOpen(!$('quietMenu')?.classList.contains('show'));
    });

    $('soundBtn')?.addEventListener('click', () => {
      const on = this.audio.toggleMute();
      const b = $('soundBtn');
      if (b) {
        b.innerHTML = on ? SVG_SOUND_ON : SVG_SOUND_OFF;
        b.classList.toggle('active', on);
      }
    });

    $('viewBtn')?.addEventListener('click', () => {
      const next = this.renderer.mode === 'overview' ? 'closeup' : 'overview';
      this.renderer.setMode(next);
      this._syncViewBtn();
      this._hideLegacyToast();
      if (next === 'overview') this._setSubtitleOpen(false);
    });

    const pickNext = (openSub = false) => {
      const id = this.wasm.drift_focus_pick_interesting(this.ptr);
      if (id) {
        this.renderer.focusResident(11.8);
        this._syncViewBtn();
        this._refreshUi(this._readSnapshot(), performance.now());
        if (openSub) this._setSubtitleOpen(true);
        this._saveNow();
      }
    };
    $('pickNextBtn')?.addEventListener('click', () => {
      pickNext(false);
      this._setMenuOpen(false);
    });
    $('subNextBtn')?.addEventListener('click', () => pickNext(true));
    $('talkBtn')?.addEventListener('click', () => {
      this._setMenuOpen(false);
      this.renderer.focusResident(11.8);
      this._syncViewBtn();
      this._setSubtitleOpen(true);
    });
    $('autoSpeakBtn')?.addEventListener('click', () => this.dialogue.toggleAutoSpeak());

    $('nextMorningBtn')?.addEventListener('click', () => {
      this.wasm.drift_advance_morning(this.ptr);
      const snap = this._readSnapshot();
      this._syncTerrainAndFlora(snap);
      this._refreshUi(snap, performance.now());
      this._saveNow();
    });
    $('nextSeasonBtn')?.addEventListener('click', () => {
      this.wasm.drift_advance_seasons(this.ptr, 1);
      const snap = this._readSnapshot();
      this._syncTerrainAndFlora(snap);
      this._refreshUi(snap, performance.now());
      this._saveNow();
    });
    $('plusYearBtn')?.addEventListener('click', () => {
      this.wasm.drift_advance_seasons(this.ptr, 4);
      const snap = this._readSnapshot();
      this._syncTerrainAndFlora(snap);
      this._refreshUi(snap, performance.now());
      this._saveNow();
    });
    $('pauseBtn')?.addEventListener('click', () => {
      this.paused = !this.paused;
      $('pauseBtn').textContent = this.paused ? '再開' : '一時停止';
      $('pauseBtn').classList.toggle('active', this.paused);
    });

    $('chronToggleBtn')?.addEventListener('click', () => {
      const el = $('chronicleList');
      if (el) el.style.display = el.style.display === 'none' ? 'flex' : 'none';
    });
    $('journalBtn')?.addEventListener('click', () => this._writeJournalEntry());
    $('aiCfgBtn')?.addEventListener('click', () => {
      const el = $('aiConfigBox');
      if (el) el.style.display = el.style.display === 'none' ? 'flex' : 'none';
    });
    $('aiKeyInput')?.addEventListener('change', (e) => {
      try { localStorage.setItem('drift_gemini_key', e.target.value.trim()); } catch (_) {}
    });
    $('aiModelSelect')?.addEventListener('change', (e) => {
      try { localStorage.setItem('drift_gemini_model', e.target.value); } catch (_) {}
    });

    const restart = () => {
      clearWorldStorage();
      const seed = Math.floor(Math.random() * 99999) + 1;
      this.createWorld(seed, true);
    };
    $('newSeaBtn')?.addEventListener('click', restart);
    $('epilogueNewBtn')?.addEventListener('click', restart);

    $('focusPartner')?.addEventListener('click', () => {
      const jid = Number($('focusPartner').dataset.jumpId) || 0;
      if (jid) this.jumpToAgent(jid, true);
    });

    document.querySelectorAll('.tool-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tid = Number(btn.dataset.tool) || 0;
        this.selectedTool = this.selectedTool === tid ? 0 : tid;
        document.querySelectorAll('.tool-btn').forEach((b) => {
          b.classList.toggle('active', Number(b.dataset.tool) === this.selectedTool);
        });
        if (this.selectedTool > 0) this._setMenuOpen(false);
      });
    });

    const sendChat = () => {
      const inp = $('chatInput');
      const txt = inp.value.trim();
      if (!txt) return;
      inp.value = '';
      const snap = this._readSnapshot();
      this.dialogue.handleUserSend(txt, snap.focus, snap.telemetry, this._getAiConfig());
      this._saveNow();
    };
    $('chatSendBtn')?.addEventListener('click', sendChat);
    $('chatInput')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') sendChat();
    });
    document.querySelectorAll('.prompt-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const snap = this._readSnapshot();
        this.dialogue.handleUserSend(chip.dataset.q, snap.focus, snap.telemetry, this._getAiConfig());
        this._saveNow();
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
      if (this.dragging) {
        const dx = e.clientX - this.lastPointer[0];
        const dy = e.clientY - this.lastPointer[1];
        if (Math.hypot(dx, dy) > 3) this.dragMoved = true;
        this.lastPointer = [e.clientX, e.clientY];
        this.renderer.yaw -= dx * 0.007;
        this.renderer.desiredPitch = Math.max(0.20, Math.min(1.28, this.renderer.desiredPitch + dy * 0.005));
        return;
      }
      // Subtle throttled hover tooltip for huts, campfires, stone cairns
      const now = performance.now();
      if (now - this.lastHoverMs >= 140) {
        this.lastHoverMs = now;
        const hov = this.renderer.hoverStructure(e.clientX, e.clientY);
        if (hov) {
          this._showLegacyToast(formatStructureLegacy(hov.structData), hov.screenX, hov.screenY, 0);
        } else {
          this._hideLegacyToast();
        }
      }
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
          this._syncViewBtn();
          return;
        }
      }

      const hit = this.renderer.pickEntity(e.clientX, e.clientY);
      if (!hit) {
        this._setSubtitleOpen(false);
        this._setMenuOpen(false);
        return;
      }

      if (this.selectedTool > 0 && hit.kind !== 'none') {
        const wx = hit.wx ?? (this.renderer.target.x);
        const wz = hit.wz ?? (this.renderer.target.z);
        const tx = Math.max(0, Math.min(DRIFT_GRID - 1, Math.round(wx)));
        const ty = Math.max(0, Math.min(DRIFT_GRID - 1, Math.round(wz)));
        const res = this.wasm.drift_intervene(this.ptr, tx, ty, this.selectedTool);
        if (res === 0) {
          const cols = ['', '#f2cf8d', '#68dcf2', '#eef9ff'];
          this.renderer.addRipple(tx, ty, cols[this.selectedTool] || '#fff');
          this.selectedTool = 0;
          document.querySelectorAll('.tool-btn').forEach((b) => b.classList.remove('active'));
          const snap = this._readSnapshot();
          this._syncTerrainAndFlora(snap);
          this._refreshUi(snap, performance.now());
          this._saveNow();
        }
        return;
      }

      if (hit.kind === 'agent') {
        this.jumpToAgent(hit.id, true);
      } else if (hit.kind === 'struct') {
        this._showLegacyToast(formatStructureLegacy(hit.structData), hit.screenX, hit.screenY, 4200);
      } else {
        this._setSubtitleOpen(false);
        this._setMenuOpen(false);
      }
    });

    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      const nextD = Math.max(7.0, Math.min(220.0, this.renderer.desiredDistance + e.deltaY * 0.08));
      this.renderer.desiredDistance = nextD;
      const shouldOv = nextD > 115.0;
      if (shouldOv && this.renderer.mode !== 'overview') {
        this.renderer.mode = 'overview';
        this.renderer.followFocus = false;
        this._syncViewBtn();
      } else if (!shouldOv && this.renderer.mode === 'overview') {
        this.renderer.mode = 'closeup';
        this.renderer.followFocus = true;
        this._syncViewBtn();
      }
    }, { passive: false });
  }

  _loop(nowMs) {
    const dtSec = Math.min(0.1, (nowMs - this.lastFrameMs) / 1000);
    this.lastFrameMs = nowMs;

    const stepped = this.wasm.drift_step_realtime(this.ptr, dtSec, this.paused ? 0 : 1);
    const snap = this._readSnapshot();
    const curSeason = Math.round(snap.telemetry[T_SEASON]) || 1;
    if (this.terrainDirty || curSeason !== this.lastSeason) {
      this._syncTerrainAndFlora(snap);
    } else if (stepped > 0 && nowMs - this.lastFloraMs >= 4000) {
      this.renderer.updateFlora(snap.tiles, curSeason, snap.structs, snap.structCount);
      this.lastFloraMs = nowMs;
    }

    this.renderer.render(snap, nowMs / 1000, dtSec);
    this.audio.update(snap.telemetry, this.renderer.nearestFireDist, this.renderer.mode === 'overview', nowMs / 1000);

    if (nowMs - this.lastUiMs >= 650) {
      this.lastUiMs = nowMs;
      this._refreshUi(snap, nowMs);
    }
    if (nowMs - this.lastSaveMs >= 12000) {
      this._saveNow();
    }

    requestAnimationFrame((t) => this._loop(t));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  const app = new DriftAppV3();
  app.init().catch((err) => {
    console.error('[DRIFT v0.3 init error]', err);
    const cl = $('clockLine');
    if (cl) cl.textContent = '初期化に失敗しました: ' + err.message;
  });
});
