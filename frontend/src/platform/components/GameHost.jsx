import IdiotaGame from '../../games/idiota/IdiotaGame';

const DEFAULT_GAME_BOARDS = {
  idiota: IdiotaGame,
};

/**
 * GameHost — Contenedor polimórfico que monta el tablero según `gameType`.
 */
export default function GameHost({
  gameType,
  roomState,
  myPlayerId,
  roomId,
  firstPlayer = null,
  onFirstPlayerDone,
  onLeave,
  boards = DEFAULT_GAME_BOARDS,
}) {
  const BoardComponent = boards?.[gameType];

  if (!BoardComponent) {
    return (
      <div className="game-host__fallback" role="alert">
        <h2>Juego no disponible: {gameType || 'desconocido'}</h2>
        <p>Este modo de juego aún no está cargado en el cliente.</p>
        {onLeave && (
          <button type="button" onClick={onLeave}>
            Volver al inicio
          </button>
        )}
      </div>
    );
  }

  return (
    <BoardComponent
      roomState={roomState}
      myPlayerId={myPlayerId}
      roomId={roomId}
      firstPlayer={firstPlayer}
      onFirstPlayerDone={onFirstPlayerDone}
      onLeave={onLeave}
    />
  );
}
