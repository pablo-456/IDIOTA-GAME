import './Card.css';

/**
 * Carta individual compartida y agnóstica al juego.
 * Soporta slots ocultos sin objeto `card` (Fog of War) y normaliza JOKER.
 */
export default function Card({
  card = null,
  selected = false,
  onClick,
  disabled = false,
  faceDown = false,
  dimmed = false,
  small = false,
  isSpecial,
}) {
  if (faceDown) {
    return (
      <button
        type="button"
        className={[
          'card',
          'card--facedown',
          selected ? 'card--selected' : '',
          disabled ? 'card--disabled' : '',
          small ? 'card--small' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        onClick={onClick}
        disabled={disabled}
        title="Carta oculta"
      >
        <span className="card__back-pattern">♠</span>
      </button>
    );
  }

  if (!card) return null;

  const isJoker = card.value === 'JOKER' || card.value === '🃏';
  const isRed = card.suit === '♥' || card.suit === '♦';
  const special = typeof isSpecial === 'boolean' ? isSpecial || isJoker : isJoker;
  const label = isJoker ? '🃏' : `${card.value}${card.suit}`;

  return (
    <button
      type="button"
      className={[
        'card',
        selected ? 'card--selected' : '',
        disabled ? 'card--disabled' : '',
        dimmed ? 'card--dimmed' : '',
        isJoker ? 'card--joker' : '',
        special ? 'card--special' : '',
        isRed ? 'card--red' : '',
        small ? 'card--small' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      onClick={onClick}
      disabled={disabled}
      title={label}
    >
      {isJoker ? (
        <span className="card__joker-icon">🃏</span>
      ) : (
        <>
          <span className="card__value-tl">{card.value}</span>
          <span className="card__suit-center">{card.suit}</span>
          <span className="card__value-br">{card.value}</span>
        </>
      )}
    </button>
  );
}
