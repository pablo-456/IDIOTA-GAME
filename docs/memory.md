# Memoria del proyecto Baraja Maestra (IDIOTA-GAME)

Documento técnico consolidado y vigente del repositorio. Resume la arquitectura
*Vertical Slice* multi-juego, el comportamiento real del código, el contrato
WebSocket, la persistencia en MongoDB y la operación con Docker. Si alguna
referencia histórica difiere de la implementación actual, prevalece el código.

## 1. Resumen

**Baraja Maestra** es una plataforma de juegos de cartas multijugador en tiempo
real para navegador construida con React/Vite en el cliente y Node.js, Express,
Socket.IO y MongoDB en el servidor.

- **Arquitectura:** Plataforma agnóstica (`platform/`) + utilidades compartidas
  (`shared/`) + módulos verticales por juego (`games/<juego>/`), en backend y
  frontend.
- **Primer juego activo (`idiota`):** De 3 a 7 jugadores, estados
  `LOBBY → SETUP → PLAYING ↔ RESOLVING_REVEAL → FINISHED`, con revancha directa
  (`room:play_again`) sin recargar la página.
- **Segundo juego planificado (`terna-cuarta`):** Visible en el catálogo de inicio
  como *Próximamente* (deshabilitado; pendiente de Fase 2).
- **Persistencia híbrida:** Las jugadas se resuelven en memoria RAM (*Hot-State*)
  y cada cambio relevante guarda asíncronamente un *snapshot* en MongoDB
  (`room_snapshots`) con índice TTL de 2 horas para rehidratar salas tras
  reinicios del servidor.
- **Salas públicas:** Soportadas en el código pero desactivadas por defecto
  mediante `PUBLIC_ROOMS_ENABLED=false`.

## 2. Arquitectura y estructura

```text
docker-compose.yml                Orquestación: mongodb, mongo-express, backend, frontend
.env.example                      Plantilla de variables de entorno (copiar a .env)
constitution.md                   Principios rectores SDD, TDD y seguridad
spec.md                           Especificación funcional Fase 1 (EARS, RF-01..RF-28)
tasks.md                          Plan técnico y checklist TDD
backend/
  Dockerfile                      Imagen Node 20 Alpine (usuario no-root + healthcheck)
  vitest.config.mjs               Configuración de pruebas en entorno Node
  src/
    server.js                     Bootstrap Express/Socket.IO, /health, /api/games, cierre limpio
    config/env.js                 Carga centralizada de variables de entorno y CORS
    shared/
      StandardDeck.js             Mazo estándar agnóstico (IDs UUID v4 opacos)
      usernameModeration.js       Moderación y validación de nombres de jugador
    games/
      GameRegistry.js             Fábrica y registro polimórfico por gameType
      idiota/
        index.js                  Definición del juego Idiota (minPlayers: 3, maxPlayers: 7)
        idiotaRules.js            Reglas puras (jerarquía, '2' reset, '8'/'JOKER' burn)
        IdiotaEngine.js           Motor determinista con Fog of War y RESOLVING_REVEAL
    platform/
      Room.js                     Sala agnóstica (playerId UUID != socketId, snapshots)
      RoomManager.js              Gestión RAM, gracia 45s, hooks write-behind y rehidratación
      TurnTimer.js                Reloj cancelable por sala (SETUP, TURN, REVEAL_RESOLVE)
      RateLimiter.js              Ventana deslizante por socket contra abuso/spam
      socketRouter.js             Enrutador Socket.IO desacoplado de reglas de juego
    infrastructure/mongo/
      mongoClient.js              Conexión resiliente con driver oficial `mongodb`
      RoomSnapshotRepository.js   Upsert con expiresAt (TTL) y degradación elegante
frontend/
  Dockerfile                      Build multi-stage (node:20-alpine → nginx:1.27-alpine)
  nginx.conf                      Fallback SPA y caché para assets estáticos
  vite.config.js                  Vite 5 + Vitest (jsdom + testSetup.js)
  src/
    App.jsx                       Shell de navegación HOME → PUBLIC_LOBBIES → LOBBY → GAME
    platform/
      constants/gamesCatalog.js   Catálogo visual de Baraja Maestra
      hooks/                      useSocket.js, useRoomSession.js, usePlatformActions.js
      components/GameHost.jsx     Montaje polimórfico del tablero según gameType
      pages/                      Home, Lobby, PublicLobbies, Blog
    shared/
      audio/useAudio.js           Wrapper sobre audioEngine, music y sfx
      components/                 Card (agnóstico, normaliza JOKER), TurnTimerBar, MuteButton
      constants/                  socketEvents.js, features.js
      utils/                      roomSession.js, usernameModeration.js
    games/idiota/
      IdiotaGame.jsx              Shell de Idiota con revancha sin reload
      idiotaRules.js              Helpers de presentación (2, 8, JOKER)
      hooks/useIdiotaEvents.js    Suscripción a game:event
      components/                 SetupPhase, PlayingPhase, SpectatorView, BoardCenter, etc.
      overlays/                   StartRoulette, Deal, CardReveal, LastHiddenCard, SpecialPlay, Crown
docs/
  memory.md                       Esta referencia consolidada
```

## 3. Tecnologías y comandos

### Backend (`backend/`)
- Node.js 20+, Express 4, Socket.IO 4, driver oficial `mongodb` 6, `cors` y `vitest`.
- Módulos CommonJS en `src/`; suites de test en Vitest (`__tests__/*.test.js`).

```powershell
cd backend
npm install
npm test
npm run dev     # nodemon src/server.js
npm start       # node src/server.js
```

### Frontend (`frontend/`)
- React 18, React DOM 18, Socket.IO Client 4, Vite 5, Vitest, `@testing-library/react` y `jsdom`.

```powershell
cd frontend
npm install
npm test
npm run dev     # http://localhost:5173
npm run build   # Genera dist/ para producción
```

### Stack completo con Docker (raíz del repositorio)
```powershell
Copy-Item .env.example .env
docker compose up --build -d
docker compose ps
docker compose down
```

## 4. Configuración y despliegue

### Variables de entorno
- **Plantilla versionada:** [`.env.example`](../.env.example). **Archivo local (ignorado en Git):** `.env`.
- **Backend (`backend/src/config/env.js`):**
  - `PORT` (default `3000`)
  - `MONGO_URI` (en Docker: `mongodb://mongodb:27017`; si se omite en local, opera solo en memoria RAM)
  - `MONGO_DB_NAME` (default `baraja_maestra`)
  - `PUBLIC_ROOMS_ENABLED` (`'true'` para habilitar salas públicas; default `false`)
  - `FRONTEND_URL` (origen CORS adicional, en Docker `http://localhost:8080`)
  - `DISCONNECT_GRACE_MS` (default `45000`), `SNAPSHOT_TTL_MS` (default `7200000`), `RATE_LIMIT_MAX` (`25`), `RATE_LIMIT_WINDOW_MS` (`5000`).
- **Frontend:** `VITE_SERVER_URL` (build-time en Vite; en desarrollo local apunta a `http://localhost:3000` o detecta `.devtunnels.ms`), `VITE_PUBLIC_ROOMS_ENABLED` (`'true'` para mostrar salas públicas activas).

### Topología Docker (`docker-compose.yml`)
- Red aislada `baraja_net` y volumen persistente `baraja_mongo_data` (`/data/db`).
- `mongodb` (`mongo:7`): expuesto en `${MONGO_HOST_PORT:-27018}:27017` para evitar colisión con instancias locales en `27017`; `healthcheck` con `mongosh`.
- `mongo-express`: visor web en `${MONGO_EXPRESS_PORT:-8081}:8081` esperando `mongodb` saludable.
- `backend`: `${BACKEND_HOST_PORT:-3000}:3000`, espera `mongodb` saludable y expone `GET /health` y `GET /api/games`.
- `frontend`: `${FRONTEND_HOST_PORT:-8080}:80` (Nginx sirviendo `dist/`), espera `backend` saludable.

### Por qué se usa MongoDB (y con driver nativo)
- **Resiliencia ante reinicios:** Sin base de datos, cualquier reinicio del servidor Node.js destruía todas las salas, manos y tokens de sesión. Al persistir en `room_snapshots`, `server.js` rehidrata automáticamente las partidas activas al arrancar (`RoomManager.rehydrateFromSnapshots`).
- **Esquema polimórfico multi-juego:** Cada motor (`IdiotaEngine` y futuros juegos como *Terna y Cuarta*) serializa su propio `engineState` con estructura distinta dentro del mismo documento. MongoDB y el driver oficial nativo (`mongodb`) permiten guardar y reemplazar documentos heterogéneos (`replaceOne` con `upsert: true`) sin rigidez de ORM ni migraciones SQL por cada juego nuevo.
- **Latencia mínima (*Hot-State RAM + Write-Behind*):** Las jugadas nunca esperan a la base de datos para responder; se resuelven en memoria RAM y `RoomSnapshotRepository` persiste de forma asíncrona (en cola FIFO por `roomId`), degradando con elegancia a solo-RAM si MongoDB no está disponible.
- **Expiración automática (TTL):** El índice `{ expiresAt: 1 }` (`expireAfterSeconds: 0`) purga automáticamente snapshots de salas abandonadas al cumplirse `SNAPSHOT_TTL_MS` (2 horas por defecto).

## 5. Reglas y ciclo de juego (Idiota)

- **Mazo:** `StandardDeck` con `deckCount: 2, jokersPerDeck: 2` (`108` cartas) mezclado con Fisher–Yates. Cada carta usa `{ id: UUIDv4, value, suit }`.
- **Jerarquía ordinaria:** `3 < 4 < 5 < 6 < 7 < 9 < 10 < J(11) < Q(12) < K(13) < A(14)`.
- **Cartas especiales:**
  - `'2'` (*reset*): se juega sobre cualquier carta y baja el poder requerido de la pila a `0` sin quemar.
  - `'8'` y `'JOKER'` (*burn*): queman la pila acumulada y otorgan turno extra al mismo jugador.
  - **Regla descartada:** Acumular cuatro cartas iguales consecutivas en la pila **no** quema la pila.
- **Fases:**
  1. `SETUP`: cada jugador recibe `4` cartas ocultas y `8` de elección; confirma `4` visibles (`CONFIRM_SETUP`) y las otras `4` pasan a su `manoPrivada`. Al confirmar todos, se sortea el primer turno.
  2. `PLAYING`: se juega en orden estricto `manoPrivada` → `cartasVisibles` → `cartasOcultas`. Mientras quede mazo se roba hasta tener `4` en `manoPrivada`.
  3. `RESOLVING_REVEAL`: al jugar una carta oculta (`PLAY_HIDDEN` con `slotIndex`) que falla contra la pila (3s o 5s si es la última) o al revelar la última carta oculta válida (5s), el motor bloquea nuevos comandos hasta que vence `TurnTimer('REVEAL_RESOLVE')`.
  4. `FINISHED`: quien agota todas sus cartas se salva (`savedPlayers`). Al quedar `1` jugador activo, es declarado `loserId` (el *idiota*).
- **Recogida:** Quien recoge la pila (voluntaria o forzada) conserva el turno y abre la mesa vacía. Si recoge estando en `cartasVisibles`, las cartas recogidas se suman a su zona jugable privada sin exponerse en `cartasVisibles` públicas de los rivales.
- **Anti-AFK (`TurnTimer`):** Timeout de `60s` en `SETUP` (auto-elige 4 visibles) y `60s` en `PLAYING` (juega la menor carta válida o recoge la pila para destrabar el turno).

## 6. Salas, estados y sesiones

- Cada participante recibe un `playerId` UUID inmutable y un `sessionToken` UUID al unirse (`Room.js`). El `socketId` es solo un enlace de transporte mutable.
- **Ciclo de la sala:** `LOBBY` → `SETUP` → `PLAYING` ↔ `RESOLVING_REVEAL` → `FINISHED`.
- **Revancha (`room:play_again`):** En `FINISHED`, el anfitrión puede devolver la sala a `LOBBY` conservando jugadores y sesiones sin recargar el navegador.
- **Reconexión y gracia:** Una caída de socket otorga `45s` de gracia. El cliente guarda la sesión en `localStorage` bajo `baraja_maestra_session` y emite `room:rejoin` al reconectar.
- **Rehidratación:** Al iniciar `server.js` con MongoDB disponible, carga snapshots no expirados de `room_snapshots` y restaura las salas y `tokenToSession` en RAM.

## 7. Contrato de eventos Socket.IO

### Cliente → servidor (`frontend/src/shared/constants/socketEvents.js`)

| Evento | Payload | Función |
| --- | --- | --- |
| `room:create` | `{ username, gameType?, isPublic? }` | Crear sala en `LOBBY` para un juego registrado. |
| `room:join` | `{ roomId, username }` | Unirse a una sala en `LOBBY`. |
| `room:rejoin` | `{ sessionToken }` | Reasociar un nuevo `socketId` al `playerId` guardado. |
| `room:start` | `{ roomId }` | El anfitrión inicia el `GameEngine` de la sala. |
| `game:command` | `{ roomId, command }` | Canal único hacia el motor (`CONFIRM_SETUP`, `PLAY_CARDS`, `PLAY_HIDDEN`, `PICK_UP_PILE`). |
| `room:play_again` | `{ roomId }` | El anfitrión reinicia una sala `FINISHED` a `LOBBY`. |
| `room:list_public` | `{ gameType? }` | Listar lobbies públicos (si `PUBLIC_ROOMS_ENABLED=true`). |
| `room:leave` | `{ roomId? }` | Salida voluntaria inmediata sin periodo de gracia. |

### Servidor → cliente (`backend/src/platform/socketRouter.js`)

- `room:joined`: `{ roomId, playerId, sessionToken, gameType, state, restored? }`.
- `room:state`: `{ state }` (estado público de la sala y jugadores).
- `game:private_state`: `{ state }` (incluye `myPlayerId` y `engine.myHand` específico del jugador).
- `game:event`: `{ type, payload }` (`FIRST_PLAYER`, `CARD_REVEALED`, `SPECIAL_PLAY`, `PILE_PICKED_UP`, `PLAYER_SAVED`, `GAME_OVER`, `PLAYER_PENDING_DISCONNECT`, `PLAYER_DISCONNECTED`).
- `room:public_list`: `{ rooms }`.
- `server:error`: `{ code, message }`.

## 8. Seguridad, validación y experiencia

- **Fog of War estricto:** `StandardDeck` usa UUIDs v4 opacos; `IdiotaEngine.getPrivateView()` expone únicamente `hiddenSlotsCount` (jamás objetos ni IDs de `cartasOcultas`) y el cliente elige por `slotIndex`.
- **Sanitización de `/health`:** `GET /health` responde únicamente `{ status, uptime, activeRoomsCount, mongoConnected }`, sin exponer códigos de sala ni nombres de usuario.
- **Rate Limiting:** `RateLimiter` limita ráfagas por `socket.id` (por defecto `25` eventos cada `5000ms`), respondiendo con `server:error` (`code: 'RATE_LIMITED'`).
- **Moderación y degradación elegante:** Nombres validados en cliente y servidor; si MongoDB falla durante la operación, `MongoConnection` y `RoomSnapshotRepository` registran el error y permiten continuar jugando en RAM.
- **Identidad visual (UI/UX):** Mantener la estética de casino oscuro y dorado (`frontend/src/styles/theme.css`: fondos verdes oscuros, tipografías elegantes, bordes dorados, sombras y elevación con `transform: translateY` para cartas seleccionadas).
- **Presentación en cliente (`idiotaRules.js` e `IdiotaGame`):**
  - Las cartas visibles del jugador (`manoPrivada` y `cartasVisibles` en `SETUP`/`PLAYING`) se ordenan ascendentemente según su poder Idiota (`sortIdiotaCards`), dejando intactos los `slotIndex` de `cartasOcultas`.
  - Los cuadros de rivales (`OpponentsRow`) se muestran en orden circular de turno desde el jugador siguiente al local (`orderOpponentsByTurn`), de modo que tras el último cuadro siga el turno propio.
  - La barra superior de partida (`.game__topbar`) usa CSS Grid responsive (`left`/`center`/`right` en escritorio y 2 filas en `<= 900px`) sin `position: absolute` superpuesto; la pantalla `FINISHED` agrupa el ranking dentro de `.game__finished-ranking-list` con scroll vertical interno para soportar hasta 7 jugadores sin tapar el encabezado.

## 9. Pendientes conocidos

- **Fase 2 — Terna y Cuarta:** Crear el motor `backend/src/games/terna-cuarta/` y su tablero `frontend/src/games/terna-cuarta/` (habilitando la tarjeta en `gamesCatalog.js`).
- **Mejoras de plataforma (`necesidades.txt`):** Chat de sala, filtros avanzados de lobbies públicos, historial permanente de partidas finalizadas y estadísticas por jugador.
