import { useState, useEffect } from 'react';
import { useSocket } from '../../../platform/hooks/useSocket';
import { SERVER_EVENTS } from '../../../shared/constants/socketEvents';
import { SFX } from '../../../audio/sfx';
import { isIdiotaBurn } from '../idiotaRules';

/**
 * Listeners de eventos efímeros in-game de IDIOTA vía canal `game:event`.
 */
export function useIdiotaEvents(myPlayerId) {
  const { on } = useSocket();

  const [savedNotif, setSavedNotif] = useState(false);
  const [revealEvent, setRevealEvent] = useState(null);
  const [lastHiddenCardEvent, setLastHiddenCardEvent] = useState(null);
  const [specialEvent, setSpecialEvent] = useState(null);
  const [gameOverData, setGameOverData] = useState(null);

  useEffect(() => {
    const timeouts = [];

    const offEvent = on(SERVER_EVENTS.GAME_EVENT, ({ type, payload } = {}) => {
      if (!type) return;

      if (type === 'PLAYER_SAVED' && payload?.playerId === myPlayerId) {
        SFX.playerSaved();
        setSavedNotif(true);
        timeouts.push(setTimeout(() => setSavedNotif(false), 6000));
        return;
      }

      if (type === 'CARD_REVEALED' && payload) {
        if (payload.isLastHiddenCard) {
          SFX.reveal();
          setLastHiddenCardEvent(payload);
          timeouts.push(setTimeout(() => setLastHiddenCardEvent(null), 5500));
          return;
        }
        const isBurn = isIdiotaBurn(payload.card?.value);
        if (!payload.mustPickUp && isBurn) return;
        SFX.reveal();
        setRevealEvent(payload);
        timeouts.push(setTimeout(() => setRevealEvent(null), 3200));
        return;
      }

      if (type === 'SPECIAL_PLAY' && payload) {
        SFX.specialBurn();
        setSpecialEvent(payload);
        timeouts.push(setTimeout(() => setSpecialEvent(null), 2200));
        return;
      }

      if (type === 'GAME_OVER' && payload) {
        SFX.gameOver();
        setGameOverData(payload);
      }
    });

    return () => {
      offEvent();
      timeouts.forEach(clearTimeout);
    };
  }, [on, myPlayerId]);

  const resetEvents = () => {
    setSavedNotif(false);
    setRevealEvent(null);
    setLastHiddenCardEvent(null);
    setSpecialEvent(null);
    setGameOverData(null);
  };

  return {
    savedNotif,
    revealEvent,
    lastHiddenCardEvent,
    specialEvent,
    gameOverData,
    resetEvents,
  };
}
