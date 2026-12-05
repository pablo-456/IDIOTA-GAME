import { useState, useEffect, useRef } from 'react';
import { usePlatformActions } from '../../platform/hooks/usePlatformActions';
import { useAudio } from '../../shared/audio/useAudio';
import TurnTimerBar from '../../shared/components/TurnTimerBar/TurnTimerBar';
import { useIdiotaEvents } from './hooks/useIdiotaEvents';
import { sortIdiotaCards } from './idiotaRules';
import SetupPhase from './components/SetupPhase/SetupPhase';
import PlayingPhase from './components/PlayingPhase/PlayingPhase';
import SpectatorView from './components/SpectatorView/SpectatorView';
import MyVisiblesPanel from './components/MyVisiblesPanel/MyVisiblesPanel';
import SpecialPlayOverlay from './overlays/SpecialPlayOverlay/SpecialPlayOverlay';
import CrownOverlay from './overlays/CrownOverlay/CrownOverlay';
import CardRevealOverlay from './overlays/CardRevealOverlay/CardRevealOverlay';
import LastHiddenCardOverlay from './overlays/LastHiddenCardOverlay/LastHiddenCardOverlay';
import StartRouletteOverlay from './overlays/StartRouletteOverlay/StartRouletteOverlay';
import './IdiotaGame.css';

/**
 * IdiotaGame — Tablero aislado del juego IDIOTA bajo Baraja Maestra.
 * Envía comandos vía `game:command` y soporta revancha (`playAgain`) sin recargar.
 */
export default function IdiotaGame({
  roomState,
  myPlayerId,
  roomId,
  firstPlayer = null,
  onFirstPlayerDone,
  onLeave,
}) {
  const engineState = roomState?.engine ?? {};
  const status = roomState?.status ?? engineState.status ?? 'SETUP';
  const currentId = engineState.currentPlayerId ?? null;
  const isResolvingReveal = status === 'RESOLVING_REVEAL' || Boolean(engineState.pendingReveal);
  const isMyTurn = currentId === myPlayerId && !isResolvingReveal;

  const players = engineState.players ?? roomState?.players ?? [];
  const savedPlayers = engineState.savedPlayers ?? [];
  const amISaved = players.find((p) => p.id === myPlayerId)?.isSaved ?? false;
  const isHost = (roomState?.hostPlayerId ?? players[0]?.id) === myPlayerId;

  const { savedNotif, revealEvent, lastHiddenCardEvent, specialEvent, gameOverData } =
    useIdiotaEvents(myPlayerId);
  const { sendGameCommand, playAgain } = usePlatformActions();
  const { muted, toggleMute, unlock, play, startMusic } = useAudio();

  const [crownDone, setCrownDone] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [rouletteDone, setRouletteDone] = useState(false);
  const wasMyTurn = useRef(false);

  const showRoulette = !!firstPlayer?.id && !rouletteDone && status === 'PLAYING';

  useEffect(() => {
    if (firstPlayer?.id) setRouletteDone(false);
  }, [firstPlayer?.id]);

  useEffect(() => {
    if (status !== 'FINISHED') {
      setCrownDone(false);
    }
  }, [status]);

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

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  useEffect(() => {
    if (showRoulette) return;
    if (isMyTurn && status === 'PLAYING' && !amISaved && !wasMyTurn.current) {
      play('myTurn');
    }
    wasMyTurn.current = isMyTurn && status === 'PLAYING' && !amISaved;
  }, [isMyTurn, status, amISaved, play, showRoulette]);

  const handleConfirmSetup = (visibleIds) => {
    sendGameCommand(roomId, { type: 'CONFIRM_SETUP', visibleIds });
  };

  const handlePlayCards = (cardIds) => {
    play('playCard');
    sendGameCommand(roomId, { type: 'PLAY_CARDS', cardIds });
  };

  const handlePlayHidden = (slotIndex) => {
    play('playCard');
    sendGameCommand(roomId, { type: 'PLAY_HIDDEN', slotIndex });
  };

  const handlePickUp = () => {
    play('pickup');
    sendGameCommand(roomId, { type: 'PICK_UP_PILE', voluntary: true });
  };

  const handleRouletteDone = () => {
    setRouletteDone(true);
    onFirstPlayerDone?.();
  };

  const loserId = gameOverData?.loserId ?? engineState.loserId ?? null;
  const loserName =
    gameOverData?.loserName ??
    players.find((p) => p.id === loserId)?.username ??
    null;
  const amILoser = !!loserId && loserId === myPlayerId;

  return (
    <div className="game">
      <StartRouletteOverlay
        visible={showRoulette}
        players={players}
        winnerId={firstPlayer?.id}
        myId={myPlayerId}
        onDone={handleRouletteDone}
      />
      <LastHiddenCardOverlay event={lastHiddenCardEvent} myId={myPlayerId} />
      <CardRevealOverlay event={revealEvent} myId={myPlayerId} />
      <SpecialPlayOverlay event={specialEvent} myId={myPlayerId} />
      <CrownOverlay
        visible={status === 'FINISHED' && !crownDone}
        loserName={loserName}
        amILoser={amILoser}
        onDone={() => setCrownDone(true)}
      />

      <header className="game__topbar">
        <div className="game__topbar-left">
          <span className="game__logo">
            <span className="game__logo-suit" aria-hidden="true">♣</span>
            <span className="game__logo-brand">Baraja Maestra</span>
            <span className="game__logo-sep" aria-hidden="true">·</span>
            <span className="game__logo-game">IDIOTA</span>
          </span>
          <span className="game__room-code">{roomId}</span>
          <button
            type="button"
            className={`game__mute-btn${muted ? ' game__mute-btn--muted' : ''}`}
            onClick={() => {
              unlock();
              toggleMute();
            }}
            title={muted ? 'Activar sonido' : 'Silenciar'}
            aria-label={muted ? 'Activar sonido' : 'Silenciar'}
          >
            {muted ? '🔇' : '🔊'}
          </button>
        </div>

        <div className="game__topbar-center">
          <div
            className={`game__phase-badge${isMyTurn && status === 'PLAYING' ? ' game__phase-badge--myturn' : ''}`}
          >
            {status === 'SETUP' && '⚙ Fase de Configuración'}
            {status === 'RESOLVING_REVEAL' && '⏳ Resolviendo jugada…'}
            {status === 'PLAYING' &&
              (amISaved
                ? '✅ Estás a salvo — mirando la partida'
                : isMyTurn
                  ? '✦ Tu turno'
                  : `Turno de ${players.find((p) => p.id === currentId)?.username ?? '…'}`)}
            {status === 'FINISHED' && '🃏 Fin de partida'}
          </div>
          <TurnTimerBar timer={roomState?.timer} />
        </div>

        <div className="game__topbar-right">
          <button
            type="button"
            className="game__fullscreen-btn"
            onClick={toggleFullscreen}
            title={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
            aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
          >
            {isFullscreen ? '❐' : '⛶'}
          </button>
          <span className="game__deck-info">
            <span className="game__deck-info-label">Cartas restantes: </span>
            🃏 {engineState.deckRemaining ?? '—'}
          </span>
        </div>
      </header>

      {savedNotif && (
        <div className="game__saved-toast">
          🎉 ¡Te salvaste! Ya no tienes cartas.
          <br />
          <small>Sigue viendo la batalla de los demás…</small>
        </div>
      )}

      <main className="game__main">
        {status === 'SETUP' && (
          <SetupPhase
            myHand={engineState.myHand}
            isMeReady={players.find((p) => p.id === myPlayerId)?.isReady}
            onConfirmSetup={handleConfirmSetup}
          />
        )}

        {(status === 'PLAYING' || status === 'RESOLVING_REVEAL') && (
          <div className="game__playing-layout">
            {savedPlayers.length > 0 && (
              <aside className="game__saved-panel game__saved-panel--left">
                <div className="game__saved-panel-title">✅ A Salvo</div>
                {savedPlayers.map((sp, i) => (
                  <div
                    key={sp.id}
                    className={`game__saved-entry${sp.id === myPlayerId ? ' game__saved-entry--me' : ''}`}
                  >
                    <span className="game__saved-pos">#{i + 1}</span>
                    <span className="game__saved-avatar">
                      {sp.username.charAt(0).toUpperCase()}
                    </span>
                    <span className="game__saved-name">
                      {sp.id === myPlayerId ? 'Tú 🎉' : sp.username}
                    </span>
                  </div>
                ))}
              </aside>
            )}

            <div className="game__playing-center">
              {amISaved ? (
                <SpectatorView engineState={engineState} myId={myPlayerId} />
              ) : (
                <PlayingPhase
                  engineState={engineState}
                  myId={myPlayerId}
                  isResolvingReveal={isResolvingReveal}
                  onPlayCards={handlePlayCards}
                  onPlayHidden={handlePlayHidden}
                  onPickUp={handlePickUp}
                />
              )}
            </div>

            {!amISaved && (
              <MyVisiblesPanel
                visibles={sortIdiotaCards(
                  players.find((p) => p.id === myPlayerId)?.cartasVisibles
                )}
              />
            )}
          </div>
        )}

        {status === 'FINISHED' && crownDone && (
          <div className="game__finished">
            {amILoser ? (
              <>
                <div className="game__finished-trophy game__finished-trophy--loser">🤡</div>
                <h2 className="game__finished-title game__finished-title--loser">
                  TÚ ERES EL IDIOTA
                </h2>
                <p className="game__finished-subtitle">
                  Fuiste el último en quedarte con cartas. Más suerte la próxima vez.
                </p>
              </>
            ) : (
              <>
                <div className="game__finished-trophy">🎉</div>
                <h2 className="game__finished-title">¡Te salvaste!</h2>
                <p className="game__finished-winner">
                  {loserName ? (
                    <>
                      <strong>{loserName}</strong> es el idiota de esta ronda.
                    </>
                  ) : (
                    'La partida ha terminado.'
                  )}
                </p>
              </>
            )}

            {(savedPlayers.length > 0 || loserId) && (
              <div className="game__finished-ranking">
                <div className="game__finished-ranking-title">🏅 Orden de salvación</div>
                <div className="game__finished-ranking-list">
                  {savedPlayers.map((sp, i) => (
                    <div key={sp.id} className="game__finished-rank-entry">
                      <span className="game__finished-rank-pos">#{i + 1}</span>
                      <span className="game__finished-rank-name">
                        {sp.id === myPlayerId ? `${sp.username} (Tú)` : sp.username}
                      </span>
                    </div>
                  ))}
                  {loserId && (
                    <div className="game__finished-rank-entry game__finished-rank-entry--loser">
                      <span className="game__finished-rank-pos">🤡</span>
                      <span className="game__finished-rank-name">
                        {amILoser
                          ? `${loserName ?? 'Tú'} (Tú) — EL IDIOTA`
                          : `${loserName} — EL IDIOTA`}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="game__finished-actions">
              {isHost && (
                <button
                  type="button"
                  className="game__finished-replay-btn"
                  onClick={() => playAgain(roomId)}
                >
                  ✦ Jugar otra vez
                </button>
              )}
              <button
                type="button"
                className="game__finished-home-btn"
                onClick={() => onLeave?.()}
              >
                ↩ Salir al inicio
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
