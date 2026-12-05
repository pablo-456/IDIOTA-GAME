/**
 * blogData.js — Información de juegos disponibles en Baraja Maestra.
 */

export const blogSections = [
  {
    title: '¿Qué es Baraja Maestra?',
    paragraphs: [
      'Baraja Maestra es una plataforma multijugador en tiempo real pensada para jugar distintos juegos de cartas clásicos con amigos desde cualquier navegador.',
      'Actualmente incluye Idiota como primer juego completo y está diseñada para incorporar nuevos títulos como Terna y Cuarta sin perder tus salas ni tu conexión.',
    ],
  },
  {
    title: 'Idiota — Reglas generales',
    paragraphs: [
      'Jugadores: Mínimo 3 personas, máximo 7.',
      'Baraja: Dos barajas francesas mezcladas (108 cartas con 4 comodines JOKER). Los palos no tienen jerarquía; solo importa el rango.',
      'Jerarquía ordinaria (Menor a Mayor): 3 - 4 - 5 - 6 - 7 - 9 - 10 - J - Q - K - A.',
      'El 2 reinicia el poder requerido de la mesa a 0 sin quemar la pila.',
      'El 8 y el JOKER queman la pila acumulada y otorgan un turno extra inmediato.',
    ],
  },
  {
    title: 'Fases de Idiota',
    paragraphs: [
      'Fase Setup: Recibes 4 cartas ocultas boca abajo y 8 cartas para elegir 4 visibles (públicas) y 4 en tu mano privada.',
      'Fase 1 (Mano privada): Juegas igualando o superando la pila y robas hasta tener 4 cartas mientras queden en el mazo.',
      'Fase 2 (Visibles): Al vaciar tu mano privada juegas con tus cartas visibles.',
      'Fase 3 (Ocultas): Al quedarte solo con cartas boca abajo revelas una posición al azar; si no supera la pila, recoges el pozo y abres la siguiente ronda.',
      'Fin del juego: Quienes se quedan sin cartas se salvan. El último jugador con cartas pierde y es coronado como el Idiota.',
    ],
  },
];
