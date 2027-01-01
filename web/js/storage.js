// DRIFT v0.3 — Browser Auto-Save & Away-Time Calculator (localStorage, zero login)

const SAVE_KEY = 'drift_v03_save';
const SAVE_VER = 3;

function bytesToBase64(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/// Real 1 day (86400s) ≈ 1 island season (60 macro ticks), capped at 360 ticks (1.5 years)
/// so islands never silently go extinct when revisiting after weeks away.
export function computeAwayTicks(elapsedSec) {
  if (!Number.isFinite(elapsedSec) || elapsedSec < 120) return 0;
  return Math.min(360, Math.max(1, Math.round(elapsedSec / 1440)));
}

export function saveWorldToStorage(wasm, ptr, meta = {}) {
  if (!wasm || !ptr) return false;
  try {
    const len = wasm.drift_save_snapshot(ptr);
    if (!len) return false;
    const sp = wasm.drift_save_ptr(ptr);
    const bytes = new Uint8Array(wasm.memory.buffer, sp, len).slice();
    const payload = {
      v: SAVE_VER,
      savedAtMs: Date.now(),
      binB64: bytesToBase64(bytes),
      focusId: meta.focusId || 0,
      focusName: meta.focusName || '',
      soundEnabled: Boolean(meta.soundEnabled),
      recentLog: Array.isArray(meta.recentLog) ? meta.recentLog.slice(-6) : [],
    };
    localStorage.setItem(SAVE_KEY, JSON.stringify(payload));
    return true;
  } catch (_) {
    return false;
  }
}

export function loadWorldFromStorage(wasm) {
  if (!wasm) return null;
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.v !== SAVE_VER || typeof parsed.binB64 !== 'string') return null;
    const bytes = base64ToBytes(parsed.binB64);
    const ptrIn = wasm.drift_alloc_bytes(bytes.length);
    if (!ptrIn) return null;
    new Uint8Array(wasm.memory.buffer, ptrIn, bytes.length).set(bytes);
    const worldPtr = wasm.drift_restore_snapshot(ptrIn, bytes.length);
    wasm.drift_free_bytes(ptrIn, bytes.length);
    if (!worldPtr) return null;
    const elapsedSec = Math.max(0, (Date.now() - (Number(parsed.savedAtMs) || Date.now())) / 1000);
    return {
      ptr: worldPtr,
      elapsedSec,
      awayTicks: computeAwayTicks(elapsedSec),
      focusId: Number(parsed.focusId) || 0,
      focusName: String(parsed.focusName || ''),
      soundEnabled: Boolean(parsed.soundEnabled),
      recentLog: Array.isArray(parsed.recentLog) ? parsed.recentLog : [],
    };
  } catch (_) {
    return null;
  }
}

export function clearWorldStorage() {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch (_) {}
}
