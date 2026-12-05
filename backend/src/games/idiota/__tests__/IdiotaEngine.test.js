import { describe, it, expect } from 'vitest';
import IdiotaEngine from '../IdiotaEngine';

function makePlayers(count = 3) {
  return Array.from({ length: count }, (_, i) => ({
    playerId: `p${i + 1}`,
    username: `Jugador${i + 1}`,
  }));
}

function startAndConfirmAll(engine, players = makePlayers(3)) {
  const startRes = engine.start(players);
  expect(startRes.ok).toBe(true);

  let lastRes = null;
  for (const p of players) {
    const view = engine.getPrivateView(p.playerId);
    const visibleIds = view.myHand.manoPrivada.slice(0, 4).map((c) => c.id);
    lastRes = engine.handleCommand(p.playerId, {
      type: 'CONFIRM_SETUP',
      visibleIds,
    });
    expect(lastRes.ok).toBe(true);
  }
  return lastRes;
}

describe('IdiotaEngine (motor determinista y Fog of War)', () => {
  it('valida cantidad de jugadores (3..7) y reparte 4 ocultas + 8 de elección en SETUP', () => {
    const engineLow = new IdiotaEngine();
    expect(engineLow.start(makePlayers(2)).ok).toBe(false);

    const engineHigh = new IdiotaEngine();
    expect(engineHigh.start(makePlayers(8)).ok).toBe(false);

    const players = makePlayers(3);
    const engine = new IdiotaEngine({ rng: () => 0.25 });
    const startRes = engine.start(players);

    expect(startRes.ok).toBe(true);
    expect(startRes.nextTimer).toEqual({ type: 'SETUP', durationMs: 60_000 });

    const pub = engine.getPublicView();
    expect(pub.status).toBe('SETUP');
    expect(pub.deckRemaining).toBe(108 - 36);

    for (const p of players) {
      const priv = engine.getPrivateView(p.playerId);
      expect(priv.myHand.manoPrivada).toHaveLength(8);
      expect(priv.myHand.cartasVisibles).toHaveLength(0);
      expect(priv.myHand.hiddenSlotsCount).toBe(4);
    }
  });

  it('RF-17: valida CONFIRM_SETUP y transiciona a PLAYING al confirmar todos', () => {
    const players = makePlayers(3);
    const engine = new IdiotaEngine({ rng: () => 0 });
    engine.start(players);

    const p1Hand = engine.getPrivateView('p1').myHand.manoPrivada;
    const p2Hand = engine.getPrivateView('p2').myHand.manoPrivada;

    // Rechaza menos de 4 o duplicados o cartas ajenas
    expect(
      engine.handleCommand('p1', { type: 'CONFIRM_SETUP', visibleIds: [p1Hand[0].id] }).ok
    ).toBe(false);
    expect(
      engine.handleCommand('p1', {
        type: 'CONFIRM_SETUP',
        visibleIds: [p1Hand[0].id, p1Hand[0].id, p1Hand[1].id, p1Hand[2].id],
      }).ok
    ).toBe(false);
    expect(
      engine.handleCommand('p1', {
        type: 'CONFIRM_SETUP',
        visibleIds: [p2Hand[0].id, p1Hand[1].id, p1Hand[2].id, p1Hand[3].id],
      }).ok
    ).toBe(false);

    // Confirmación válida de p1, luego rechaza doble confirmación
    expect(
      engine.handleCommand('p1', {
        type: 'CONFIRM_SETUP',
        visibleIds: p1Hand.slice(0, 4).map((c) => c.id),
      }).ok
    ).toBe(true);
    expect(
      engine.handleCommand('p1', {
        type: 'CONFIRM_SETUP',
        visibleIds: p1Hand.slice(0, 4).map((c) => c.id),
      }).ok
    ).toBe(false);

    // Confirmación de p2 y p3 inicia PLAYING
    engine.handleCommand('p2', {
      type: 'CONFIRM_SETUP',
      visibleIds: p2Hand.slice(0, 4).map((c) => c.id),
    });
    const p3Hand = engine.getPrivateView('p3').myHand.manoPrivada;
    const finalRes = engine.handleCommand('p3', {
      type: 'CONFIRM_SETUP',
      visibleIds: p3Hand.slice(0, 4).map((c) => c.id),
    });

    expect(finalRes.ok).toBe(true);
    expect(finalRes.nextTimer).toEqual({ type: 'TURN', durationMs: 60_000 });
    expect(finalRes.events.some((e) => e.type === 'FIRST_PLAYER')).toBe(true);
    expect(engine.getPublicView().status).toBe('PLAYING');
  });

  it('RF-11: aplica Fog of War estricto en vistas pública y privada (nunca expone cartas ocultas ni manos rivales)', () => {
    const players = makePlayers(3);
    const engine = new IdiotaEngine({ rng: () => 0 });
    startAndConfirmAll(engine, players);

    const pub = engine.getPublicView();
    const pubJson = JSON.stringify(pub);
    expect(pub.players[0]).not.toHaveProperty('manoPrivada');
    expect(pub.players[0]).not.toHaveProperty('cartasOcultas');
    expect(pub).not.toHaveProperty('deck');

    // Inspeccionar la vista privada de p1
    const privP1 = engine.getPrivateView('p1');
    expect(privP1.myHand).not.toHaveProperty('cartasOcultas');
    expect(privP1.myHand.hiddenSlotsCount).toBe(4);

    // Verificar que ningún ID o dato de cartas ocultas reales de p1 ni mano de p2 aparezca en privP1
    const internalP1 = engine.players.find((p) => p.id === 'p1');
    const internalP2 = engine.players.find((p) => p.id === 'p2');
    const privJson = JSON.stringify(privP1);

    for (const hiddenCard of internalP1.cartasOcultas) {
      expect(privJson).not.toContain(hiddenCard.id);
    }
    for (const rivalCard of internalP2.manoPrivada) {
      expect(privJson).not.toContain(rivalCard.id);
    }
    expect(pubJson).not.toContain(internalP1.manoPrivada[0].id);
  });

  it('RF-16: aplica 2 como reset, 8/JOKER como burn + turno extra, roba hasta 4 y NO quema con 4 iguales', () => {
    const engine = new IdiotaEngine({ rng: () => 0 });
    startAndConfirmAll(engine, makePlayers(3));

    // Configurar manos deterministas para probar exactamente cada regla
    const [p1, p2, p3] = engine.players;
    engine.currentTurnIndex = 0; // p1
    engine.pile = [];
    p1.manoPrivada = [
      { id: 'p1-7a', value: '7', suit: '♠' },
      { id: 'p1-7b', value: '7', suit: '♥' },
      { id: 'p1-8', value: '8', suit: '♦' },
      { id: 'p1-2', value: '2', suit: '♣' },
    ];
    p2.manoPrivada = [
      { id: 'p2-7c', value: '7', suit: '♦' },
      { id: 'p2-7d', value: '7', suit: '♣' },
      { id: 'p2-k', value: 'K', suit: '♠' },
      { id: 'p2-a', value: 'A', suit: '♥' },
    ];
    p3.manoPrivada = [
      { id: 'p3-3', value: '3', suit: '♠' },
      { id: 'p3-joker', value: 'JOKER', suit: '🃏' },
      { id: 'p3-9', value: '9', suit: '♦' },
      { id: 'p3-q', value: 'Q', suit: '♣' },
    ];

    // 1. p1 juega dos 7s → roba 2 cartas del mazo hasta tener 4, turno pasa a p2
    const deckBefore = engine.deck.remaining;
    const r1 = engine.handleCommand('p1', { type: 'PLAY_CARDS', cardIds: ['p1-7a', 'p1-7b'] });
    expect(r1.ok).toBe(true);
    expect(engine.pile).toHaveLength(2);
    expect(p1.manoPrivada).toHaveLength(4);
    expect(engine.deck.remaining).toBe(deckBefore - 2);
    expect(engine.currentPlayer.id).toBe('p2');

    // 2. p2 juega los otros dos 7s (4 iguales consecutivos en la pila) → NO debe quemar ni dar turno extra
    const r2 = engine.handleCommand('p2', { type: 'PLAY_CARDS', cardIds: ['p2-7c', 'p2-7d'] });
    expect(r2.ok).toBe(true);
    expect(engine.pile).toHaveLength(4);
    expect(engine.currentPlayer.id).toBe('p3');

    // 3. p3 no puede jugar un 3 sobre 7
    const bad3 = engine.handleCommand('p3', { type: 'PLAY_CARDS', cardIds: ['p3-3'] });
    expect(bad3.ok).toBe(false);

    // 4. p3 juega JOKER → quema la pila y mantiene turno
    const r3 = engine.handleCommand('p3', { type: 'PLAY_CARDS', cardIds: ['p3-joker'] });
    expect(r3.ok).toBe(true);
    expect(engine.pile).toHaveLength(0);
    expect(r3.events.some((e) => e.type === 'SPECIAL_PLAY')).toBe(true);
    expect(engine.currentPlayer.id).toBe('p3');

    // 5. p3 juega Q → pasa turno a p1
    expect(engine.handleCommand('p3', { type: 'PLAY_CARDS', cardIds: ['p3-q'] }).ok).toBe(true);
    expect(engine.currentPlayer.id).toBe('p1');
    expect(engine.getPublicView().pileTopPower).toBe(12);

    // 6. p1 juega 2 sobre Q → resetea pileTopPower a 0 sin quemar pila, pasa turno a p2
    expect(engine.handleCommand('p1', { type: 'PLAY_CARDS', cardIds: ['p1-2'] }).ok).toBe(true);
    expect(engine.pile.length).toBe(2);
    expect(engine.getPublicView().pileTopPower).toBe(0);
    expect(engine.currentPlayer.id).toBe('p2');

    // 7. p2 juega K y pasa a p3, luego p3 juega 9? No, 9 < K; p1 juega 8 en su turno → quema y repite
    expect(engine.handleCommand('p2', { type: 'PLAY_CARDS', cardIds: ['p2-k'] }).ok).toBe(true);
    expect(engine.handleCommand('p3', { type: 'PICK_UP_PILE', voluntary: true }).ok).toBe(true);
    expect(engine.handleCommand('p3', { type: 'PLAY_CARDS', cardIds: ['p3-3'] }).ok).toBe(true);
    const rBurn8 = engine.handleCommand('p1', { type: 'PLAY_CARDS', cardIds: ['p1-8'] });
    expect(rBurn8.ok).toBe(true);
    expect(engine.pile).toHaveLength(0);
    expect(engine.currentPlayer.id).toBe('p1');
  });

  it('RF-18, RF-19, RF-20: cartas ocultas solo 1 slot, bloquea comandos en RESOLVING_REVEAL y resuelve recogida forzada', () => {
    const engine = new IdiotaEngine({ rng: () => 0 });
    startAndConfirmAll(engine, makePlayers(3));

    const [p1, p2] = engine.players;
    engine.currentTurnIndex = 0;
    engine.deck.cards = [];
    p1.manoPrivada = [];
    p1.cartasVisibles = [];
    p1.cartasVisiblesPublicas = [];
    p1.cartasOcultas = [
      { id: 'hid-0', value: '4', suit: '♠' },
      { id: 'hid-1', value: 'K', suit: '♥' },
    ];
    engine.pile = [{ id: 'top-a', value: 'A', suit: '♣' }];

    // Rechaza PLAY_CARDS cuando la zona activa es cartasOcultas
    expect(
      engine.handleCommand('p1', { type: 'PLAY_CARDS', cardIds: ['hid-0'] }).ok
    ).toBe(false);

    // Rechaza slotIndex fuera de rango
    expect(
      engine.handleCommand('p1', { type: 'PLAY_HIDDEN', slotIndex: 5 }).ok
    ).toBe(false);

    // Juega slot 0 (valor 4 < A) → entra en RESOLVING_REVEAL
    const res = engine.handleCommand('p1', { type: 'PLAY_HIDDEN', slotIndex: 0 });
    expect(res.ok).toBe(true);
    expect(engine.status).toBe('RESOLVING_REVEAL');
    expect(res.nextTimer).toEqual({ type: 'REVEAL_RESOLVE', durationMs: 3000 });
    expect(res.events).toContainEqual(
      expect.objectContaining({
        type: 'CARD_REVEALED',
        payload: expect.objectContaining({
          playerId: 'p1',
          mustPickUp: true,
          isLastHiddenCard: false,
          card: expect.objectContaining({ value: '4', suit: '♠' }),
        }),
      })
    );

    // RF-19: Cualquier comando durante RESOLVING_REVEAL debe ser rechazado
    expect(engine.handleCommand('p1', { type: 'PLAY_HIDDEN', slotIndex: 0 }).ok).toBe(false);
    expect(engine.handleCommand('p1', { type: 'PICK_UP_PILE' }).ok).toBe(false);
    expect(engine.handleCommand('p2', { type: 'PICK_UP_PILE' }).ok).toBe(false);

    // Al vencer REVEAL_RESOLVE: p1 recoge toda la pila (A + 4), mesa vacía, sigue turno de p1
    const resolved = engine.onTimerExpired('REVEAL_RESOLVE');
    expect(resolved.ok).toBe(true);
    expect(engine.status).toBe('PLAYING');
    expect(engine.pile).toHaveLength(0);
    expect(p1.manoPrivada.map((c) => c.value).sort()).toEqual(['4', 'A']);
    expect(p1.cartasOcultas).toHaveLength(1);
    expect(engine.currentPlayer.id).toBe('p1');
    expect(resolved.nextTimer).toEqual({ type: 'TURN', durationMs: 60_000 });
  });

  it('RF-19 & RF-21: última carta oculta buena entra en RESOLVING_REVEAL (5s), salva al jugador y finaliza si queda 1', () => {
    const engine = new IdiotaEngine({ rng: () => 0 });
    startAndConfirmAll(engine, makePlayers(3));

    const [p1, p2, p3] = engine.players;
    engine.deck.cards = [];
    engine.pile = [{ id: 'top-3', value: '3', suit: '♠' }];

    // p2 ya estaba salvado; p1 tiene 1 sola carta oculta (K); p3 tiene cartas
    p2.manoPrivada = [];
    p2.cartasVisibles = [];
    p2.cartasVisiblesPublicas = [];
    p2.cartasOcultas = [];
    p2.isSaved = true;
    engine.savedPlayers = [{ id: 'p2', username: p2.username, savedAt: 1 }];

    p1.manoPrivada = [];
    p1.cartasVisibles = [];
    p1.cartasVisiblesPublicas = [];
    p1.cartasOcultas = [{ id: 'last-k', value: 'K', suit: '♦' }];

    p3.manoPrivada = [{ id: 'p3-card', value: '9', suit: '♣' }];
    engine.currentTurnIndex = 0; // p1

    const res = engine.handleCommand('p1', { type: 'PLAY_HIDDEN', slotIndex: 0 });
    expect(res.ok).toBe(true);
    expect(engine.status).toBe('RESOLVING_REVEAL');
    expect(res.nextTimer).toEqual({ type: 'REVEAL_RESOLVE', durationMs: 5000 });
    expect(res.events).toContainEqual(
      expect.objectContaining({
        type: 'CARD_REVEALED',
        payload: expect.objectContaining({
          playerId: 'p1',
          mustPickUp: false,
          isLastHiddenCard: true,
        }),
      })
    );

    // Mientras resuelve, sigue bloqueado
    expect(engine.handleCommand('p3', { type: 'PICK_UP_PILE' }).ok).toBe(false);

    // Al expirar el timer de revelación, p1 se salva y p3 queda como el idiota (FINISHED)
    const fin = engine.onTimerExpired('REVEAL_RESOLVE');
    expect(fin.ok).toBe(true);
    expect(engine.status).toBe('FINISHED');
    expect(engine.loserId).toBe('p3');
    expect(fin.nextTimer).toBeNull();
    expect(fin.events.some((e) => e.type === 'PLAYER_SAVED')).toBe(true);
    expect(fin.events.some((e) => e.type === 'GAME_OVER' && e.payload.loserId === 'p3')).toBe(true);
  });

  it('RF-20: recogida en fase visibles mantiene ocultas para rivales las cartas recogidas del pozo', () => {
    const engine = new IdiotaEngine({ rng: () => 0 });
    startAndConfirmAll(engine, makePlayers(3));

    const [p1] = engine.players;
    engine.deck.cards = [];
    engine.currentTurnIndex = 0;
    p1.manoPrivada = [];
    const visA = { id: 'v1', value: '5', suit: '♠' };
    const visB = { id: 'v2', value: '6', suit: '♥' };
    p1.cartasVisibles = [visA, visB];
    p1.cartasVisiblesPublicas = [visA, visB];
    engine.pile = [
      { id: 'pile-q', value: 'Q', suit: '♦' },
      { id: 'pile-a', value: 'A', suit: '♣' },
    ];

    const res = engine.handleCommand('p1', { type: 'PICK_UP_PILE', voluntary: true });
    expect(res.ok).toBe(true);
    expect(engine.currentPlayer.id).toBe('p1');
    expect(engine.pile).toHaveLength(0);

    const priv = engine.getPrivateView('p1');
    expect(priv.myHand.cartasVisibles).toHaveLength(4);

    const pub = engine.getPublicView();
    const pubP1 = pub.players.find((p) => p.id === 'p1');
    // Rivales siguen viendo solo las 2 visibles originales, mientras el contador privado refleja las 2 recogidas
    expect(pubP1.cartasVisibles).toHaveLength(2);
    expect(pubP1.manoPrivadaCount).toBe(2);
  });

  it('desbloquea partidas AFK en SETUP y PLAYING mediante onTimerExpired sin bucles infinitos', () => {
    const engine = new IdiotaEngine({ rng: () => 0 });
    const players = makePlayers(3);
    engine.start(players);

    // Timeout en SETUP auto-confirma a todos y arranca PLAYING
    const setupExpired = engine.onTimerExpired('SETUP');
    expect(setupExpired.ok).toBe(true);
    expect(engine.status).toBe('PLAYING');
    expect(setupExpired.nextTimer).toEqual({ type: 'TURN', durationMs: 60_000 });

    // Timeout en PLAYING cuando no hay carta válida y hay pila: recoge la pila y mantiene turno para abrir
    const active = engine.currentPlayer;
    engine.pile = [{ id: 'top-a', value: 'A', suit: '♠' }];
    active.manoPrivada = [{ id: 'low-3', value: '3', suit: '♦' }];

    const turnExpiredPick = engine.onTimerExpired('TURN');
    expect(turnExpiredPick.ok).toBe(true);
    expect(engine.pile).toHaveLength(0);
    expect(engine.currentPlayer.id).toBe(active.id);
    expect(turnExpiredPick.nextTimer).toEqual({ type: 'TURN', durationMs: 60_000 });

    // Segundo timeout con mesa vacía juega automáticamente la menor carta válida y avanza turno
    const turnExpiredPlay = engine.onTimerExpired('TURN');
    expect(turnExpiredPlay.ok).toBe(true);
    expect(engine.pile.length).toBeGreaterThanOrEqual(1);
    expect(engine.currentPlayer.id).not.toBe(active.id);
  });

  it('maneja desconexión temporal y eliminación de jugadores sin romper el turno', () => {
    const engine = new IdiotaEngine({ rng: () => 0 });
    startAndConfirmAll(engine, makePlayers(3));

    const firstId = engine.currentPlayer.id;
    const connRes = engine.onPlayerConnectivityChanged(firstId, false);
    expect(connRes.advanceTurn).toBe(true);
    expect(engine.currentPlayer.id).not.toBe(firstId);

    // Reconexión restaura estado de conexión
    const reconnRes = engine.onPlayerConnectivityChanged(firstId, true);
    expect(reconnRes.advanceTurn).toBe(false);

    // Eliminar dos jugadores deja < 2 activos → FINISHED
    engine.onPlayerRemoved('p1');
    expect(engine.status).toBe('PLAYING');
    engine.onPlayerRemoved('p2');
    expect(engine.status).toBe('FINISHED');
    expect(engine.loserId).toBe('p3');
  });

  it('serializa y rehidrata con toSnapshot / IdiotaEngine.fromSnapshot preservando estado completo', () => {
    const engine = new IdiotaEngine({ rng: () => 0.1 });
    startAndConfirmAll(engine, makePlayers(3));

    const activeId = engine.currentPlayer.id;
    const card = engine.getPrivateView(activeId).myHand.manoPrivada[0];
    engine.handleCommand(activeId, { type: 'PLAY_CARDS', cardIds: [card.id] });

    const snap = engine.toSnapshot();
    const restored = IdiotaEngine.fromSnapshot(snap);

    expect(restored.getPublicView()).toEqual(engine.getPublicView());
    expect(restored.getPrivateView('p1')).toEqual(engine.getPrivateView('p1'));
    expect(restored.getPrivateView('p2')).toEqual(engine.getPrivateView('p2'));

    // Seguir jugando sobre la instancia rehidratada funciona igual
    const nextId = restored.currentPlayer.id;
    const nextCard = restored.getPrivateView(nextId).myHand.manoPrivada.find(
      (c) => c.value === '2' || c.value === '8' || c.value === 'JOKER'
    );
    if (nextCard) {
      expect(
        restored.handleCommand(nextId, { type: 'PLAY_CARDS', cardIds: [nextCard.id] }).ok
      ).toBe(true);
    } else {
      expect(restored.handleCommand(nextId, { type: 'PICK_UP_PILE' }).ok).toBe(true);
    }
  });
});
