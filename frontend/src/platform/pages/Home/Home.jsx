import { useState, useEffect, useRef } from 'react';
import { useSocket } from '../../hooks/useSocket';
import { usePlatformActions } from '../../hooks/usePlatformActions';
import { useAudio } from '../../../shared/audio/useAudio';
import { isMusicPlaying } from '../../../audio/music';
import { PUBLIC_ROOMS_ENABLED } from '../../../shared/constants/features';
import { getUsernameValidationError } from '../../../shared/utils/usernameModeration';
import { GAMES_CATALOG } from '../../constants/gamesCatalog';
import MuteButton from '../../../shared/components/MuteButton/MuteButton';
import './Home.css';

const DONATION_URL = 'https://ko-fi.com/idiotagame';

const BG_SUITS = [
  { s: '♠', i: 0 }, { s: '♥', i: 1 }, { s: '♦', i: 2 }, { s: '♣', i: 3 },
  { s: '♠', i: 4 }, { s: '♥', i: 5 }, { s: '♣', i: 6 }, { s: '♦', i: 7 },
  { s: '♠', i: 8 }, { s: '♥', i: 9 },
];

const PATCH_NOTES = [
  'Plataforma renovada bajo la marca Baraja Maestra.',
  'Motor de Idiota blindado con reconexión resiliente.',
  'Próximamente: Terna y Cuarta como segundo juego.',
];

export default function Home({ onGoToPublicLobbies, onGoToBlog }) {
  const { connected, connectionPhase, reconnect, wakeServer } = useSocket();
  const { createRoom, joinRoom } = usePlatformActions();
  const { unlock, startMusic } = useAudio();
  const [username, setUsername] = useState('');
  const [roomCode, setRoomCode] = useState('');
  const [selectedGame, setSelectedGame] = useState('idiota');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(null);
  const [slowConnect, setSlowConnect] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const musicStarted = useRef(false);

  const activeGame = GAMES_CATALOG.find((g) => g.id === selectedGame) ?? GAMES_CATALOG[0];

  useEffect(() => {
    wakeServer();
  }, [wakeServer]);

  useEffect(() => {
    if (connected) {
      setSlowConnect(false);
      return undefined;
    }
    const t = setTimeout(() => setSlowConnect(true), 4000);
    return () => clearTimeout(t);
  }, [connected]);

  useEffect(() => {
    const begin = async () => {
      if (musicStarted.current) return;
      await unlock();
      await startMusic();
      if (isMusicPlaying()) musicStarted.current = true;
    };
    const onGesture = () => {
      begin();
    };

    window.addEventListener('pointerdown', onGesture);
    window.addEventListener('keydown', onGesture);
    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }, [unlock, startMusic]);

  function validate(requireRoom = false) {
    const nameError = getUsernameValidationError(username);
    if (nameError) {
      setError(nameError);
      return false;
    }
    if (requireRoom && !roomCode.trim()) {
      setError('Ingresa el código de la sala para unirte.');
      return false;
    }
    setError('');
    return true;
  }

  async function handleCreate() {
    if (!validate()) return;
    await unlock();
    await startMusic();
    musicStarted.current = true;
    setLoading('create');
    createRoom(username.trim(), { gameType: selectedGame });
  }

  async function handleJoin() {
    if (!validate(true)) return;
    await unlock();
    await startMusic();
    musicStarted.current = true;
    setLoading('join');
    joinRoom(username.trim(), roomCode.trim().toUpperCase());
  }

  async function handlePublicRooms() {
    if (!PUBLIC_ROOMS_ENABLED) return;
    if (!validate()) return;
    await unlock();
    await startMusic();
    musicStarted.current = true;
    onGoToPublicLobbies?.(username.trim());
  }

  return (
    <div className="home">
      <MuteButton floating />

      <button
        type="button"
        className={`home__info-toggle${sidebarOpen ? ' home__info-toggle--open' : ''}`}
        onClick={() => setSidebarOpen((o) => !o)}
        aria-expanded={sidebarOpen}
        aria-controls="home-sidebar"
      >
        {sidebarOpen ? 'Cerrar' : 'Info'}
      </button>

      {sidebarOpen && (
        <button
          type="button"
          className="home__sidebar-backdrop"
          aria-label="Cerrar información"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <div className="home__bg-pattern" aria-hidden="true">
        {BG_SUITS.map(({ s, i }) => (
          <span key={i} className={`home__suit home__suit--${i}`} style={{ '--i': i }}>
            {s}
          </span>
        ))}
      </div>

      <aside
        id="home-sidebar"
        className={`home__sidebar${sidebarOpen ? ' home__sidebar--open' : ''}`}
      >
        <div className="home__side-block home__side-block--support">
          <div className="home__side-block-deco" aria-hidden="true">♛</div>
          <p className="home__side-label">Apoya el proyecto</p>
          <p className="home__side-desc">
            Este proyecto es gratuito y así seguirá.<br />
            Si te divierte, considera invitarme un café ☕
          </p>
          <a
            className="home__support-btn"
            href={DONATION_URL || '#'}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => {
              if (!DONATION_URL) e.preventDefault();
            }}
          >
            <span className="home__support-icon">☕</span>
            <span>¡Apoya Baraja Maestra!</span>
          </a>
        </div>

        <div className="home__side-block home__side-block--support">
          <div className="home__side-block-deco" aria-hidden="true">📚</div>
          <p className="home__side-label">Información</p>
          <p className="home__side-desc">Conoce los juegos y sus reglas.</p>
          <button type="button" className="home__support-btn" onClick={onGoToBlog}>
            <span className="home__support-icon">📚</span>
            <span>Conocer más</span>
          </button>
        </div>

        <div className="home__side-block home__side-block--notes">
          <div className="home__side-divider" aria-hidden="true">
            <span>♠</span><span>♥</span><span>♦</span><span>♣</span>
          </div>
          <p className="home__side-label">Novedades</p>
          <ul className="home__patch-notes">
            {PATCH_NOTES.map((note, i) => (
              <li key={i} className="home__patch-note">
                <span className="home__patch-bullet">✦</span>
                {note}
              </li>
            ))}
          </ul>
        </div>
      </aside>

      <div className="home__card">
        <header className="home__header">
          <div className="home__crown" aria-hidden="true">♛</div>
          <h1 className="home__title">Baraja Maestra</h1>
          <p className="home__subtitle">Tu mesa privada de juegos de cartas en tiempo real</p>
          <p className="home__subtitle">BY PABLO-456</p>
          <div className="home__divider">
            <span>♠</span><span>♥</span><span>♦</span><span>♣</span>
          </div>
        </header>

        <div
          className={`home__conn-badge ${
            connected
              ? 'home__conn-badge--ok'
              : connectionPhase === 'failed'
                ? 'home__conn-badge--fail'
                : 'home__conn-badge--off'
          }`}
        >
          <span className="home__conn-dot" />
          <span className="home__conn-text">
            {connected
              ? 'Conectado al servidor'
              : connectionPhase === 'failed'
                ? 'No se pudo conectar'
                : slowConnect
                  ? 'Despertando servidor… puede tardar ~1 min'
                  : connectionPhase === 'reconnecting'
                    ? 'Reconectando…'
                    : 'Conectando…'}
          </span>
          {!connected && (
            <button type="button" className="home__conn-retry" onClick={() => reconnect()}>
              Reconectar
            </button>
          )}
        </div>

        <div className="home__form">
          <div className="home__field">
            <span className="home__label">Elige un juego</span>
            <div className="home__games" role="group" aria-label="Selector de juego">
              {GAMES_CATALOG.map((game) => {
                const isSelected = selectedGame === game.id;
                return (
                  <button
                    key={game.id}
                    type="button"
                    disabled={!game.available}
                    className={[
                      'home__game-card',
                      isSelected ? 'home__game-card--active' : '',
                      !game.available ? 'home__game-card--soon' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onClick={() => game.available && setSelectedGame(game.id)}
                  >
                    <span className="home__game-icon">{game.icon}</span>
                    <span className="home__game-info">
                      <span className="home__game-name">{game.name}</span>
                      <span className="home__game-meta">
                        {game.available ? game.playersLabel : 'Próximamente'}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="home__field">
            <label className="home__label" htmlFor="username">Nombre de jugador</label>
            <input
              id="username"
              className="home__input"
              type="text"
              placeholder="¿Cómo te llamas?"
              maxLength={20}
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                setError('');
              }}
              onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
              autoComplete="off"
            />
          </div>

          <div className="home__field">
            <label className="home__label" htmlFor="roomcode">
              Código de sala <span className="home__label-opt">(Solo si eres invitado ingresa el código)</span>
            </label>
            <input
              id="roomcode"
              className="home__input home__input--code"
              type="text"
              placeholder="ABC123"
              maxLength={6}
              value={roomCode}
              onChange={(e) => {
                setRoomCode(e.target.value.toUpperCase());
                setError('');
              }}
              autoComplete="off"
            />
          </div>

          {error && <p className="home__error" role="alert">⚠ {error}</p>}

          <div className="home__actions">
            <button
              type="button"
              className="home__btn home__btn--primary"
              onClick={handleCreate}
              disabled={!connected || loading !== null}
            >
              {loading === 'create' ? <span className="home__spinner" /> : '✦'}
              <span>Crear Partida</span>
            </button>

            <div className="home__separator">
              <span>o</span>
            </div>

            <button
              type="button"
              className="home__btn home__btn--secondary"
              onClick={handleJoin}
              disabled={!connected || loading !== null}
            >
              {loading === 'join' ? <span className="home__spinner" /> : '→'}
              <span>Unirse a Partida</span>
            </button>

            <div className="home__separator">
              <span>o</span>
            </div>

            <button
              type="button"
              className={`home__btn home__btn--public${!PUBLIC_ROOMS_ENABLED ? ' home__btn--soon' : ''}`}
              onClick={handlePublicRooms}
              disabled={!PUBLIC_ROOMS_ENABLED || !connected || loading !== null}
              title={
                PUBLIC_ROOMS_ENABLED
                  ? 'Ver y crear salas públicas'
                  : 'Salas públicas próximamente'
              }
            >
              <span>◈</span>
              <span>
                {PUBLIC_ROOMS_ENABLED ? 'Salas públicas' : 'Salas públicas próximamente'}
              </span>
            </button>
          </div>
        </div>

        <footer className="home__footer">
          {activeGame.name} · {activeGame.playersLabel} · Multijugador en tiempo real
        </footer>
      </div>
    </div>
  );
}
