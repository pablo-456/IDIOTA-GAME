/**
 * IdiotaEngine.js — Motor determinista del juego de cartas IDIOTA.
 *
 * Implementa el contrato polimórfico GameEngine sin depender de Socket.IO,
 * Express ni temporizadores propios en la capa de transporte.
 *
 * Flujo de estados internos:
 *   SETUP → PLAYING ↔ RESOLVING_REVEAL → FINISHED
 */

const { StandardDeck } = require('../../shared/StandardDeck');
const {
  getPileTopPower,
  canPlayCards,
  pickLowestValidCard,
} = require('./idiotaRules');

const MIN_PLAYERS = 3;
const MAX_PLAYERS = 7;
const HAND_TARGET_SIZE = 4;
const HIDDEN_CARDS_COUNT = 4;
const SETUP_POOL_SIZE = 8;

class IdiotaEngine {
  /**
   * @param {object} [options]
   * @param {number} [options.turnTimeoutMs=60000]
   * @param {number} [options.setupTimeoutMs=60000]
   * @param {number} [options.revealDelayMs=3000]
   * @param {number} [options.lastHiddenDelayMs=5000]
   * @param {() => number} [options.rng=Math.random]
   */
  constructor({
    turnTimeoutMs = 60_000,
    setupTimeoutMs = 60_000,
    revealDelayMs = 3_000,
    lastHiddenDelayMs = 5_000,
    rng = Math.random,
  } = {}) {
    this.turnTimeoutMs = turnTimeoutMs;
    this.setupTimeoutMs = setupTimeoutMs;
    this.revealDelayMs = revealDelayMs;
    this.lastHiddenDelayMs = lastHiddenDelayMs;
    this._rng = rng;

    this.status = 'IDLE';
    this.players = [];
    this.deck = new StandardDeck({ deckCount: 2, jokersPerDeck: 2, rng });
    this.pile = [];
    this.currentTurnIndex = -1;
    this.loserId = null;
    this.savedPlayers = [];
    this.pendingResolution = null;
  }

  get currentPlayer() {
    if (this.currentTurnIndex < 0 || this.currentTurnIndex >= this.players.length) {
      return null;
    }
    return this.players[this.currentTurnIndex] ?? null;
  }

  get pileTopPower() {
    return getPileTopPower(this.pile);
  }

  /**
   * Inicia la partida en fase SETUP con 3..7 jugadores.
   * @param {Array<{ playerId: string, username: string }>} players
   */
  start(players) {
    if (!Array.isArray(players) || players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) {
      return {
        ok: false,
        error: `Idiota requiere entre ${MIN_PLAYERS} y ${MAX_PLAYERS} jugadores.`,
      };
    }

    this.deck = new StandardDeck({ deckCount: 2, jokersPerDeck: 2, rng: this._rng });
    this.pile = [];
    this.currentTurnIndex = -1;
    this.loserId = null;
    this.savedPlayers = [];
    this.pendingResolution = null;

    this.players = players.map((p) => ({
      id: p.playerId,
      username: p.username,
      isConnected: true,
      isReady: false,
      isSaved: false,
      cartasOcultas: this.deck.draw(HIDDEN_CARDS_COUNT),
      manoPrivada: this.deck.draw(SETUP_POOL_SIZE),
      cartasVisibles: [],
      cartasVisiblesPublicas: [],
    }));

    this.status = 'SETUP';
    return {
      ok: true,
      events: [],
      nextTimer: { type: 'SETUP', durationMs: this.setupTimeoutMs },
    };
  }

  /**
   * Punto único de entrada para comandos del juego.
   * @param {string} playerId
   * @param {object} command
   */
  handleCommand(playerId, command) {
    if (this.status === 'RESOLVING_REVEAL') {
      return { ok: false, error: 'Esperando resolución de carta revelada.' };
    }
    if (this.status === 'FINISHED') {
      return { ok: false, error: 'La partida ya ha finalizado.' };
    }
    if (!command || typeof command.type !== 'string') {
      return { ok: false, error: 'Comando inválido.' };
    }

    switch (command.type) {
      case 'CONFIRM_SETUP':
        return this._handleConfirmSetup(playerId, command);
      case 'PLAY_CARDS':
        return this._handlePlayCards(playerId, command);
      case 'PLAY_HIDDEN':
        return this._handlePlayHidden(playerId, command);
      case 'PICK_UP_PILE':
        return this._handlePickUpPile(playerId, command);
      default:
        return { ok: false, error: `Comando no soportado: ${command.type}` };
    }
  }

  /**
   * Ejecuta la resolución determinista cuando expira un temporizador.
   * @param {'SETUP' | 'TURN' | 'REVEAL_RESOLVE'} timerType
   */
  onTimerExpired(timerType) {
    if (timerType === 'REVEAL_RESOLVE') {
      return this._resolvePendingReveal();
    }

    if (timerType === 'SETUP' && this.status === 'SETUP') {
      for (const player of this.players) {
        if (!player.isReady) {
          const autoVisibles = player.manoPrivada.slice(0, HAND_TARGET_SIZE).map((c) => c.id);
          this._applySetupSelection(player, autoVisibles);
        }
      }
      const events = this._beginPlayingPhase();
      return {
        ok: true,
        events,
        nextTimer: { type: 'TURN', durationMs: this.turnTimeoutMs },
      };
    }

    if (timerType === 'TURN' && this.status === 'PLAYING') {
      const player = this.currentPlayer;
      if (!player) return { ok: false, error: 'No hay jugador activo.' };

      const zone = this._getActiveZone(player);
      if (!zone) return { ok: false, error: 'El jugador no tiene cartas.' };

      if (zone === 'cartasOcultas') {
        return this._handlePlayHidden(player.id, { slotIndex: 0 });
      }

      const candidate = pickLowestValidCard(player[zone], this.pileTopPower);
      if (candidate) {
        return this._handlePlayCards(player.id, { cardIds: [candidate.id] });
      }

      if (this.pile.length > 0) {
        return this._handlePickUpPile(player.id, { voluntary: false });
      }

      this._nextTurn();
      return {
        ok: true,
        events: [],
        nextTimer: { type: 'TURN', durationMs: this.turnTimeoutMs },
      };
    }

    return { ok: false, error: 'Temporizador no aplicable al estado actual.' };
  }

  onPlayerConnectivityChanged(playerId, isConnected) {
    const player = this.players.find((p) => p.id === playerId);
    if (!player) return { advanceTurn: false, nextTimer: null };

    player.isConnected = Boolean(isConnected);

    if (!player.isConnected && this.status === 'PLAYING' && this.currentPlayer?.id === playerId) {
      this._nextTurn();
      return {
        advanceTurn: true,
        nextTimer: { type: 'TURN', durationMs: this.turnTimeoutMs },
      };
    }

    return { advanceTurn: false, nextTimer: null };
  }

  onPlayerRemoved(playerId) {
    const idx = this.players.findIndex((p) => p.id === playerId);
    if (idx === -1) return { advanceTurn: false, events: [], nextTimer: null };

    const wasCurrentTurn = this.currentTurnIndex === idx;
    this.players.splice(idx, 1);

    if (this.pendingResolution?.playerId === playerId) {
      this.pendingResolution = null;
      if (this.status === 'RESOLVING_REVEAL') {
        this.status = 'PLAYING';
      }
    }

    const events = [];

    if (this.status === 'SETUP') {
      if (this.players.length < 2) {
        this.status = 'FINISHED';
        this.loserId = this.players[0]?.id ?? null;
        events.push(this._buildGameOverEvent('Jugadores insuficientes para continuar.'));
        return { advanceTurn: false, events, nextTimer: null };
      }
      if (this.players.every((p) => p.isReady)) {
        events.push(...this._beginPlayingPhase());
        return {
          advanceTurn: true,
          events,
          nextTimer: { type: 'TURN', durationMs: this.turnTimeoutMs },
        };
      }
      return { advanceTurn: false, events, nextTimer: null };
    }

    if (this.status === 'PLAYING' || this.status === 'RESOLVING_REVEAL') {
      let advanceTurn = false;
      if (wasCurrentTurn) {
        if (this.currentTurnIndex >= this.players.length) {
          this.currentTurnIndex = 0;
        }
        if (this.currentPlayer && (this.currentPlayer.isSaved || !this.currentPlayer.isConnected)) {
          this._nextTurn();
        }
        advanceTurn = true;
      } else if (idx < this.currentTurnIndex) {
        this.currentTurnIndex = Math.max(0, this.currentTurnIndex - 1);
      }

      const activePlayers = this.players.filter((p) => !p.isSaved);
      if (activePlayers.length <= 1) {
        this.status = 'FINISHED';
        this.loserId = activePlayers[0]?.id ?? null;
        events.push(this._buildGameOverEvent('Jugadores insuficientes para continuar.'));
        return { advanceTurn, events, nextTimer: null };
      }

      return {
        advanceTurn,
        events,
        nextTimer: advanceTurn ? { type: 'TURN', durationMs: this.turnTimeoutMs } : null,
      };
    }

    return { advanceTurn: false, events, nextTimer: null };
  }

  /**
   * Estado público seguro para toda la sala (Fog of War estricto).
   */
  getPublicView() {
    return {
      status: this.status,
      currentPlayerId: this.currentPlayer?.id ?? null,
      pile: this.pile.map((c) => ({ ...c })),
      pileTopPower: this.pileTopPower,
      deckRemaining: this.deck.remaining,
      loserId: this.loserId,
      savedPlayers: this.savedPlayers.map((sp) => ({ ...sp })),
      pendingReveal: Boolean(this.pendingResolution),
      players: this.players.map((p) => ({
        id: p.id,
        username: p.username,
        isReady: p.isReady,
        isSaved: p.isSaved,
        isConnected: p.isConnected !== false,
        cartasVisibles: p.cartasVisiblesPublicas.map((c) => ({ ...c })),
        manoPrivadaCount:
          p.manoPrivada.length +
          Math.max(0, p.cartasVisibles.length - p.cartasVisiblesPublicas.length),
        cartasOcultasCount: p.cartasOcultas.length,
      })),
    };
  }

  /**
   * Estado privado del jugador: jamás incluye cartas ocultas reales ni manos ajenas.
   * @param {string} playerId
   */
  getPrivateView(playerId) {
    const pub = this.getPublicView();
    const player = this.players.find((p) => p.id === playerId);
    if (!player) return pub;

    return {
      ...pub,
      myHand: {
        manoPrivada: player.manoPrivada.map((c) => ({ ...c })),
        cartasVisibles: player.cartasVisibles.map((c) => ({ ...c })),
        hiddenSlotsCount: player.cartasOcultas.length,
      },
    };
  }

  /**
   * Serializa todo el estado del motor para guardarlo como snapshot en MongoDB.
   */
  toSnapshot() {
    return {
      status: this.status,
      turnTimeoutMs: this.turnTimeoutMs,
      setupTimeoutMs: this.setupTimeoutMs,
      revealDelayMs: this.revealDelayMs,
      lastHiddenDelayMs: this.lastHiddenDelayMs,
      deck: this.deck.toSnapshot(),
      pile: this.pile.map((c) => ({ ...c })),
      currentTurnIndex: this.currentTurnIndex,
      loserId: this.loserId,
      savedPlayers: this.savedPlayers.map((sp) => ({ ...sp })),
      pendingResolution: this.pendingResolution
        ? {
            ...this.pendingResolution,
            card: { ...this.pendingResolution.card },
          }
        : null,
      players: this.players.map((p) => ({
        id: p.id,
        username: p.username,
        isConnected: p.isConnected,
        isReady: p.isReady,
        isSaved: p.isSaved,
        cartasOcultas: p.cartasOcultas.map((c) => ({ ...c })),
        manoPrivada: p.manoPrivada.map((c) => ({ ...c })),
        cartasVisibles: p.cartasVisibles.map((c) => ({ ...c })),
        cartasVisiblesPublicas: p.cartasVisiblesPublicas.map((c) => ({ ...c })),
      })),
    };
  }

  /**
   * Rehidrata un motor IdiotaEngine desde un snapshot persistido.
   * @param {object} snapshot
   * @param {object} [options]
   */
  static fromSnapshot(snapshot, options = {}) {
    if (!snapshot || !Array.isArray(snapshot.players)) {
      throw new TypeError('Snapshot inválido para IdiotaEngine.');
    }

    const engine = new IdiotaEngine({
      turnTimeoutMs: snapshot.turnTimeoutMs,
      setupTimeoutMs: snapshot.setupTimeoutMs,
      revealDelayMs: snapshot.revealDelayMs,
      lastHiddenDelayMs: snapshot.lastHiddenDelayMs,
      ...options,
    });

    engine.status = snapshot.status;
    engine.deck = StandardDeck.fromSnapshot(snapshot.deck);
    engine.pile = (snapshot.pile ?? []).map((c) => ({ ...c }));
    engine.currentTurnIndex = snapshot.currentTurnIndex ?? -1;
    engine.loserId = snapshot.loserId ?? null;
    engine.savedPlayers = (snapshot.savedPlayers ?? []).map((sp) => ({ ...sp }));
    engine.pendingResolution = snapshot.pendingResolution
      ? {
          ...snapshot.pendingResolution,
          card: { ...snapshot.pendingResolution.card },
        }
      : null;
    engine.players = snapshot.players.map((p) => ({
      id: p.id,
      username: p.username,
      isConnected: p.isConnected !== false,
      isReady: Boolean(p.isReady),
      isSaved: Boolean(p.isSaved),
      cartasOcultas: (p.cartasOcultas ?? []).map((c) => ({ ...c })),
      manoPrivada: (p.manoPrivada ?? []).map((c) => ({ ...c })),
      cartasVisibles: (p.cartasVisibles ?? []).map((c) => ({ ...c })),
      cartasVisiblesPublicas: (p.cartasVisiblesPublicas ?? []).map((c) => ({ ...c })),
    }));

    return engine;
  }

  // ─── Handlers privados por comando ────────────────────────────────────────

  _handleConfirmSetup(playerId, { visibleIds } = {}) {
    if (this.status !== 'SETUP') {
      return { ok: false, error: 'El juego no está en fase de configuración.' };
    }

    const player = this.players.find((p) => p.id === playerId);
    if (!player) return { ok: false, error: 'Jugador no encontrado.' };
    if (player.isReady) return { ok: false, error: 'Ya confirmaste tu elección.' };

    if (!Array.isArray(visibleIds) || visibleIds.length !== HAND_TARGET_SIZE) {
      return { ok: false, error: 'Debes elegir exactamente 4 cartas visibles.' };
    }

    const uniqueIds = new Set(visibleIds);
    if (uniqueIds.size !== HAND_TARGET_SIZE) {
      return { ok: false, error: 'Los IDs de cartas visibles no son únicos.' };
    }

    const pool = player.manoPrivada;
    for (const id of uniqueIds) {
      if (!pool.some((c) => c.id === id)) {
        return { ok: false, error: 'Una de las cartas seleccionadas no pertenece a tu pool.' };
      }
    }

    this._applySetupSelection(player, visibleIds);

    if (this.players.every((p) => p.isReady)) {
      const events = this._beginPlayingPhase();
      return {
        ok: true,
        events,
        nextTimer: { type: 'TURN', durationMs: this.turnTimeoutMs },
      };
    }

    return { ok: true, events: [], nextTimer: null };
  }

  _applySetupSelection(player, visibleIds) {
    const idSet = new Set(visibleIds);
    const pool = player.manoPrivada;
    player.cartasVisibles = pool.filter((c) => idSet.has(c.id));
    player.cartasVisiblesPublicas = [...player.cartasVisibles];
    player.manoPrivada = pool.filter((c) => !idSet.has(c.id));
    player.isReady = true;
  }

  _beginPlayingPhase() {
    this.status = 'PLAYING';
    this.currentTurnIndex = Math.floor(this._rng() * this.players.length);
    const starter = this.currentPlayer;
    return [
      {
        type: 'FIRST_PLAYER',
        payload: {
          playerId: starter?.id ?? null,
          username: starter?.username ?? null,
        },
      },
    ];
  }

  _handlePlayCards(playerId, { cardIds } = {}) {
    const turnError = this._validateActivePlayerTurn(playerId);
    if (turnError) return { ok: false, error: turnError };

    const player = this.currentPlayer;
    const zone = this._getActiveZone(player);
    if (!zone) return { ok: false, error: 'No tienes cartas para jugar.' };

    if (zone === 'cartasOcultas') {
      return { ok: false, error: 'En cartas ocultas debes jugar exactamente una posición.' };
    }

    if (!Array.isArray(cardIds) || cardIds.length === 0) {
      return { ok: false, error: 'Debes jugar al menos una carta.' };
    }

    const uniqueIds = [...new Set(cardIds)];
    const sourceCards = player[zone];
    const cardsToPlay = uniqueIds.map((id) => sourceCards.find((c) => c.id === id));
    if (cardsToPlay.some((c) => !c)) {
      return { ok: false, error: 'Una o más cartas no están disponibles en tu zona activa.' };
    }

    const validation = canPlayCards(cardsToPlay, this.pileTopPower);
    if (!validation.valid) {
      return { ok: false, error: validation.error };
    }

    player[zone] = sourceCards.filter((c) => !uniqueIds.includes(c.id));
    if (zone === 'cartasVisibles') {
      const remainingIds = new Set(player.cartasVisibles.map((c) => c.id));
      player.cartasVisiblesPublicas = player.cartasVisiblesPublicas.filter((c) =>
        remainingIds.has(c.id)
      );
    }

    this.pile.push(...cardsToPlay);
    const events = [];

    if (validation.isBurn) {
      this.pile = [];
      events.push(this._buildSpecialPlayEvent(player, cardsToPlay[0]));
    }

    this._refillHand(player);

    const savedOutcome = this._checkAndHandleSaved(player);
    events.push(...savedOutcome.events);

    if (savedOutcome.gameOver) {
      return { ok: true, events, nextTimer: null };
    }

    if (!savedOutcome.saved && !validation.isBurn) {
      this._nextTurn();
    }

    return {
      ok: true,
      events,
      nextTimer: { type: 'TURN', durationMs: this.turnTimeoutMs },
    };
  }

  _handlePlayHidden(playerId, { slotIndex } = {}) {
    const turnError = this._validateActivePlayerTurn(playerId);
    if (turnError) return { ok: false, error: turnError };

    const player = this.currentPlayer;
    const zone = this._getActiveZone(player);
    if (zone !== 'cartasOcultas') {
      return { ok: false, error: 'Solo puedes revelar cartas ocultas cuando no quedan en mano ni visibles.' };
    }

    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= player.cartasOcultas.length) {
      return { ok: false, error: 'Posición de carta oculta inválida.' };
    }

    const pileTopBefore = this.pileTopPower;
    const [card] = player.cartasOcultas.splice(slotIndex, 1);
    const isLastHiddenCard = player.cartasOcultas.length === 0;
    const validation = canPlayCards([card], pileTopBefore);

    this.pile.push(card);

    if (!validation.valid) {
      this.status = 'RESOLVING_REVEAL';
      this.pendingResolution = {
        type: 'FORCED_PICKUP',
        playerId: player.id,
        card: { ...card },
        isLastHiddenCard,
        isBurn: false,
      };
      const delay = isLastHiddenCard ? this.lastHiddenDelayMs : this.revealDelayMs;
      return {
        ok: true,
        events: [
          this._buildCardRevealedEvent(player, card, pileTopBefore, true, isLastHiddenCard),
        ],
        nextTimer: { type: 'REVEAL_RESOLVE', durationMs: delay },
      };
    }

    if (isLastHiddenCard) {
      this.status = 'RESOLVING_REVEAL';
      this.pendingResolution = {
        type: 'VALID_LAST_HIDDEN',
        playerId: player.id,
        card: { ...card },
        isLastHiddenCard: true,
        isBurn: validation.isBurn,
      };
      return {
        ok: true,
        events: [
          this._buildCardRevealedEvent(player, card, pileTopBefore, false, true),
        ],
        nextTimer: { type: 'REVEAL_RESOLVE', durationMs: this.lastHiddenDelayMs },
      };
    }

    const events = [
      this._buildCardRevealedEvent(player, card, pileTopBefore, false, false),
    ];

    if (validation.isBurn) {
      this.pile = [];
      events.push(this._buildSpecialPlayEvent(player, card));
    } else {
      this._nextTurn();
    }

    return {
      ok: true,
      events,
      nextTimer: { type: 'TURN', durationMs: this.turnTimeoutMs },
    };
  }

  _handlePickUpPile(playerId, { voluntary = true } = {}) {
    const turnError = this._validateActivePlayerTurn(playerId);
    if (turnError) return { ok: false, error: turnError };

    if (this.pile.length === 0) {
      return { ok: false, error: 'La pila está vacía; no puedes recoger cartas.' };
    }

    const player = this.currentPlayer;
    this._movePileToPlayer(player);

    return {
      ok: true,
      events: [
        {
          type: 'PILE_PICKED_UP',
          payload: {
            playerId: player.id,
            playerName: player.username,
            voluntary: Boolean(voluntary),
          },
        },
      ],
      nextTimer: { type: 'TURN', durationMs: this.turnTimeoutMs },
    };
  }

  _resolvePendingReveal() {
    if (this.status !== 'RESOLVING_REVEAL' || !this.pendingResolution) {
      return { ok: false, error: 'No hay revelación pendiente por resolver.' };
    }

    const pending = this.pendingResolution;
    const player = this.players.find((p) => p.id === pending.playerId);
    this.pendingResolution = null;
    this.status = 'PLAYING';

    if (!player) {
      return {
        ok: true,
        events: [],
        nextTimer: { type: 'TURN', durationMs: this.turnTimeoutMs },
      };
    }

    if (pending.type === 'FORCED_PICKUP') {
      this._movePileToPlayer(player);
      const idx = this.players.findIndex((p) => p.id === player.id);
      if (idx !== -1) this.currentTurnIndex = idx;
      return {
        ok: true,
        events: [],
        nextTimer: { type: 'TURN', durationMs: this.turnTimeoutMs },
      };
    }

    const events = [];
    if (pending.isBurn) {
      this.pile = [];
      events.push(this._buildSpecialPlayEvent(player, pending.card));
    }

    const savedOutcome = this._checkAndHandleSaved(player);
    events.push(...savedOutcome.events);

    if (savedOutcome.gameOver) {
      return { ok: true, events, nextTimer: null };
    }

    if (!savedOutcome.saved && !pending.isBurn) {
      this._nextTurn();
    }

    return {
      ok: true,
      events,
      nextTimer: { type: 'TURN', durationMs: this.turnTimeoutMs },
    };
  }

  // ─── Utilidades internas ──────────────────────────────────────────────────

  _validateActivePlayerTurn(playerId) {
    if (this.status !== 'PLAYING') {
      return 'La partida no está en curso.';
    }
    const player = this.currentPlayer;
    if (!player || player.id !== playerId) {
      return 'No es tu turno.';
    }
    if (player.isConnected === false) {
      return 'Estás desconectado; espera a reconectar.';
    }
    return null;
  }

  _getActiveZone(player) {
    if (player.manoPrivada.length > 0) return 'manoPrivada';
    if (player.cartasVisibles.length > 0) return 'cartasVisibles';
    if (player.cartasOcultas.length > 0) return 'cartasOcultas';
    return null;
  }

  _movePileToPlayer(player) {
    const zone = this._getActiveZone(player);
    if (zone === 'cartasVisibles') {
      player.cartasVisibles.push(...this.pile);
    } else {
      player.manoPrivada.push(...this.pile);
    }
    this.pile = [];
  }

  _refillHand(player) {
    if (this.deck.remaining > 0 && player.manoPrivada.length < HAND_TARGET_SIZE) {
      const needed = HAND_TARGET_SIZE - player.manoPrivada.length;
      const drawn = this.deck.draw(Math.min(needed, this.deck.remaining));
      player.manoPrivada.push(...drawn);
    }
  }

  _checkAndHandleSaved(player) {
    const hasNoCards =
      player.manoPrivada.length === 0 &&
      player.cartasVisibles.length === 0 &&
      player.cartasOcultas.length === 0;

    if (!hasNoCards || player.isSaved) {
      return { saved: false, gameOver: false, events: [] };
    }

    player.isSaved = true;
    this.savedPlayers.push({
      id: player.id,
      username: player.username,
      savedAt: this.savedPlayers.length + 1,
    });

    const events = [
      {
        type: 'PLAYER_SAVED',
        payload: {
          playerId: player.id,
          username: player.username,
          savedPlayers: this.savedPlayers.map((sp) => ({ ...sp })),
        },
      },
    ];

    const activePlayers = this.players.filter((p) => !p.isSaved);
    if (activePlayers.length <= 1) {
      this.status = 'FINISHED';
      this.loserId = activePlayers[0]?.id ?? null;
      events.push(this._buildGameOverEvent('El último jugador con cartas es el idiota.'));
      return { saved: true, gameOver: true, events };
    }

    this._nextTurn();
    return { saved: true, gameOver: false, events };
  }

  _buildSpecialPlayEvent(player, card) {
    return {
      type: 'SPECIAL_PLAY',
      payload: {
        playerId: player.id,
        playerName: player.username,
        card: { ...card },
        burned: true,
      },
    };
  }

  _buildCardRevealedEvent(player, card, pileTopPower, mustPickUp, isLastHiddenCard) {
    return {
      type: 'CARD_REVEALED',
      payload: {
        playerId: player.id,
        playerName: player.username,
        card: { ...card },
        pileTopPower,
        mustPickUp,
        isLastHiddenCard,
      },
    };
  }

  _buildGameOverEvent(reason) {
    const loser = this.players.find((p) => p.id === this.loserId);
    return {
      type: 'GAME_OVER',
      payload: {
        loserId: this.loserId,
        loserName: loser?.username ?? 'Desconocido',
        savedPlayers: this.savedPlayers.map((sp) => ({ ...sp })),
        reason,
      },
    };
  }

  _nextTurn() {
    if (this.players.length === 0) return;
    const total = this.players.length;
    let attempts = 0;
    do {
      this.currentTurnIndex = (this.currentTurnIndex + 1) % total;
      attempts += 1;
    } while (
      attempts < total &&
      (this.players[this.currentTurnIndex]?.isSaved ||
        this.players[this.currentTurnIndex]?.isConnected === false)
    );
  }
}

module.exports = IdiotaEngine;
