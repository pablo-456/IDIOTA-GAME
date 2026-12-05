import Card from '../../../../shared/components/Card/Card';
import { isIdiotaSpecial } from '../../idiotaRules';
import './MyVisiblesPanel.css';

export default function MyVisiblesPanel({ visibles = [] }) {
  if (visibles.length === 0) return null;

  return (
    <aside className="game__my-visibles-panel">
      <div className="game__my-visibles-title">
        <span className="game__my-visibles-icon">👁</span>
        <span>Mis Visibles</span>
      </div>
      <div className="game__my-visibles-cards">
        {visibles.map((card) => (
          <Card
            key={card.id}
            card={card}
            isSpecial={isIdiotaSpecial(card.value)}
            small
            disabled
          />
        ))}
      </div>
    </aside>
  );
}
