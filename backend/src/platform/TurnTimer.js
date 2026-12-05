/**
 * TurnTimer.js — Temporizador determinista y cancelable por sala.
 *
 * Centraliza los timeouts de SETUP, TURN y RESOLVING_REVEAL fuera de la capa
 * de transporte (socket.io) para evitar fugas y condiciones de carrera.
 */

class TurnTimer {
  constructor() {
    this._timer = null;
    this._state = null;
  }

  get isActive() {
    return this._timer !== null;
  }

  /**
   * Programa un nuevo temporizador cancelando cualquier temporizador previo.
   * @param {string} type
   * @param {number} durationMs
   * @param {(type: string) => void} onExpire
   */
  schedule(type, durationMs, onExpire) {
    this.cancel();

    if (!Number.isFinite(durationMs) || durationMs <= 0) {
      return;
    }

    const expiresAt = Date.now() + durationMs;
    this._state = { type, durationMs, expiresAt };

    this._timer = setTimeout(() => {
      const expiredType = this._state?.type ?? type;
      this._timer = null;
      this._state = null;
      if (typeof onExpire === 'function') {
        onExpire(expiredType);
      }
    }, durationMs);
  }

  /** Cancela el temporizador activo, si existe. */
  cancel() {
    if (this._timer !== null) {
      clearTimeout(this._timer);
      this._timer = null;
    }
    this._state = null;
  }

  /** Devuelve una copia segura del estado actual del temporizador, o null. */
  getState() {
    if (!this._state) return null;
    return { ...this._state };
  }
}

module.exports = TurnTimer;
