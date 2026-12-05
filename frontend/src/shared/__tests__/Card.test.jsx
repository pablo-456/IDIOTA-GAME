import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import Card from '../components/Card/Card';

describe('Card (primitiva compartida agnóstica)', () => {
  it('RF-22: renderiza JOKER con clases card--joker y card--special mostrando 🃏 sin texto JOKER', () => {
    render(<Card card={{ id: 'u1', value: 'JOKER', suit: '🃏' }} />);

    const btn = screen.getByRole('button');
    expect(btn).toHaveClass('card--joker');
    expect(btn).toHaveClass('card--special');
    expect(btn).toHaveTextContent('🃏');
    expect(btn).not.toHaveTextContent('JOKER');
  });

  it('renderiza carta roja con clase card--red y respeta prop opcional isSpecial', () => {
    render(
      <Card
        card={{ id: 'u2', value: '2', suit: '♥' }}
        isSpecial
      />
    );

    const btn = screen.getByRole('button');
    expect(btn).toHaveClass('card--red');
    expect(btn).toHaveClass('card--special');
    expect(btn).toHaveTextContent('2');
    expect(btn).toHaveTextContent('♥');
  });

  it('RF-11: renderiza slot oculto boca abajo sin requerir objeto card, soporta selección y clic', () => {
    const onClick = vi.fn();
    render(
      <Card
        card={null}
        faceDown
        selected
        onClick={onClick}
      />
    );

    const btn = screen.getByRole('button');
    expect(btn).toHaveClass('card--facedown');
    expect(btn).toHaveClass('card--selected');

    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
