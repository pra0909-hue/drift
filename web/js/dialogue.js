// DRIFT v0.1 — Resident Dialogue Controller (UZU L3 offline UI wrapper)

import {
  F_ACTIVE, F_ID, F_NAME_SEED, F_AGE, F_SEX, F_ISLAND_ID, F_DIALECT,
  F_PARTNER_ID, F_PARTNER_SEED, F_PARTNER_SEX, F_VORTEX_TTL,
  F_ENERGY, F_SATIETY, F_HYDRATION, F_WARMTH, F_GUT_TONE, F_STATE, F_HEALTH, F_PREG_FRAC,
  F_ANCESTOR_CAUSE, F_ANCESTOR_SEED,
  O_VALID, O_A_ID, O_B_ID, O_B_SEED, O_B_SEX, O_RELATION,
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
    this.onUpdateTicker = callbacks.onUpdateTicker || (() => {});
    this.scheduler = new DriftSpeechScheduler();
    this.autoSpeak = true;
    this.lastFocusId = 0;
    this.recentSelfSpeech = '';
    this.recentNeighborSpeech = '';
    this.recentLogLines = 0;
    this.lastAncestorSeed = 0;
    this.tickNonce = 1;
  }

  toggleAutoSpeak() {
    this.autoSpeak = !this.autoSpeak;
    if (this.dom.autoSpeakBtn) {
      this.dom.autoSpeakBtn.classList.toggle('active', this.autoSpeak);
      this.dom.autoSpeakBtn.textContent = this.autoSpeak ? '💭 自発発話' : '💭 静音';
    }
    return this.autoSpeak;
  }

  resetForNewFocus(focus) {
    const id = Number(focus[F_ID]) || 0;
    this.lastFocusId = id;
    this.recentSelfSpeech = '';
    this.recentNeighborSpeech = '';
    this.scheduler.reset();
    if (this.dom.chatLog) {
      this.dom.chatLog.innerHTML = '';
      this.recentLogLines = 0;
    }
    if (id !== 0) {
      const name = castawayName(Number(focus[F_NAME_SEED]) >>> 0, Number(focus[F_SEX]) || 0, Number(focus[F_DIALECT]) || 0);
      this.appendSystem(`${name}に耳を澄ませています。`);
    }
  }

  _scrollIfNearBottom() {
    const el = this.dom.chatLog;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (dist < 100) el.scrollTop = el.scrollHeight;
  }

  _trimLog() {
    const el = this.dom.chatLog;
    if (!el) return;
    while (el.children.length > 48) {
      el.removeChild(el.firstChild);
    }
  }

  appendMsg(cls, label, text, jumpId = 0) {
    const el = this.dom.chatLog;
    if (!el) return;
    const row = document.createElement('div');
    row.className = `chat-msg ${cls}`;
    const hdr = document.createElement('div');
    hdr.className = 'chat-meta';
    hdr.textContent = label;
    if (jumpId > 0) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'jump-link';
      btn.textContent = '追う';
      btn.addEventListener('click', () => this.onJumpAgent(jumpId));
      hdr.appendChild(btn);
    }
    const body = document.createElement('div');
    body.className = 'chat-text';
    body.textContent = text;
    row.appendChild(hdr);
    row.appendChild(body);
    el.appendChild(row);
    this._trimLog();
    this._scrollIfNearBottom();
  }

  appendSystem(text) {
    this.appendMsg('system', '観測記録', text);
  }

  async handleUserSend(rawText, focus, telemetry, aiCfg = null) {
    const text = String(rawText || '').trim();
    if (!text || Number(focus[F_ACTIVE]) < 0.5) return;
    this.appendMsg('user', 'あなた', text);

    const name = castawayName(Number(focus[F_NAME_SEED]) >>> 0, Number(focus[F_SEX]) || 0, Number(focus[F_DIALECT]) || 0);
    let reply = '';
    let sentiment = 0;
    let usedOnline = false;

    if (typeof window !== 'undefined' && /^https?:$/.test(window.location.protocol)) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 6000);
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
              body_desc: this.dom.focusBody?.textContent || '',
              mood_desc: this.dom.focusMood?.textContent || '',
              action_desc: this.dom.focusAct?.textContent || '',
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
        // Fallback transparently to offline UZU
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

    if (this.dom.focusEmpty) this.dom.focusEmpty.style.display = active ? 'none' : 'block';
    if (this.dom.focusCard) this.dom.focusCard.style.display = active ? 'flex' : 'none';

    if (!active) {
      this.lastFocusId = 0;
      this.onUpdateTicker('');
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
      } else {
        this.resetForNewFocus(focus);
      }
      this.lastFocusId = fid;
    }

    const name = castawayName(Number(focus[F_NAME_SEED]) >>> 0, Number(focus[F_SEX]) || 0, Number(focus[F_DIALECT]) || 0);
    const age = Number(focus[F_AGE]) || 0;
    const sex = Number(focus[F_SEX]) || 0;
    const preg = Number(focus[F_PREG_FRAC]) || 0;
    const vortex = Number(focus[F_VORTEX_TTL]) || 0;

    if (this.dom.focusName) this.dom.focusName.textContent = name;
    if (this.dom.focusSub) this.dom.focusSub.textContent = `${Math.floor(age)}歳・${describeLifePhase(age, sex)}`;
    if (this.dom.focusBody) {
      this.dom.focusBody.textContent = describeBodyState(
        focus[F_SATIETY], focus[F_HYDRATION], focus[F_WARMTH], focus[F_ENERGY], focus[F_HEALTH], preg
      );
    }
    if (this.dom.focusMood) this.dom.focusMood.textContent = describeGutTone(focus[F_GUT_TONE]);
    if (this.dom.focusAct) this.dom.focusAct.textContent = describeActionState(focus[F_STATE], preg);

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

    if (this.dom.focusVortex) {
      this.dom.focusVortex.textContent = vortex > 0.2
        ? `声の余韻 ${Math.ceil(vortex)}秒`
        : '声の余韻なし（島の音のみ）';
      this.dom.focusVortex.classList.toggle('active', vortex > 0.2);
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
      const relLabel = ex.rel === 2 ? '共棲の相棒' : ex.rel === 1 ? '親子' : '島民';
      this.appendMsg('neighbor', `${ex.aName} ⇄ ${ex.bName}（${relLabel}）`, `${ex.aName}「${ex.aText}」\n${ex.bName}「${ex.bText}」`, ovB);
      this.onUpdateTicker(`${ex.aName}「${ex.aText}」`);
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
      this.onUpdateTicker(mon.ticker);
      this.onShowBubble({
        kind: 'solo',
        aId: fid,
        text: mon.text,
        ttl: 4.8,
      });
    }
    this.scheduler.markEmitted(nowMs, pairKey);
  }
}
