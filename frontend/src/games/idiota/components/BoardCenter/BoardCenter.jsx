import PileDisplay from '../PileDisplay/PileDisplay';
import './BoardCenter.css';

export default function BoardCenter({
  deckRemaining,
  pile,
  onPickUp,
  showPickUp = false,
  pickUpDisabled = false,
}) {
  return (
    <section className="playing__board">
      <div className="playing__board-inner">
        <div className="playing__deck">
          <div className="playing__deck-stack">
            <div className="card card--facedown">
              <span className="card__back-pattern">♠</span>
            </div>
          </div>
          <span className="playing__deck-count">{deckRemaining ?? 0} cartas</span>
        </div>

        <div className="playing__board-sep">↔</div>

        <div className="playing__pile-wrap">
          <PileDisplay pile={pile} />
          {showPickUp && (
            <button
              type="button"
              className="playing__pickup-btn"
              onClick={onPickUp}
              disabled={pickUpDisabled}
              title="Recoger la mesa"
            >
              ↩ Recoger Mesa
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
