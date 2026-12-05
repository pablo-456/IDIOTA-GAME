import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const createRoomMock = vi.fn();
const joinRoomMock = vi.fn();
const startGameMock = vi.fn();

vi.mock('../../hooks/useSocket', () => ({
  useSocket: () => ({
    connected: true,
    connectionPhase: 'connected',
    reconnect: vi.fn(),
    wakeServer: vi.fn(),
    on: () => () => {},
  }),
}));

vi.mock('../../hooks/usePlatformActions', () => ({
  usePlatformActions: () => ({
    createRoom: createRoomMock,
    joinRoom: joinRoomMock,
    startGame: startGameMock,
    listPublicRooms: vi.fn(),
  }),
}));

vi.mock('../../../shared/audio/useAudio', () => ({
  useAudio: () => ({
    muted: false,
    toggleMute: vi.fn(),
    unlock: vi.fn().mockResolvedValue(undefined),
    startMusic: vi.fn().mockResolvedValue(undefined),
  }),
}));

import Home from '../Home/Home';
import Lobby from '../Lobby/Lobby';
import GameHost from '../../components/GameHost';

describe('Baraja Maestra — Home, Lobby y GameHost', () => {
  beforeEach(() => {
    createRoomMock.mockClear();
    joinRoomMock.mockClear();
    startGameMock.mockClear();
  });

  it('RF-28 & RF-02: Home muestra marca Baraja Maestra, selector de catálogo y crea sala con gameType', async () => {
    render(<Home onGoToPublicLobbies={vi.fn()} onGoToBlog={vi.fn()} />);

    expect(screen.getByRole('heading', { name: /baraja maestra/i })).toBeInTheDocument();

    const idiotaBtn = screen.getByRole('button', { name: /idiota/i });
    const ternaBtn = screen.getByRole('button', { name: /terna y cuarta/i });

    expect(idiotaBtn).toBeEnabled();
    expect(ternaBtn).toBeDisabled();
    expect(ternaBtn).toHaveTextContent(/próximamente/i);

    const nameInput = screen.getByLabelText(/nombre de jugador/i);

    // Nombre vacío rechazado
    fireEvent.click(screen.getByRole('button', { name: /crear partida/i }));
    expect(createRoomMock).not.toHaveBeenCalled();

    // Nombre ofensivo rechazado
    fireEvent.change(nameInput, { target: { value: 'puto123' } });
    fireEvent.click(screen.getByRole('button', { name: /crear partida/i }));
    expect(createRoomMock).not.toHaveBeenCalled();

    // Nombre válido crea sala con gameType 'idiota'
    fireEvent.change(nameInput, { target: { value: 'Pablo' } });
    fireEvent.click(screen.getByRole('button', { name: /crear partida/i }));
    await vi.waitFor(() => {
      expect(createRoomMock).toHaveBeenCalledWith('Pablo', { gameType: 'idiota' });
    });
  });

  it('RF-04 & RF-28: Lobby lee límites min/max y nombre del juego dinámicamente', () => {
    const roomState = {
      roomId: 'ROOM99',
      gameType: 'terna-cuarta',
      gameName: 'Terna y Cuarta',
      minPlayers: 2,
      maxPlayers: 4,
      hostPlayerId: 'p1',
      players: [
        { id: 'p1', username: 'Pablo', isConnected: true, isHost: true },
        { id: 'p2', username: 'Ana', isConnected: true, isHost: false },
      ],
    };

    render(
      <Lobby
        roomId="ROOM99"
        roomState={roomState}
        myPlayerId="p1"
        isPublic={false}
        onLeave={vi.fn()}
      />
    );

    expect(screen.getByText(/terna y cuarta/i)).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('/ 4')).toBeInTheDocument();

    const startBtn = screen.getByRole('button', { name: /iniciar partida/i });
    expect(startBtn).toBeEnabled();
    fireEvent.click(startBtn);
    expect(startGameMock).toHaveBeenCalledWith('ROOM99');
  });

  it('GameHost monta el tablero según gameType y muestra fallback si no existe', () => {
    const MockBoard = ({ roomId }) => <div data-testid="mock-board">Mesa {roomId}</div>;
    const boards = { 'dummy-game': MockBoard };

    const { rerender } = render(
      <GameHost
        gameType="dummy-game"
        roomId="R1"
        roomState={{}}
        myPlayerId="p1"
        boards={boards}
      />
    );

    expect(screen.getByTestId('mock-board')).toHaveTextContent('Mesa R1');

    rerender(
      <GameHost
        gameType="desconocido"
        roomId="R1"
        roomState={{}}
        myPlayerId="p1"
        boards={boards}
      />
    );

    expect(screen.getByText(/juego no disponible/i)).toBeInTheDocument();
  });
});
