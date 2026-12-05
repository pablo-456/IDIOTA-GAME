import OpponentsRow from '../OpponentsRow/OpponentsRow';
import BoardCenter from '../BoardCenter/BoardCenter';
import { orderOpponentsByTurn } from '../../idiotaRules';
import './SpectatorView.css';

export default function SpectatorView({ engineState, myId }) {
  const pile = engineState.pile ?? [];
  const opponents = orderOpponentsByTurn(engineState.players, myId);

  return (
    <div className="spectator">
      <div className="spectator__banner">
        👁 Estás mirando la partida — ya te salvaste
      </div>

      <OpponentsRow opponents={opponents} currentPlayerId={engineState.currentPlayerId} />

      <BoardCenter deckRemaining={engineState.deckRemaining} pile={pile} />

      <div className="spectator__hand-placeholder">
        ✅ No tienes cartas — ¡a descansar!
      </div>
    </div>
  );
}
