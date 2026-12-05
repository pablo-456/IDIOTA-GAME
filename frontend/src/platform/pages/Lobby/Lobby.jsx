import { useEffect, useState } from 'react';
import { usePlatformActions } from '../../hooks/usePlatformActions';
import { useAudio } from '../../../shared/audio/useAudio';
import MuteButton from '../../../shared/components/MuteButton/MuteButton';
import './Lobby.css';

/**
 * Lobby — Sala de espera agnóstica de Baraja Maestra.
 * Lee dinámicamente gameName, minPlayers, maxPlayers y hostPlayerId.
 */
export default function Lobby({ roomId, roomState, myPlayerId, isPublic = false, onLeave }) {
  const { startGame } = usePlatformActions();
  const { unlock, startMusic } = useAudio();
  const [copied, setCopied] = useState(false);
  const [starting, setStarting] = useState(false);

  const players = roomState?.players ?? [];
  const minPlayers = roomState?.minPlayers ?? 3;
  const maxPlayers = roomState?.maxPlayers ?? 7;
  const gameName = roomState?.gameName ?? 'Idiota';
  const hostId = roomState?.hostPlayerId ?? players[0]?.id;
  const isHost = hostId === myPlayerId;
  const canStart = players.length >= minPlayers && players.length <= maxPlayers;
  const missingPlayers = Math.max(0, minPlayers - players.length);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await unlock();
      if (!cancelled) await startMusic();
    })();
    return () => {
      cancelled = true;
    };
  }, [unlock, startMusic]);

  function handleCopy() {
    navigator.clipboard?.writeText(roomId).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  function handleStart() {
    if (!canStart) return;
    setStarting(true);
    startGame(roomId);
  }

  useEffect(() => {
    setStarting(false);
  }, [roomState]);

  const progressPct = Math.min(100, (players.length / maxPlayers) * 100);
  const minMarkerPct = (minPlayers / maxPlayers) * 100;

  return (
    <div className="lobby">
      <MuteButton floating />
      <div className="lobby__bg-pattern" aria-hidden="true" />

      <div className="lobby__wrapper">
        <div className="lobby__code-panel">
          <div className="lobby__game-pill">
            Baraja Maestra · <strong>{gameName}</strong>
          </div>

          {isPublic ? (
            <>
              <p className="lobby__code-label">Tipo de sala</p>
              <div className="lobby__public-badge" role="status">
                Este lobby es público
              </div>
              <p className="lobby__code-hint">Visible en el listado de salas públicas</p>
              <p className="lobby__code-secondary">Código · {roomId}</p>
            </>
          ) : (
            <>
              <p className="lobby__code-label">Código de sala</p>
              <div className="lobby__code-display">
                <span className="lobby__code-text">{roomId}</span>
                <button
                  type="button"
                  className="lobby__copy-btn"
                  onClick={handleCopy}
                  title="Copiar código"
                >
                  {copied ? '✓' : '⧉'}
                </button>
              </div>
              <p className="lobby__code-hint">
                {copied ? '¡Copiado!' : 'Comparte este código con tus amigos'}
              </p>
            </>
          )}
        </div>

        <div className="lobby__players-panel">
          <div className="lobby__players-header">
            <h2 className="lobby__players-title">Jugadores</h2>
            <span className="lobby__players-count">
              {players.length} <span className="lobby__count-sep">/ {maxPlayers}</span>
            </span>
          </div>

          <div
            className="lobby__progress-bar"
            role="progressbar"
            aria-valuenow={players.length}
            aria-valuemax={maxPlayers}
          >
            <div className="lobby__progress-fill" style={{ width: `${progressPct}%` }} />
            <div className="lobby__progress-min" style={{ left: `${minMarkerPct}%` }} />
          </div>

          <ul className="lobby__players-list">
            {players.map((player, idx) => (
              <li
                key={player.id}
                className={`lobby__player ${player.id === myPlayerId ? 'lobby__player--me' : ''}`}
                style={{ animationDelay: `${idx * 80}ms` }}
              >
                <div className="lobby__player-avatar">
                  {player.username.charAt(0).toUpperCase()}
                </div>
                <div className="lobby__player-info">
                  <span className="lobby__player-name">
                    {player.username}
                    {player.id === myPlayerId && <span className="lobby__player-you"> (tú)</span>}
                  </span>
                  {player.id === hostId && <span className="lobby__player-role">Anfitrión</span>}
                  {player.isConnected === false && (
                    <span className="lobby__player-reconnect">Reconectando…</span>
                  )}
                </div>
                <div className="lobby__player-status">
                  <span className="lobby__status-dot lobby__status-dot--ready" />
                </div>
              </li>
            ))}

            {Array.from({ length: Math.max(0, minPlayers - players.length) }).map((_, i) => (
              <li key={`empty-${i}`} className="lobby__player lobby__player--empty">
                <div className="lobby__player-avatar lobby__player-avatar--empty">?</div>
                <span className="lobby__player-waiting">Esperando jugador…</span>
              </li>
            ))}
          </ul>

          <button
            type="button"
            className="lobby__home-btn"
            onClick={() => onLeave?.()}
          >
            ↩ Volver al inicio
          </button>

          <div className="lobby__footer-zone">
            {isHost ? (
              <>
                {missingPlayers > 0 && (
                  <p className="lobby__hint">
                    Necesitas <strong>{missingPlayers}</strong> jugador{missingPlayers !== 1 ? 'es' : ''} más para comenzar
                  </p>
                )}
                <button
                  type="button"
                  className={`lobby__start-btn ${canStart && !starting ? 'lobby__start-btn--ready' : ''}`}
                  onClick={handleStart}
                  disabled={!canStart || starting}
                >
                  {starting ? (
                    <>
                      <span className="lobby__spinner" /> Iniciando…
                    </>
                  ) : canStart ? (
                    <>✦ Iniciar Partida</>
                  ) : (
                    <>Esperando jugadores…</>
                  )}
                </button>
              </>
            ) : (
              <div className="lobby__waiting">
                <div className="lobby__waiting-dots">
                  <span /><span /><span />
                </div>
                <p>Esperando que el anfitrión inicie la partida</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
