/**
 * Catálogo visual de juegos disponibles en la plataforma Baraja Maestra.
 */

export const GAMES_CATALOG = Object.freeze([
  {
    id: 'idiota',
    name: 'Idiota',
    icon: '🃏',
    playersLabel: '3 – 7 jugadores',
    available: true,
    description: 'Deshazte de tu mano, visibles y cartas ocultas sin quedar último.',
  },
  {
    id: 'terna-cuarta',
    name: 'Terna y Cuarta',
    icon: '♠',
    playersLabel: '2 – 6 jugadores',
    available: false,
    description: 'Arma ternas y escaleras por rondas. Disponible en la Fase 2.',
  },
]);
