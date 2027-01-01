// DRIFT v0.3 — Cinema-Subtitle Resident Dialogue Controller (UZU L3 offline + optional Gemini BYOK)

import {
  F_ACTIVE, F_ID, F_NAME_SEED, F_AGE, F_SEX, F_DIALECT,
  F_PARTNER_ID, F_PARTNER_SEED, F_PARTNER_SEX, F_VORTEX_TTL,
  F_SATIETY, F_HYDRATION, F_WARMTH, F_ENERGY, F_GUT_TONE, F_STATE, F_HEALTH, F_PREG_FRAC,
  F_ANCESTOR_CAUSE, F_ANCESTOR_SEED,
  O_VALID, O_A_ID, O_B_ID,
} from './protocol.js';
import {
  castawayName, describeLifePhase, describeBodyState, describeGutTone,
  describeActionState, describeAncestorCause,
} from './naming.js';
import {
  DriftSpeechScheduler, generateDriftMonologue, generateDriftNeighborExchange,
  generateOfflineCastawayReply,
} from './voice.js';

export class CastawayDialogueUZU {
  constructor(dom, callbacks = {}) {
    this.dom = dom;
    this.onSendVoice = callbacks.onSendVoice || (() => {});
    this.onJumpAgent = callbacks.onJumpAgent || (() => {});
    this.onShowBubble = callbacks.onShowBubble || (() => {});
    this.onFocusChange = callbacks.onFocusChange || (() => {});
    this.scheduler = new DriftSpeechScheduler();
    this.autoSpeak = true;
    this.lastFocusId = 0;
    this.recentSelfSpeech = '';
    this.recentNeighborSpeech = '';
    this.lastAncestorSeed = 0;
    this.tickNonce = 1;
    this.savedLog = [];
  }

  toggleAutoSpeak() {
    this.autoSpeak = !this.autoSpeak;
    if (this.dom.autoSpeakBtn) {
      this.dom.autoSpeakBtn.classList.toggle('active', this.autoSpeak);
      this.dom.autoSpeakBtn.textContent = this.autoSpeak ? '独り言' : '静寂';
    }
    return this.autoSpeak;
  }

  restoreSavedLog(lines) {
    if (!Array.isArray(lines) || !this.dom.chatLog) return;
    this.savedLog = lines.slice(-6);
    this.dom.chatLog.innerHTML = '';
    for (const item of this.savedLog) {
      this.appendMsg(item.cls || 'monologue', item.label || '', item.text || '', 0, false);
    }
  }

  resetForNewFocus(focus) {
    const id = Number(focus[F_ID]) || 0;
    this.lastFocusId = id;
    this.recentSelfSpeech = '';
    this.recentNeighborSpeech = '';
    this.scheduler.reset();
    this.savedLog = [];
    if (this.dom.chatLog) this.dom.chatLog.innerHTML = '';
    if (id !== 0) {
      const name = castawayName(Number(focus[F_NAME_SEED]) >>> 0, Number(focus[F_SEX]) || 0, Number(focus[F_DIALECT]) || 0);
      this.appendSystem(`${name}に耳を澄ませています。`);
    }
  }

  appendMsg(cls, label, text, jumpId = 0, record = true) {
    const el = this.dom.chatLog;
    if (!el) return;
    const row = document.createElement('div');
    row.className = `chat-msg ${cls}`;
    if (label) {
      const hdr = document.createElement('div');
      hdr.className = 'chat-meta';
      hdr.textContent = label;
      if (jumpId > 0) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'jump-link';
        btn.textContent = '寄り添う';
        btn.addEventListener('click', () => this.onJumpAgent(jumpId));
        hdr.appendChild(btn);
      }
      row.appendChild(hdr);
    }
    const body = document.createElement('div');
    body.textContent = text;
    row.appendChild(body);
    el.appendChild(row);
    while (el.children.length > 6) el.removeChild(el.firstChild);
    el.scrollTop = el.scrollHeight;
    if (record) {
      this.savedLog.push({ cls, label, text });
      if (this.savedLog.length > 6) this.savedLog.shift();
    }
  }

  appendSystem(text) {
    this.appendMsg('system', '', text, 0, false);
  }

  async handleUserSend(rawText, focus, telemetry, aiCfg = null) {
    const text = String(rawText || '').trim();
    if (!text || Number(focus[F_ACTIVE]) < 0.5) return;
    this.appendMsg('user', '', text);

    const name = castawayName(Number(focus[F_NAME_SEED]) >>> 0, Number(focus[F_SEX]) || 0, Number(focus[F_DIALECT]) || 0);
    let reply = '';
    let sentiment = 0;
    let usedOnline = false;

    if (typeof window !== 'undefined' && /^https?:$/.test(window.location.protocol)) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5500);
      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            user_message: text,
            api_key: aiCfg?.apiKey || '',
            model: aiCfg?.model || 'gemini-4-hydrogen',
            perception: {
              name,
              age_years: Math.floor(Number(focus[F_AGE]) || 20),
              sex: Number(focus[F_SEX]) || 0,
              body_desc: describeBodyState(focus[F_SATIETY], focus[F_HYDRATION], focus[F_WARMTH], focus[F_ENERGY], focus[F_HEALTH], focus[F_PREG_FRAC]),
              mood_desc: describeGutTone(focus[F_GUT_TONE]),
              action_desc: describeActionState(focus[F_STATE], focus[F_PREG_FRAC]),
              satiety: Number(focus[F_SATIETY]) || 0,
              hydration: Number(focus[F_HYDRATION]) || 0,
              warmth: Number(focus[F_WARMTH]) || 0,
              health: Number(focus[F_HEALTH]) || 0,
              preg_frac: Number(focus[F_PREG_FRAC]) || 0,
              has_partner: Number(focus[F_PARTNER_ID]) > 0,
              recent_self_speech: this.recentSelfSpeech,
              recent_neighbor: this.recentNeighborSpeech,
              voyages: Number(telemetry[33]) || 0,
              contacts: Number(telemetry[34]) || 0,
            },
          }),
          signal: ctrl.signal,
        });
        if (res.ok) {
          const data = await res.json();
          if (data && typeof data.reply === 'string' && data.reply.trim()) {
            reply = data.reply.trim();
            sentiment = Number(data.sentiment) || 0;
            usedOnline = true;
          }
        }
      } catch (_) {
        // Offline UZU fallback
      } finally {
        clearTimeout(timer);
      }
    }

    if (!usedOnline) {
      const out = generateOfflineCastawayReply(text, focus, telemetry, {
        recentSelfSpeech: this.recentSelfSpeech,
        recentNeighbor: this.recentNeighborSpeech,
      });
      reply = out.reply;
      sentiment = out.sentiment;
    }

    this.appendMsg('resident', name, reply);
    this.recentSelfSpeech = reply;
    this.onSendVoice(sentiment);
    this.onShowBubble({
      kind: 'reply',
      aId: Number(focus[F_ID]) || 0,
      text: reply,
      ttl: 5.5,
    });
  }

  updateFromState(focus, telemetry, ov, nowMs, allowSpontaneous = true) {
    const active = Number(focus[F_ACTIVE]) > 0.5;
    const fid = Number(focus[F_ID]) || 0;
    if (!active) {
      this.lastFocusId = 0;
      this.onFocusChange('', 0);
      return;
    }

    if (fid !== this.lastFocusId) {
      const ancSeed = Number(focus[F_ANCESTOR_SEED]) >>> 0;
      const ancCause = Number(focus[F_ANCESTOR_CAUSE]) || 0;
      if (this.lastFocusId !== 0 && ancCause > 0 && ancSeed !== this.lastAncestorSeed) {
        this.lastAncestorSeed = ancSeed;
        const ancName = castawayName(ancSeed, 0, 0);
        const newName = castawayName(Number(focus[F_NAME_SEED]) >>> 0, Number(focus[F_SEX]) || 0, Number(focus[F_DIALECT]) || 0);
        this.appendSystem(`${ancName}は${describeAncestorCause(ancCause)}により島に眠りました。視線は${newName}へ移ります。`);
      } else if (this.lastFocusId !== 0) {
        this.resetForNewFocus(focus);
      }
      this.lastFocusId = fid;
    }

    const name = castawayName(Number(focus[F_NAME_SEED]) >>> 0, Number(focus[F_SEX]) || 0, Number(focus[F_DIALECT]) || 0);
    const age = Number(focus[F_AGE]) || 0;
    const sex = Number(focus[F_SEX]) || 0;
    const preg = Number(focus[F_PREG_FRAC]) || 0;
    const vortex = Number(focus[F_VORTEX_TTL]) || 0;
    this.onFocusChange(name, fid);

    if (this.dom.focusName) this.dom.focusName.textContent = name;
    if (this.dom.focusSub) this.dom.focusSub.textContent = `${Math.floor(age)}歳・${describeLifePhase(age, sex)}`;
    if (this.dom.focusMeta) {
      const body = describeBodyState(focus[F_SATIETY], focus[F_HYDRATION], focus[F_WARMTH], focus[F_ENERGY], focus[F_HEALTH], preg);
      const mood = describeGutTone(focus[F_GUT_TONE]);
      const act = describeActionState(focus[F_STATE], preg);
      const echo = vortex > 0.4 ? `・声の余韻 ${Math.ceil(vortex)}秒` : '';
      this.dom.focusMeta.textContent = `${body}／${mood}／${act}${echo}`;
    }

    if (this.dom.focusPartner) {
      const pid = Number(focus[F_PARTNER_ID]) || 0;
      if (pid > 0) {
        const pn = castawayName(Number(focus[F_PARTNER_SEED]) >>> 0, Number(focus[F_PARTNER_SEX]) || 0, Number(focus[F_DIALECT]) || 0);
        this.dom.focusPartner.textContent = `相棒：${pn}`;
        this.dom.focusPartner.dataset.jumpId = String(pid);
        this.dom.focusPartner.style.display = 'inline-flex';
      } else {
        this.dom.focusPartner.style.display = 'none';
      }
    }

    if (!this.autoSpeak || !allowSpontaneous) return;

    const ovValid = Number(ov[O_VALID]) > 0.5;
    const ovA = Number(ov[O_A_ID]) || 0;
    const ovB = Number(ov[O_B_ID]) || 0;
    const pairKey = ovValid && ovA === fid ? `${ovA}-${ovB}-${Number(ov[1]) || 0}` : `solo-${fid}`;
    const urgent = (ovValid && Number(ov[2]) > 0.5) || Number(focus[F_HEALTH]) === 2 || Number(telemetry[16]) > 0.5;

    if (!this.scheduler.canEmit(nowMs, urgent, pairKey)) return;
    this.tickNonce += 1;

    if (ovValid && ovA === fid && ovB !== 0 && (this.tickNonce % 2 === 0)) {
      const ex = generateDriftNeighborExchange(ov, this.tickNonce * 17);
      this.recentNeighborSpeech = `${ex.aText} ${ex.bText}`;
      const relLabel = ex.rel === 2 ? '相棒' : ex.rel === 1 ? '親子' : '島民';
      this.appendMsg('neighbor', `${ex.aName} ⇄ ${ex.bName}（${relLabel}）`, `${ex.aName}「${ex.aText}」\n${ex.bName}「${ex.bText}」`, ovB);
      this.onShowBubble({
        kind: 'direct',
        aId: ovA,
        bId: ovB,
        textA: ex.aText,
        textB: ex.bText,
        ttl: 5.2,
      });
    } else {
      const mon = generateDriftMonologue(focus, telemetry, '', this.tickNonce * 31 + fid);
      this.recentSelfSpeech = mon.text;
      this.appendMsg('monologue', `${name}（ひとりごと）`, mon.text);
      this.onShowBubble({
        kind: 'solo',
        aId: fid,
        text: mon.text,
        ttl: 5.0,
      });
    }
    this.scheduler.markEmitted(nowMs, pairKey);
  }
}
