/**
 * RateLimiter.js — Limitador de frecuencia por ventana deslizante.
 *
 * Protege los eventos WebSocket contra spam de creación de salas o ráfagas de comandos.
 */

class RateLimiter {
  /**
   * @param {object} [options]
   * @param {number} [options.maxRequests=25]
   * @param {number} [options.windowMs=5000]
   * @param {() => number} [options.nowFn=Date.now]
   */
  constructor({ maxRequests = 25, windowMs = 5_000, nowFn = Date.now } = {}) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this._now = nowFn;
    this._buckets = new Map();
  }

  /**
   * Registra un intento para `key` e indica si está permitido.
   * @param {string} key
   * @returns {{ allowed: boolean, remaining: number, retryAfterMs: number }}
   */
  consume(key) {
    const now = this._now();
    const cutoff = now - this.windowMs;
    const timestamps = (this._buckets.get(key) ?? []).filter((ts) => ts > cutoff);

    if (timestamps.length >= this.maxRequests) {
      const oldest = timestamps[0];
      const retryAfterMs = Math.max(1, oldest + this.windowMs - now);
      this._buckets.set(key, timestamps);
      return { allowed: false, remaining: 0, retryAfterMs };
    }

    timestamps.push(now);
    this._buckets.set(key, timestamps);
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - timestamps.length),
      retryAfterMs: 0,
    };
  }

  reset(key) {
    this._buckets.delete(key);
  }

  clear() {
    this._buckets.clear();
  }
}

module.exports = RateLimiter;
