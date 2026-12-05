import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';

const sendGameCommandMock = vi.fn();
const playAgainMock = vi.fn();

vi.mock('../../../platform/hooks/useSocket', () => ({
  useSocket: () => ({
    connected: true,
    on: () => () => {},
  }),
}));

vi.mock('../../../platform/hooks/usePlatformActions', () => ({
  usePlatformActions: () => ({
    sendGameCommand: sendGameCommandMock,
    playAgain: playAgainMock,
  }),
}));

vi.mock('../../../shared/audio/useAudio', () => ({
  useAudio: () => ({
    muted: false,
    toggleMute: vi.fn(),
    unlock: vi.fn().mockResolvedValue(undefined),
    play: vi.fn(),
    startMusic: vi.fn().mockResolvedValue(undefined),
    setMusicMood: vi.fn().mockResolvedValue(undefined),
  }),
}));

import IdiotaGame from '../IdiotaGame';

function makeRoomState(overrides = {}) {
  const engineOverrides = overrides.engine ?? {};
  return {
    roomId: 'ROOM1',
    gameType: 'idiota',
    gameName: 'Idiota',
    status: overrides.status ?? 'PLAYING',
    hostPlayerId: overrides.hostPlayerId ?? 'p1',
    timer: overrides.timer ?? null,
    players: [
      { id: 'p1', username: 'Pablo', isConnected: true, isHost: true },
      { id: 'p2', username: 'Ana', isConnected: true, isHost: false },
      { id: 'p3', username: 'Luis', isConnected: true, isHost: false },
    ],
    engine: {
      status: overrides.status ?? 'PLAYING',
      currentPlayerId: 'p1',
      pile: [],
      pileTopPower: 0,
      deckRemaining: 0,
      loserId: null,
      savedPlayers: [],
      pendingReveal: false,
      players: [
        {
          id: 'p1',
          username: 'Pablo',
          isReady: true,
          isSaved: false,
          isConnected: true,
          cartasVisibles: [],
          manoPrivadaCount: 0,
          cartasOcultasCount: 3,
        },
        {
          id: 'p2',
          username: 'Ana',
          isReady: true,
          isSaved: false,
          isConnected: true,
          cartasVisibles: [],
          manoPrivadaCount: 4,
          cartasOcultasCount: 4,
        },
        {
          id: 'p3',
          username: 'Luis',
          isReady: true,
          isSaved: false,
          isConnected: true,
          cartasVisibles: [],
          manoPrivadaCount: 4,
          cartasOcultasCount: 4,
        },
      ],
      myHand: {
        manoPrivada: [],
        cartasVisibles: [],
        hiddenSlotsCount: 3,
      },
      ...engineOverrides,
    },
  };
}

describe('IdiotaGame (módulo vertical frontend/src/games/idiota)', () => {
  beforeEach(() => {
    sendGameCommandMock.mockClear();
    playAgainMock.mockClear();
  });

  it('RF-11 & RF-18: en fase cartasOcultas permite elegir exactamente 1 posición y envía PLAY_HIDDEN', () => {
    const roomState = makeRoomState();
    const { container } = render(
      <IdiotaGame roomState={roomState} myPlayerId="p1" roomId="ROOM1" />
    );

    const handContainer = container.querySelector('.playing__hand-cards');
    const hiddenCards = within(handContainer).getAllByTitle('Carta oculta');
    expect(hiddenCards).toHaveLength(3);

    // Seleccionar primero slot 0, luego slot 1 → solo debe quedar seleccionado slot 1
    fireEvent.click(hiddenCards[0]);
    expect(hiddenCards[0]).toHaveClass('card--selected');

    fireEvent.click(hiddenCards[1]);
    expect(hiddenCards[0]).not.toHaveClass('card--selected');
    expect(hiddenCards[1]).toHaveClass('card--selected');

    const playBtn = screen.getByRole('button', { name: /jugar 1 carta/i });
    fireEvent.click(playBtn);

    expect(sendGameCommandMock).toHaveBeenCalledWith('ROOM1', {
      type: 'PLAY_HIDDEN',
      slotIndex: 1,
    });
  });

  it('RF-19: bloquea controles y muestra indicador durante RESOLVING_REVEAL', () => {
    const roomState = makeRoomState({
      status: 'RESOLVING_REVEAL',
      engine: {
        status: 'RESOLVING_REVEAL',
        pendingReveal: true,
        pile: [{ id: 'top-k', value: 'K', suit: '♠' }],
        myHand: {
          manoPrivada: [{ id: 'c-a', value: 'A', suit: '♥' }],
          cartasVisibles: [],
          hiddenSlotsCount: 4,
        },
      },
    });

    render(<IdiotaGame roomState={roomState} myPlayerId="p1" roomId="ROOM1" />);

    expect(screen.getByText(/resolviendo carta revelada/i)).toBeInTheDocument();
    const aceBtn = screen.getByTitle('A♥');
    expect(aceBtn).toBeDisabled();
    expect(screen.queryByRole('button', { name: /recoger mesa/i })).toBeDisabled();
  });

  it('RF-22: marca correctamente cartas especiales 2, 8 y JOKER en la mano de Idiota', () => {
    const roomState = makeRoomState({
      engine: {
        myHand: {
          manoPrivada: [
            { id: 'c2', value: '2', suit: '♠' },
            { id: 'c8', value: '8', suit: '♥' },
            { id: 'cj', value: 'JOKER', suit: '🃏' },
            { id: 'c5', value: '5', suit: '♦' },
          ],
          cartasVisibles: [],
          hiddenSlotsCount: 4,
        },
      },
    });

    render(<IdiotaGame roomState={roomState} myPlayerId="p1" roomId="ROOM1" />);

    expect(screen.getByTitle('2♠')).toHaveClass('card--special');
    expect(screen.getByTitle('8♥')).toHaveClass('card--special');
    const jokerBtn = screen.getByTitle('🃏');
    expect(jokerBtn).toHaveClass('card--joker');
    expect(jokerBtn).toHaveClass('card--special');
    expect(screen.getByTitle('5♦')).not.toHaveClass('card--special');
  });

  it('RF-07: en FINISHED el anfitrión puede pulsar Jugar otra vez (playAgain) y salir sin recargar', () => {
    const onLeaveMock = vi.fn();
    const roomState = makeRoomState({
      status: 'FINISHED',
      hostPlayerId: 'p1',
      engine: {
        status: 'FINISHED',
        loserId: 'p3',
        savedPlayers: [
          { id: 'p1', username: 'Pablo', savedAt: 1 },
          { id: 'p2', username: 'Ana', savedAt: 2 },
        ],
        myHand: { manoPrivada: [], cartasVisibles: [], hiddenSlotsCount: 0 },
      },
    });

    const { container } = render(
      <IdiotaGame
        roomState={roomState}
        myPlayerId="p1"
        roomId="ROOM1"
        onLeave={onLeaveMock}
      />
    );

    const crownBar = container.querySelector('.crown-overlay__timer-bar');
    expect(crownBar).toBeTruthy();
    fireEvent.animationEnd(crownBar);

    const replayBtn = screen.getByRole('button', { name: /jugar otra vez/i });
    fireEvent.click(replayBtn);
    expect(playAgainMock).toHaveBeenCalledWith('ROOM1');

    const exitBtn = screen.getByRole('button', { name: /salir al inicio/i });
    fireEvent.click(exitBtn);
    expect(onLeaveMock).toHaveBeenCalledTimes(1);
  });

  it('RF-29: muestra las cartas de la mano del jugador ordenadas de menor a mayor poder Idiota', () => {
    const roomState = makeRoomState({
      engine: {
        myHand: {
          manoPrivada: [
            { id: 'c2', value: '2', suit: '♠' },
            { id: 'c9', value: '9', suit: '♥' },
            { id: 'c3', value: '3', suit: '♦' },
            { id: 'cj', value: 'JOKER', suit: '🃏' },
            { id: 'c9b', value: '9', suit: '♣' },
            { id: 'c8', value: '8', suit: '♠' },
            { id: 'ca', value: 'A', suit: '♥' },
          ],
          cartasVisibles: [],
          hiddenSlotsCount: 4,
        },
      },
    });

    const { container } = render(
      <IdiotaGame roomState={roomState} myPlayerId="p1" roomId="ROOM1" />
    );

    const handContainer = container.querySelector('.playing__hand-cards');
    const cardButtons = within(handContainer).getAllByRole('button');
    const titles = cardButtons.map((btn) => btn.getAttribute('title'));

    const expectedNines =
      String('♣').localeCompare('♥') <= 0 ? ['9♣', '9♥'] : ['9♥', '9♣'];
    expect(titles).toEqual(['3♦', ...expectedNines, 'A♥', '2♠', '8♠', '🃏']);
  });

  it('RF-30: ordena los cuadros de rivales en orden circular de turno (después del último cuadro sigue el jugador local)', () => {
    const sixPlayers = [
      { id: 'p1', username: 'Ana', isReady: true, isSaved: false, isConnected: true, cartasVisibles: [], manoPrivadaCount: 4, cartasOcultasCount: 4 },
      { id: 'p2', username: 'Beto', isReady: true, isSaved: false, isConnected: true, cartasVisibles: [], manoPrivadaCount: 4, cartasOcultasCount: 4 },
      { id: 'p3', username: 'Pablo', isReady: true, isSaved: false, isConnected: true, cartasVisibles: [], manoPrivadaCount: 4, cartasOcultasCount: 4 },
      { id: 'p4', username: 'Diana', isReady: true, isSaved: false, isConnected: true, cartasVisibles: [], manoPrivadaCount: 4, cartasOcultasCount: 4 },
      { id: 'p5', username: 'Elena', isReady: true, isSaved: true, isConnected: true, cartasVisibles: [], manoPrivadaCount: 0, cartasOcultasCount: 0 },
      { id: 'p6', username: 'Fabián', isReady: true, isSaved: false, isConnected: true, cartasVisibles: [], manoPrivadaCount: 4, cartasOcultasCount: 4 },
    ];

    const roomState = makeRoomState({
      players: sixPlayers.map(({ id, username, isConnected }) => ({
        id,
        username,
        isConnected,
        isHost: id === 'p1',
      })),
      engine: {
        currentPlayerId: 'p4',
        players: sixPlayers,
        myHand: {
          manoPrivada: [{ id: 'c3', value: '3', suit: '♦' }],
          cartasVisibles: [],
          hiddenSlotsCount: 4,
        },
      },
    });

    const { container } = render(
      <IdiotaGame roomState={roomState} myPlayerId="p3" roomId="ROOM1" />
    );

    const renderedNames = Array.from(
      container.querySelectorAll('.opponent .opponent__name')
    ).map((el) => el.textContent);

    expect(renderedNames).toEqual(['Diana', 'Fabián', 'Ana', 'Beto']);
  });

  it('RF-31: estructura el topbar en 3 áreas semánticas (left, center con turno+temporizador, right con mazo)', () => {
    const roomState = makeRoomState({
      timer: { expiresAt: Date.now() + 25000, durationMs: 30000, type: 'TURN' },
      engine: {
        deckRemaining: 18,
      },
    });

    const { container } = render(
      <IdiotaGame roomState={roomState} myPlayerId="p1" roomId="ROOM1" />
    );

    const left = container.querySelector('.game__topbar-left');
    const center = container.querySelector('.game__topbar-center');
    const right = container.querySelector('.game__topbar-right');

    expect(left).toBeTruthy();
    expect(center).toBeTruthy();
    expect(right).toBeTruthy();

    expect(left.querySelector('.game__logo-brand')?.textContent).toMatch(/Baraja Maestra/i);
    expect(left.querySelector('.game__logo-game')?.textContent).toMatch(/IDIOTA/i);

    expect(center.querySelector('.game__phase-badge')?.textContent).toMatch(/Tu turno/i);
    expect(within(center).getByRole('timer')).toBeInTheDocument();

    expect(right.querySelector('.game__deck-info')?.textContent).toMatch(/18/);
  });

  it('RF-32: en FINISHED con 7 jugadores agrupa el listado en el contenedor scrollable .game__finished-ranking-list sin alterar el título', () => {
    const sevenPlayers = [
      { id: 'p1', username: 'Pablo', isReady: true, isSaved: true, isConnected: true, cartasVisibles: [], manoPrivadaCount: 0, cartasOcultasCount: 0 },
      { id: 'p2', username: 'Ana', isReady: true, isSaved: true, isConnected: true, cartasVisibles: [], manoPrivadaCount: 0, cartasOcultasCount: 0 },
      { id: 'p3', username: 'Luis', isReady: true, isSaved: true, isConnected: true, cartasVisibles: [], manoPrivadaCount: 0, cartasOcultasCount: 0 },
      { id: 'p4', username: 'Diana', isReady: true, isSaved: true, isConnected: true, cartasVisibles: [], manoPrivadaCount: 0, cartasOcultasCount: 0 },
      { id: 'p5', username: 'Elena', isReady: true, isSaved: true, isConnected: true, cartasVisibles: [], manoPrivadaCount: 0, cartasOcultasCount: 0 },
      { id: 'p6', username: 'Fabián', isReady: true, isSaved: true, isConnected: true, cartasVisibles: [], manoPrivadaCount: 0, cartasOcultasCount: 0 },
      { id: 'p7', username: 'Mateo', isReady: true, isSaved: false, isConnected: true, cartasVisibles: [], manoPrivadaCount: 2, cartasOcultasCount: 0 },
    ];

    const roomState = makeRoomState({
      status: 'FINISHED',
      players: sevenPlayers.map(({ id, username, isConnected }) => ({
        id,
        username,
        isConnected,
        isHost: id === 'p1',
      })),
      engine: {
        status: 'FINISHED',
        players: sevenPlayers,
        loserId: 'p7',
        savedPlayers: sevenPlayers.slice(0, 6).map((p, idx) => ({
          id: p.id,
          username: p.username,
          savedAt: idx + 1,
        })),
        myHand: { manoPrivada: [], cartasVisibles: [], hiddenSlotsCount: 0 },
      },
    });

    const { container } = render(
      <IdiotaGame roomState={roomState} myPlayerId="p1" roomId="ROOM1" />
    );

    const crownBar = container.querySelector('.crown-overlay__timer-bar');
    expect(crownBar).toBeTruthy();
    fireEvent.animationEnd(crownBar);

    expect(container.querySelector('.game__finished-trophy')?.textContent).toBe('🎉');
    expect(screen.getByRole('heading', { name: /te salvaste/i })).toBeInTheDocument();

    const rankingCard = container.querySelector('.game__finished-ranking');
    const rankingList = container.querySelector('.game__finished-ranking-list');
    const rankingTitle = rankingCard?.querySelector('.game__finished-ranking-title');

    expect(rankingTitle).toBeTruthy();
    expect(rankingList).toBeTruthy();
    expect(rankingList.contains(rankingTitle)).toBe(false);
    expect(rankingList.querySelectorAll('.game__finished-rank-entry')).toHaveLength(7);
    expect(rankingList.querySelector('.game__finished-rank-entry--loser')).toBeTruthy();
  });
});
