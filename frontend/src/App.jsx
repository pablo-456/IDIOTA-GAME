/**
 * App.jsx — Shell de navegación HOME → PUBLIC_LOBBIES → LOBBY → GAME de Baraja Maestra.
 */

import { useRoomSession } from './platform/hooks/useRoomSession';
import { useSocket } from './platform/hooks/useSocket';
import Home from './platform/pages/Home/Home';
import PublicLobbies from './platform/pages/PublicLobbies/PublicLobbies';
import Lobby from './platform/pages/Lobby/Lobby';
import Blog from './platform/pages/Blog/Blog';
import GameHost from './platform/components/GameHost';
import './App.css';

export default function App() {
  const {
    screen,
    roomId,
    myPlayerId,
    gameType,
    roomState,
    serverError,
    clearServerError,
    firstPlayer,
    clearFirstPlayer,
    pendingUsername,
    goHome,
    goToPublicLobbies,
    goToBlog,
  } = useRoomSession();

  const { connected, reconnect } = useSocket();
  const inMatch = screen === 'LOBBY' || screen === 'GAME';

  return (
    <div className="app">
      {serverError && (
        <div className="app__error-banner" role="alert">
          <span>⚠ {serverError}</span>
          <button type="button" onClick={clearServerError} aria-label="Cerrar">
            ✕
          </button>
        </div>
      )}

      {inMatch && !connected && (
        <div className="app__reconnect-banner" role="status">
          <span>Reconectando al servidor…</span>
          <button type="button" onClick={() => reconnect()}>
            Reintentar
          </button>
        </div>
      )}

      <div className="app__screen" key={screen}>
        {screen === 'HOME' && (
          <Home onGoToPublicLobbies={goToPublicLobbies} onGoToBlog={goToBlog} />
        )}
        {screen === 'BLOG' && <Blog onBack={goHome} />}
        {screen === 'PUBLIC_LOBBIES' && (
          <PublicLobbies username={pendingUsername} onBack={goHome} />
        )}
        {screen === 'LOBBY' && (
          <Lobby
            roomId={roomId}
            roomState={roomState}
            myPlayerId={myPlayerId}
            isPublic={Boolean(roomState?.isPublic)}
            onLeave={goHome}
          />
        )}
        {screen === 'GAME' && (
          <GameHost
            gameType={gameType}
            roomState={roomState}
            myPlayerId={myPlayerId}
            roomId={roomId}
            firstPlayer={firstPlayer}
            onFirstPlayerDone={clearFirstPlayer}
            onLeave={goHome}
          />
        )}
      </div>
    </div>
  );
}
