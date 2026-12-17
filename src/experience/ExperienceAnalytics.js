// ============================================================================
// EXPERIENCE ANALYTICS (`src/experience/ExperienceAnalytics.js`)
// ============================================================================
// Local-only, privacy-preserving telemetry ring buffer measuring perceived
// responsiveness (spin-to-resolve latency), outcome clarity (net wins vs
// partial returns), and accessibility adoption. Zero PII, zero network calls.
// ============================================================================

const MAX_SAMPLES = 100;

class ExperienceAnalytics {
  constructor() {
    this.spinLatenciesMs = [];
    this.fpsSamples = [];
    this.eventCounts = {};
    this._pendingSpinStartMs = null;
  }

  markSpinRequested() {
    this._pendingSpinStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.increment('spin_requested');
  }

  markSpinResolved() {
    if (this._pendingSpinStartMs !== null) {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const elapsed = Math.max(0, Math.round(now - this._pendingSpinStartMs));
      this._pendingSpinStartMs = null;
      this.spinLatenciesMs.push(elapsed);
      if (this.spinLatenciesMs.length > MAX_SAMPLES) {
        this.spinLatenciesMs.shift();
      }
    }
    this.increment('spin_resolved');
  }

  recordFpsSample(fps) {
    const val = Number(fps);
    if (!Number.isFinite(val) || val <= 0) return;
    this.fpsSamples.push(Math.round(val));
    if (this.fpsSamples.length > MAX_SAMPLES) {
      this.fpsSamples.shift();
    }
  }

  increment(eventName) {
    this.eventCounts[eventName] = (this.eventCounts[eventName] || 0) + 1;
  }

  getSnapshot() {
    const avgLatencyMs =
      this.spinLatenciesMs.length > 0
        ? Math.round(this.spinLatenciesMs.reduce((a, b) => a + b, 0) / this.spinLatenciesMs.length)
        : 0;
    const avgFps =
      this.fpsSamples.length > 0
        ? Math.round(this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length)
        : 0;
    return {
      sampleCount: this.spinLatenciesMs.length,
      avgSpinLatencyMs: avgLatencyMs,
      avgFps,
      eventCounts: { ...this.eventCounts },
    };
  }
}

export const experienceAnalytics = new ExperienceAnalytics();
