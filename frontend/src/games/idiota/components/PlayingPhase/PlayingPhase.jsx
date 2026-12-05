import { useState, useEffect } from 'react';
import Card from '../../../../shared/components/Card/Card';
import OpponentsRow from '../OpponentsRow/OpponentsRow';
import BoardCenter from '../BoardCenter/BoardCenter';
import {
  getPileTopPower,
  canPlayAgainstPile,
  isIdiotaSpecial,
  sortIdiotaCards,
  orderOpponentsByTurn,
} from '../../idiotaRules';
import { useAudio } from '../../../../shared/audio/useAudio';
import './PlayingPhase.css';

/**
 * Fase PLAYING / RESOLVING_REVEAL de Idiota.
 * En cartas ocultas opera con `hiddenSlotsCount` y `slotIndex` opaco (máximo 1).
 */
export default function PlayingPhase({
  engineState,
  myId,
  isResolvingReveal = false,
  onPlayCards,
  onPlayHidden,
  onPickUp,
}) {
  const [selectedCards, setSelectedCards] = useState(new Set());
  const [selectedHiddenSlot, setSelectedHiddenSlot] = useState(null);
  const { setMusicMood } = useAudio();

  const myHand = engineState.myHand;
  const isMyTurn = engineState.currentPlayerId === myId && !isResolvingReveal;
  const pile = engineState.pile ?? [];
  const opponents = orderOpponentsByTurn(engineState.players, myId);

  const hiddenCount = myHand?.hiddenSlotsCount ?? 0;

  const activeZone = (() => {
    if (!myHand) return null;
    if (myHand.manoPrivada?.length > 0) return 'manoPrivada';
    if (myHand.cartasVisibles?.length > 0) return 'cartasVisibles';
    if (hiddenCount > 0) return 'cartasOcultas';
    return null;
  })();

  useEffect(() => {
    setMusicMood(activeZone === 'cartasOcultas' ? 'suspense' : 'ambient');
    return () => {
      setMusicMood('ambient');
    };
  }, [activeZone, setMusicMood]);

  // Limpiar selecciones al cambiar de zona o turno
  useEffect(() => {
    setSelectedCards(new Set());
    setSelectedHiddenSlot(null);
  }, [activeZone, engineState.currentPlayerId, isResolvingReveal]);

  const activeCards =
    activeZone && activeZone !== 'cartasOcultas' ? sortIdiotaCards(myHand?.[activeZone]) : [];
  const pileTopPower = getPileTopPower(pile);

  const toggleCard = (id, value) => {
    if (!isMyTurn) return;
    setSelectedCards((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        return next;
      }
      const currentValues = [...next].map(
        (sid) => activeCards.find((c) => c.id === sid)?.value
      );
      const allSameValue = currentValues.every((v) => v === value);
      if (next.size === 0 || allSameValue) {
        next.add(id);
      }
      return next;
    });
  };

  const toggleHiddenSlot = (slotIndex) => {
    if (!isMyTurn) return;
    setSelectedHiddenSlot((prev) => (prev === slotIndex ? null : slotIndex));
  };

  const handlePlay = () => {
    if (!isMyTurn) return;
    if (activeZone === 'cartasOcultas') {
      if (selectedHiddenSlot === null) return;
      onPlayHidden(selectedHiddenSlot);
      setSelectedHiddenSlot(null);
      return;
    }
    if (selectedCards.size === 0) return;
    onPlayCards([...selectedCards]);
    setSelectedCards(new Set());
  };

  const handlePickUp = () => {
    if (!isMyTurn) return;
    onPickUp();
    setSelectedCards(new Set());
    setSelectedHiddenSlot(null);
  };

  const selectionCount =
    activeZone === 'cartasOcultas'
      ? selectedHiddenSlot !== null
        ? 1
        : 0
      : selectedCards.size;
  const canPlay = selectionCount > 0 && isMyTurn;
  const myPublicVisibles = sortIdiotaCards(
    engineState.players?.find((p) => p.id === myId)?.cartasVisibles
  );

  return (
    <div className="playing">
      <OpponentsRow opponents={opponents} currentPlayerId={engineState.currentPlayerId} />

      <BoardCenter
        deckRemaining={engineState.deckRemaining}
        pile={pile}
        showPickUp={pile.length > 0 && (engineState.currentPlayerId === myId || isResolvingReveal)}
        pickUpDisabled={!isMyTurn}
        onPickUp={handlePickUp}
      />

      {isResolvingReveal && (
        <div className="playing__resolving-banner" role="status">
          ⏳ Resolviendo carta revelada…
        </div>
      )}

      <section className={`playing__hand${isMyTurn ? ' playing__hand--active' : ''}`}>
        <div className="playing__hand-header">
          <span className="playing__hand-zone-label">
            {activeZone === 'manoPrivada' && '🔒 Tu mano privada'}
            {activeZone === 'cartasVisibles' && `👁 Tus cartas visibles (${activeCards.length})`}
            {activeZone === 'cartasOcultas' && '❓ Cartas ocultas (azar)'}
            {!activeZone && '— Sin cartas —'}
          </span>
        </div>

        {myPublicVisibles.length > 0 && (
          <div className="playing__hand-mobile-visibles">
            <span className="playing__hand-mobile-visibles-label">👁 Visibles</span>
            <div className="playing__hand-mobile-visibles-cards">
              {myPublicVisibles.map((card) => (
                <Card
                  key={card.id}
                  card={card}
                  isSpecial={isIdiotaSpecial(card.value)}
                  small
                  disabled
                />
              ))}
            </div>
          </div>
        )}

        <div className="playing__hand-cards">
          {activeZone === 'cartasOcultas'
            ? Array.from({ length: hiddenCount }).map((_, slotIdx) => (
                <Card
                  key={`hidden-slot-${slotIdx}`}
                  card={null}
                  faceDown
                  selected={selectedHiddenSlot === slotIdx}
                  onClick={() => toggleHiddenSlot(slotIdx)}
                  disabled={!isMyTurn}
                />
              ))
            : activeCards.map((card) => {
                const playable = canPlayAgainstPile(card, pileTopPower, isMyTurn);
                return (
                  <Card
                    key={card.id}
                    card={card}
                    isSpecial={isIdiotaSpecial(card.value)}
                    selected={selectedCards.has(card.id)}
                    onClick={() => toggleCard(card.id, card.value)}
                    disabled={!isMyTurn || !playable}
                    dimmed={isMyTurn && !playable && !selectedCards.has(card.id)}
                  />
                );
              })}
        </div>

        {engineState.currentPlayerId === myId && (
          <div className="playing__hand-actions">
            <button
              type="button"
              className={`playing__play-btn${canPlay ? ' playing__play-btn--ready' : ''}`}
              onClick={handlePlay}
              disabled={!canPlay}
            >
              {canPlay
                ? `▶ Jugar ${selectionCount} carta${selectionCount !== 1 ? 's' : ''}`
                : 'Selecciona carta(s) para jugar'}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
