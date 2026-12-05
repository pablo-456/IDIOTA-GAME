# Plan Técnico y Desglose de Tareas Atómicas (Fase 1) — `tasks.md`

Este documento define la arquitectura técnica y las **10 tareas atómicas** bajo metodología **SDD + TDD (Red → Green → Refactor)** para transformar el repositorio en **Baraja Maestra**.

---

## 1. Arquitectura Técnica y Decisiones de Diseño (Compuerta 2)

### 1.1. Estructura *Vertical Slice* + Núcleo Agnóstico

#### Backend (`backend/src/`)
```text
backend/src/
├── config/
│   └── env.js                       # Configuración centralizada (PORT, MONGO_URI, CORS, flags, timeouts)
├── shared/
│   ├── StandardDeck.js              # Generador puro de cartas con ID opaco (UUID), rank y suit
│   └── usernameModeration.js        # Validación y filtrado de nombres de usuario
├── games/
│   ├── GameRegistry.js              # Fábrica / registro polimórfico por gameType
│   └── idiota/
│       ├── index.js                 # Metadatos del juego (id, nombre, minPlayers, maxPlayers, factory)
│       ├── IdiotaEngine.js          # Motor de estado que implementa el contrato GameEngine
│       ├── idiotaRules.js           # Reglas puras (jerarquía, '2' reset, '8'/'JOKER' burn, sin 4 iguales)
│       └── __tests__/               # Pruebas unitarias y de simulación de partidas con Vitest
├── platform/
│   ├── Room.js                      # Entidad de sala con playerId (UUID) != socketId y ciclo de vida
│   ├── RoomManager.js               # Gestión en RAM, sesiones, gracia 45s, hooks write-behind y rehidratación
│   ├── TurnTimer.js                 # Reloj determinista cancelable por sala (SETUP, PLAYING, RESOLVING_REVEAL)
│   ├── RateLimiter.js               # Protección por ventana temporal por socket contra spam/DoS
│   ├── socketRouter.js              # Enrutador único Socket.IO desacoplado de reglas de juego
│   └── __tests__/                   # Pruebas de integración de plataforma y motor mock
├── infrastructure/
│   └── mongo/
│       ├── mongoClient.js           # Conexión con driver oficial `mongodb` nativo
│       └── RoomSnapshotRepository.js# Upsert asíncrono, índice TTL (expiresAt) y rehidratación
└── server.js                        # Bootstrap Express, /health sanitizado, HTTP y arranque ordenado
```

#### Frontend (`frontend/src/`)
```text
frontend/src/
├── platform/
│   ├── pages/
│   │   ├── Home/                    # Portada Baraja Maestra + selector visual (Idiota / Terna y Cuarta próximamente)
│   │   ├── Lobby/                   # Lobby dinámico según minPlayers/maxPlayers del juego seleccionado
│   │   ├── PublicLobbies/           # Listado de salas públicas con filtro por juego
│   │   └── Blog/                    # Guías y reglas de la plataforma
│   ├── components/
│   │   └── GameHost.jsx             # Contenedor polimórfico que monta el tablero según room.gameType
│   └── hooks/
│       ├── useSocket.js             # Singleton de conexión Socket.IO + wakeServer + reconexión
│       ├── useRoomSession.js        # Estado de sala, sesión y eventos unificados
│       └── usePlatformActions.js    # Emisión de comandos de plataforma y game:command
├── shared/
│   ├── components/
│   │   ├── Card/                    # Carta reutilizable (corrigiendo detección normalizada de JOKER)
│   │   ├── TurnTimerBar/            # Barra visual de tiempo restante de turno/setup
│   │   └── MuteButton/              # Control de audio global
│   ├── audio/                       # Motor WebAudio, música ambiental/suspenso y SFX
│   ├── utils/
│   │   ├── roomSession.js           # Persistencia localStorage desacoplada
│   │   └── usernameModeration.js    # Validación de nombres en cliente
│   └── constants/
│       ├── features.js              # Feature flags del cliente
│       └── socketEvents.js          # Nombres canónicos del protocolo unificado
└── games/
    └── idiota/
        ├── IdiotaGame.jsx           # Shell de Idiota con revancha/retorno al Lobby sin window.location.reload()
        ├── idiotaRules.js           # Helpers de presentación en UI (JOKER normalizado)
        ├── components/
        │   ├── SetupPhase/          # Elección de 4 cartas visibles
        │   ├── PlayingPhase/        # Tablero activo usando slotIndex opaco para cartas ocultas
        │   ├── SpectatorView/       # Vista de jugador salvado
        │   ├── BoardCenter/         # Mazo y pila central
        │   ├── OpponentsRow/        # Rivales en mesa
        │   └── MyVisiblesPanel/     # Panel lateral de visibles
        └── overlays/                # StartRoulette, CardReveal, LastHiddenCard, SpecialPlay, Crown
```

---

### 1.2. Contrato Polimórfico `GameEngine` y Protocolo WebSocket

#### Interfaz estándar `GameEngine` (`games/<juego>`)
Todo motor registrado en `GameRegistry` implementa el mismo contrato puro (sin importar `socket.io` ni `express`):
- `start(players)` — Inicializa fase inicial y reparte cartas.
- `handleCommand(playerId, command)` — Procesa acciones del jugador; devuelve `{ ok, error?, events?, nextTimer? }`.
- `onTimerExpired(timerType)` — Ejecuta desbloqueo determinista si vence `TurnTimer`:
  - En `SETUP`: auto-elige `4` cartas visibles válidas para los jugadores pendientes.
  - En `PLAYING`: juega la carta válida de menor poder o recoge el pozo (evitando bucles infinitos al abrir mesa vacía para el siguiente tick).
  - En `RESOLVING_REVEAL`: finaliza la revelación pendiente (`confirmForcedPickUp` o avance diferido) y libera el bloqueo.
- `onPlayerConnectivityChanged(playerId, isConnected)` — Notifica desconexiones temporales/reconexiones para saltar turnos si aplica.
- `onPlayerRemoved(playerId)` — Limpia o ajusta turnos cuando expira la gracia o un jugador abandona definitivamente.
- `getPublicView()` — Estado seguro para toda la sala.
- `getPrivateView(playerId)` — Estado específico del jugador con **Fog of War estricto** (`hiddenSlotsCount` o índices opacos; jamás envía `value`, `suit` ni `id` de cartas ocultas o del mazo).
- `toSnapshot()` y `static fromSnapshot(data)` — Serialización/rehidratación limpia para MongoDB.

#### Protocolo Socket.IO Desacoplado
- **Cliente → Servidor:**
  - `room:create` (`{ username, gameType, isPublic? }`)
  - `room:join` (`{ roomId, username }`)
  - `room:rejoin` (`{ sessionToken }`)
  - `room:leave` (`{ roomId? }`)
  - `room:start` (`{ roomId }`)
  - `room:play_again` (`{ roomId }`)
  - `room:list_public` (`{ gameType? }`)
  - `game:command` (`{ roomId, command }`) — Canal único para cualquier juego (`CONFIRM_SETUP`, `PLAY_CARDS`, `PICK_UP_PILE`, etc.).
- **Servidor → Cliente:**
  - `room:joined` (`{ roomId, playerId, sessionToken, gameType, state }`)
  - `room:state` (`{ state }`)
  - `game:private_state` (`{ state }`)
  - `game:event` (`{ type, payload }`) — Eventos efímeros para FX/overlays (`CARD_REVEALED`, `SPECIAL_PLAY`, `PLAYER_SAVED`, `GAME_OVER`, `FIRST_PLAYER`).
  - `room:public_list` (`{ rooms }`)
  - `server:error` (`{ code, message }`)

---

### 1.3. Decisiones Clave de Ingeniería

1. **Driver oficial nativo `mongodb` frente a `mongoose`:**
   - Al alojar múltiples juegos con estructuras `engineState` polimórficas en el mismo documento de snapshot, el driver nativo `mongodb` evita rigidez de esquemas ORM, reduce dependencias y permite operaciones directas de `replaceOne` con `upsert: true` e índices TTL nativos sobre `expiresAt`.
2. **Eliminación de condiciones de carrera (`RESOLVING_REVEAL` + `TurnTimer`):**
   - Los `setTimeout` huérfanos en `server.js` desaparecen. Cuando en Idiota se revela una carta oculta (mala o última oculta dramática), el motor entra en sub-fase explícita `RESOLVING_REVEAL` bloqueando cualquier otro `game:command`, y programa un `TurnTimer` cancelable dentro de la `Room`. Si la sala se destruye, el timer se limpia sin efectos fantasma.
3. **Topología Docker Segura para Windows (`docker-compose.yml`):**
   - Red interna aislada `baraja_net` y volumen nombrado persistente `baraja_mongo_data`.
   - `mongodb` (`mongo:7`) con `healthcheck` mediante `mongosh`, publicado en `${MONGO_HOST_PORT:-27018}:27017` para **no colisionar** con instalaciones locales de MongoDB que usen `27017` en Windows.
   - `mongo-express` en `${MONGO_EXPRESS_PORT:-8081}:8081` para inspeccionar snapshots en vivo.
   - `backend` (`node:20-alpine` con usuario no-root) en `${BACKEND_HOST_PORT:-3000}:3000` esperando `condition: service_healthy` de `mongodb`.
   - `frontend` (build multi-stage `node:20-alpine` → `nginx:alpine` con fallback SPA) en `${FRONTEND_HOST_PORT:-8080}:80`.

---

## 2. Desglose de Tareas Atómicas bajo Ciclo TDD (`Red → Green → Refactor`)

### - [x] Tarea 1: Configurar `Vitest` en backend y frontend + `StandardDeck` agnóstico con IDs opacos (`RF-09`)
- **Red:** Escribir pruebas unitarias en `backend/src/shared/__tests__/StandardDeck.test.js` verificando generación de baraja simple (`52`/`54` cartas) y doble (`108` cartas), mezcla Fisher-Yates sin pérdidas/duplicados, extracción segura (`draw`) y que ningún `id` contenga el `rank`, `suit` ni patrones predecibles.
- **Green:** Instalar `vitest` como `devDependency` local en `backend` y `frontend` (agregando script `"test": "vitest run"`), e implementar `backend/src/shared/StandardDeck.js` usando `crypto.randomUUID()`.
- **Refactor:** Extraer constantes de palos/rangos puros y asegurar JSDoc limpia sin lógica específica de ningún juego.
- **Hecho cuando:** `npm test` en `backend` ejecuta los tests de `StandardDeck` en verde y `vitest` responde correctamente en `frontend`.

### - [x] Tarea 2: Construir módulo de dominio `backend/src/games/idiota` + `GameRegistry` (`RF-11`, `RF-16` a `RF-21`)
- **Red:** Escribir tests en `backend/src/games/idiota/__tests__/IdiotaEngine.test.js` cubriendo: reparto (`4` ocultas + `8` elección), validación de `SETUP`, jerarquía (`2` reset, `8`/`JOKER` burn con turno extra, **no quemar con 4 iguales**), restricción de `1` carta oculta por turno, bloqueo total durante `RESOLVING_REVEAL`, *Fog of War* en `getPublicView()`/`getPrivateView()` (sin datos reales en ocultas), victoria/perdedor (`loserId`) y `toSnapshot()`/`fromSnapshot()`.
- **Green:** Implementar `idiotaRules.js`, `IdiotaEngine.js`, `games/idiota/index.js` y `games/GameRegistry.js`.
- **Refactor:** Extraer helpers pequeños de validación de jugada, robo hasta `4` cartas y serialización de zonas ocultas por `slotIndex`.
- **Hecho cuando:** Toda la suite de `IdiotaEngine` y `GameRegistry` pasa al 100% en `Vitest` sin tocar `socket.io`.

### - [x] Tarea 3: Construir núcleo `backend/src/platform` (`Room`, `RoomManager`, `TurnTimer`, `RateLimiter`) (`RF-01` a `RF-08`, `RF-10`, `RF-13` a `RF-15`)
- **Red:** Escribir tests de integración en `backend/src/platform/__tests__/RoomManager.test.js` usando un motor *mock/dummy* (demostrando desacoplamiento multi-juego): creación/unión de sala, `playerId` UUID inmutable al reconectar con nuevo `socketId`, periodo de gracia de `45s`, `playAgain` manteniendo jugadores en `LOBBY`, disparo automático de `TurnTimer` en `SETUP`/`PLAYING` y bloqueo por `RateLimiter`.
- **Green:** Implementar `TurnTimer.js`, `RateLimiter.js`, `Room.js` y `RoomManager.js` con callbacks *write-behind* configurables.
- **Refactor:** Desacoplar el manejo de sesiones por token en métodos cohesivos y limpiar timers al destruir salas.
- **Hecho cuando:** Los tests de `RoomManager` con el motor *dummy* y con `IdiotaEngine` pasan en verde verificando multi-juego, reconexión y anti-AFK.

### - [x] Tarea 4: Construir capa de persistencia `backend/src/infrastructure/mongo` (`RF-23` a `RF-26`)
- **Red:** Escribir tests en `backend/src/infrastructure/mongo/__tests__/RoomSnapshotRepository.test.js` (con colección simulada/en memoria y pruebas de contrato) verificando: guardado *write-behind*, creación de índice TTL sobre `expiresAt`, eliminación de snapshot al destruir sala, rehidratación de salas en `RoomManager` y degradación elegante (sin lanzar excepción fatal) cuando MongoDB falla o está caído.
- **Green:** Instalar dependencia local `mongodb` en `backend` e implementar `mongoClient.js` y `RoomSnapshotRepository.js`.
- **Refactor:** Centralizar serialización segura de fechas/TTL y manejo estructurado de logs de reconexión a BD.
- **Hecho cuando:** Los tests del repositorio y rehidratación en `RoomManager` pasan al 100%.

### - [x] Tarea 5: Implementar `socketRouter.js`, `config/env.js` y refactorizar `server.js` (`RF-08`, `RF-12`)
- **Red:** Escribir tests de contrato para `socketRouter` y endpoint `GET /health` verificando que `/health` devuelva únicamente `{ status, uptime, activeRoomsCount, mongoConnected }` sin exponer códigos de sala ni nombres, y que `game:command` delegue correctamente aplicando `RateLimiter`.
- **Green:** Crear `backend/src/config/env.js` y `backend/src/platform/socketRouter.js`; refactorizar `backend/src/server.js` conectando `mongoClient`, rehidratación inicial, `RoomManager` y rutas HTTP; eliminar los archivos legacy (`controllers/roomController.js`, `models/Game.js`, `models/Deck.js`).
- **Refactor:** Unificar emisión de estados privados/públicos y limpieza ordenada ante señales `SIGINT`/`SIGTERM`.
- **Hecho cuando:** `npm test` en `backend` pasa completo y `node src/server.js` arranca sin errores tanto con MongoDB disponible como en modo degradado.

### - [x] Tarea 6: Crear entorno Docker completo seguro para Windows (`RF-27`)
- **Red (Pre-check y validación):** Verificar en PowerShell qué puertos locales están ocupados (en especial `27017`, `27018`, `3000`, `8080`, `8081`) y redactar una prueba/script de validación de estructura `docker-compose.yml` + `Dockerfile`s.
- **Green:** Crear `.env.example`, `backend/Dockerfile`, `frontend/Dockerfile` (multi-stage con `nginx:alpine`), `frontend/nginx.conf` (fallback SPA + proxy si aplica) y `docker-compose.yml` con servicios `mongodb` (volumen `baraja_mongo_data` + `healthcheck`), `mongo-express`, `backend` y `frontend` en red `baraja_net`.
- **Refactor:** Ajustar `.dockerignore` en raíz/`backend`/`frontend` para evitar copiar `node_modules` o `.git` en los builds.
- **Hecho cuando:** `docker compose config` valida sin advertencias y la construcción de imágenes se completa limpia sin chocar con puertos locales.

### - [x] Tarea 7: Configurar Vitest UI y migrar `frontend/src/shared` + `frontend/src/platform/hooks` (`RF-06`, `RF-07`, `RF-22`)
- **Red:** Escribir tests con `@testing-library/react` en `frontend/src/shared/__tests__/Card.test.jsx` y `frontend/src/platform/hooks/__tests__/useRoomSession.test.jsx` comprobando: renderizado correcto de `value: 'JOKER'` como carta especial/joker, cartas ocultas renderizadas por `slotIndex` sin valor expuesto, almacenamiento de sesión y manejo de `room:joined` / `game:private_state` / `server:error`.
- **Green:** Instalar dependencias locales de testing (`@testing-library/react`, `@testing-library/jest-dom`, `jsdom`), crear `frontend/src/shared/` (`Card`, `TurnTimerBar`, `MuteButton`, `audio/`, `roomSession.js`, `usernameModeration.js`, `socketEvents.js`, `features.js`) y `frontend/src/platform/hooks/` (`useSocket.js`, `useRoomSession.js`, `usePlatformActions.js`).
- **Refactor:** Eliminar dependencias duplicadas y asegurar limpieza de listeners/timers en hooks.
- **Hecho cuando:** `npm test` en `frontend` pasa en verde para `shared/` y `platform/hooks/`.

### - [x] Tarea 8: Implementar identidad "Baraja Maestra" y vistas `frontend/src/platform` (`RF-02`, `RF-04`, `RF-28`)
- **Red:** Escribir tests de componentes en `frontend/src/platform/pages/__tests__/HomeAndLobby.test.jsx` verificando el título/marca **Baraja Maestra**, selector de juego (`idiota` activo y `terna-cuarta` visible como próximamente bloqueado), emisión de `room:create` con `gameType`, y vista `Lobby` con mínimo/máximo dinámico y botón de iniciar partida.
- **Green:** Actualizar `frontend/index.html` (`<title>Baraja Maestra</title>`), implementar `Home`, `Lobby`, `PublicLobbies`, `Blog`, `GameHost.jsx` y actualizar `frontend/src/App.jsx`.
- **Refactor:** Unificar estilos CSS del tema casino oscuro/dorado bajo tokens compartidos sin romper la estética existente.
- **Hecho cuando:** Los tests de `Home`, `Lobby` y `GameHost` pasan y la navegación `HOME → LOBBY → GAME` funciona con `GameHost`.

### - [x] Tarea 9: Migrar `frontend/src/games/idiota` y eliminar módulos legacy del frontend (`RF-07`, `RF-11`, `RF-18`, `RF-22`)
- **Red:** Escribir tests en `frontend/src/games/idiota/__tests__/IdiotaBoard.test.jsx` verificando: selección de exactamente `1` carta oculta en fase `cartasOcultas`, botón de revancha (`Volver al Lobby` sin `window.location.reload()`), bloqueo visual durante `RESOLVING_REVEAL` y detección correcta de cartas especiales `2`, `8` y `JOKER`.
- **Green:** Migrar `IdiotaGame.jsx`, `SetupPhase`, `PlayingPhase`, `SpectatorView`, `BoardCenter`, `OpponentsRow`, `MyVisiblesPanel` y `overlays/` bajo `frontend/src/games/idiota/`, conectándolos al canal `game:command` y `game:event`; eliminar los archivos legacy migrados de `frontend/src/pages`, `components`, `hooks`, `constants` y `utils`.
- **Refactor:** Verificar que `npm run build` en `frontend` compile sin warnings ni imports rotos.
- **Hecho cuando:** `npm test` y `npm run build` en `frontend` pasan al 100% sin rastro de rutas antiguas.

### - [x] Tarea 10: Verificación E2E en Docker y actualización de `docs/memory.md` (`RF-25`, `RF-27`)
- **Red / Escenario de verificación:** Levantar la pila completa con `docker compose up --build -d`, crear una partida en **Baraja Maestra** (`Idiota`), comprobar el snapshot en `mongo-express` (`localhost:8081`) y simular una caída controlada (`docker compose restart backend`) en mitad de `PLAYING` verificando que la sala y manos se rehidratan y los jugadores continúan sin perder estado.
- **Green:** Corregir cualquier ajuste de variables/red detectado en Docker y actualizar íntegramente `docs/memory.md` reflejando la arquitectura *Vertical Slice*, contratos Socket.IO, MongoDB, Docker y nuevas pruebas.
- **Refactor:** Marcar todas las tareas completadas, registrar decisiones finales y confirmar `npm test` limpio en `backend` y `frontend`.
- **Hecho cuando:** Los 4 contenedores corren `healthy`, la prueba de reinicio y reconexión funciona de extremo a extremo, todas las suites de tests están en verde y `docs/memory.md` está al día.
