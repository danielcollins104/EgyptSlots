// ============================================================================
// ACCESSIBLE AUDIO CAPTION BUS (D/HoH & MUTED VISUAL SOUND ALTERNATIVES)
// ============================================================================
// Publishes structured, concise visual sound descriptors for critical gameplay
// audio events so Deaf, hard-of-hearing, or muted-in-public players receive
// full informational parity without acoustic deception.
//
// Categories align with honest net-result semantics:
//   'neutral'     -> partial returns (below wager), break-even, subtle cues
//   'win'         -> genuine net wins (small / medium / large)
//   'jackpot'     -> confirmed server-verified jackpot tiers
//   'bonus'       -> bonus chamber, free spins, multipliers, special scatters
//   'achievement' -> mission, collection, milestone unlocks
//   'system'      -> audio profile / accessibility state changes
// ============================================================================

export const CAPTION_CATEGORIES = Object.freeze({
  NEUTRAL: 'neutral',
  WIN: 'win',
  JACKPOT: 'jackpot',
  BONUS: 'bonus',
  ACHIEVEMENT: 'achievement',
  SYSTEM: 'system',
});

export class AudioCaptionBus {
  constructor({ maxHistory = 12, defaultTtlMs = 2600 } = {}) {
    this.maxHistory = maxHistory;
    this.defaultTtlMs = defaultTtlMs;
    this.listeners = new Set();
    this.history = [];
    this._seq = 0;
    this.enabled = false;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (!this.enabled) {
      this._emit(null);
    }
  }

  isEnabled() {
    return this.enabled;
  }

  subscribe(cb) {
    if (typeof cb !== 'function') return () => {};
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  emit({
    label,
    detail = '',
    category = CAPTION_CATEGORIES.NEUTRAL,
    soundId = '',
    ttlMs = this.defaultTtlMs,
    priority = 1,
  } = {}) {
    if (!label) return null;
    const entry = {
      id: ++this._seq,
      label: String(label),
      detail: detail ? String(detail) : '',
      category,
      soundId: String(soundId || ''),
      ttlMs: Math.max(800, Math.min(8000, Number(ttlMs) || this.defaultTtlMs)),
      priority: Number(priority) || 1,
      ts: Date.now(),
    };
    this.history.push(entry);
    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }
    if (this.enabled) {
      this._emit(entry);
    }
    return entry;
  }

  _emit(entry) {
    this.listeners.forEach((cb) => {
      try {
        cb(entry);
      } catch (_) {}
    });
  }

  getHistory() {
    return [...this.history];
  }

  clear() {
    this.history = [];
    this._emit(null);
  }
}

export const audioCaptionBus = new AudioCaptionBus();
