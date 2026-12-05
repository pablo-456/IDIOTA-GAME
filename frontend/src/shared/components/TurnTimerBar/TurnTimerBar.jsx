import { useEffect, useState } from 'react';
import './TurnTimerBar.css';

/**
 * Barra regresiva compartida para temporizadores del servidor (SETUP, TURN, REVEAL).
 */
export default function TurnTimerBar({ timer }) {
  const [remainingMs, setRemainingMs] = useState(0);

  useEffect(() => {
    if (!timer?.expiresAt) {
      setRemainingMs(0);
      return undefined;
    }

    const update = () => {
      setRemainingMs(Math.max(0, timer.expiresAt - Date.now()));
    };
    update();
    const id = setInterval(update, 250);
    return () => clearInterval(id);
  }, [timer?.expiresAt, timer?.type]);

  if (!timer?.expiresAt || !timer?.durationMs) return null;

  const seconds = Math.ceil(remainingMs / 1000);
  const pct = Math.min(100, Math.max(0, (remainingMs / timer.durationMs) * 100));
  const urgent = seconds <= 10;

  return (
    <div
      className={`turn-timer${urgent ? ' turn-timer--urgent' : ''}`}
      role="timer"
      aria-label={`Tiempo restante: ${seconds} segundos`}
    >
      <div className="turn-timer__track">
        <div className="turn-timer__fill" style={{ width: `${pct}%` }} />
      </div>
      <span className="turn-timer__label">{seconds}s</span>
    </div>
  );
}
