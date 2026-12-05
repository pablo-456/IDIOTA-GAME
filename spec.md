# Especificación Funcional y de Producto (Fase 1) — `spec.md`

## 1. Propósito y Por Qué Arquitectónico (QUÉ y POR QUÉ)

### 1.1. Contexto del Problema
Actualmente, **IDIOTA-GAME** opera como un monolito acoplado a un único juego de cartas tanto en el backend (`server.js`, `roomController.js`, `Game.js`, `Deck.js`) como en el frontend (`App.jsx`, `useRoomSession.js`, `Game.jsx`). La auditoría técnica evidenció:
1. **Imposibilidad de escalar a múltiples juegos** (como *Terna y Cuarta*) sin duplicar infraestructura de salas y contaminar el transporte WebSocket con decenas de eventos específicos por juego.
2. **Vulnerabilidades de integridad y seguridad:** Fuga de cartas ocultas (`cartasOcultas`) y códigos de salas privadas (`/health`), IDs de cartas que revelan su valor (`A♠_...`), condiciones de carrera durante animaciones de revelación (`setTimeout` sin bloqueo de estado), ausencia de límites contra spam/AFK e identidad acoplada a `socket.id`.
3. **Fragilidad operativa y cero pruebas:** Pérdida total de partidas activas ante cualquier reinicio del servidor y `0%` de cobertura de pruebas automatizadas.

### 1.2. Objetivo de la Fase 1
Transformar el repositorio en **Baraja Maestra**, una **Plataforma Cliente-Servidor Multi-Juego modularizada por carpetas de juego (*Vertical Slices*)**, con un selector visual de catálogo de juegos al inicio (`Idiota` habilitado y `Terna y Cuarta` visible como próximamente), respaldada por **Vitest (TDD)**, **persistencia de snapshots de salas activas en MongoDB** y un entorno **Docker completo** (`mongodb`, `mongo-express`, `backend`, `frontend`), migrando el juego **Idiota** como primer motor blindado y dejando el contrato listo para incorporar **Terna y Cuarta** en la Fase 2 sin modificar la plataforma base.

### 1.3. Alcance de la Fase 1
- **Incluido:**
  - Rebranding de la plataforma anfitriona a **Baraja Maestra** con selector visual de catálogo de juegos en el inicio (`Idiota` habilitado y `Terna y Cuarta` visible como próximamente).
  - Reestructuración modular en carpetas `platform/`, `shared/`, `infrastructure/` y `games/idiota/` (en backend y frontend).
  - Contrato polimórfico `GameEngine` + `GameRegistry` y protocolo unificado de comandos WebSocket.
  - Generador de baraja estándar agnóstico (`StandardDeck`) con IDs opacos.
  - Migración completa y corrección de vulnerabilidades/bugs del juego **Idiota** (excluyendo explícitamente la regla descartada de *"cuatro iguales queman la pila"*) más soporte de revancha/retorno al lobby sin recargar el navegador.
  - Temporizadores de inactividad (*Turn/Setup Timeout*) y protección básica contra abuso (*Rate Limiting* por socket y sanitización de `/health`).
  - Persistencia *write-behind* de **snapshots de salas y partidas activas** en MongoDB con rehidratación automática al iniciar el backend.
  - Stack Docker completo (`docker-compose.yml` con MongoDB, Mongo Express, Backend y Frontend + `Dockerfile`s) respetando puertos locales del host Windows.
  - Suite de pruebas automatizadas con `Vitest` en backend y frontend.
- **Fuera de Alcance (Pospuesto a Fase 2 y posteriores):**
  - Implementación de las reglas y tablero de *Terna y Cuarta* (Fase 2).
  - Historial permanente de partidas finalizadas, rankings globales o cuentas con autenticación de usuario.
  - Chat de texto en sala.

---

## 2. Requisitos Funcionales Estructurados (Sintaxis EARS)

### Módulo A: Plataforma de Salas, Identidad y Sesiones (`platform`)

- **RF-01 (Permanente):** EL SISTEMA mantendrá una identidad de dominio inmutable (`playerId` UUID) para cada participante de una sala, separada del identificador volátil de conexión (`socketId`).
- **RF-02 (Evento):** CUANDO un cliente solicita crear una sala indicando `username`, `gameType` y visibilidad (`isPublic`), EL SISTEMA validará que el `gameType` exista en el registro de juegos, creará una instancia de `Room` asociada a dicho tipo de juego y emitirá al creador el `roomId`, su `playerId`, su `sessionToken` y el estado inicial de la sala.
- **RF-03 (Excepción):** SI un cliente solicita crear una sala con un `gameType` no registrado o un `username` inválido u ofensivo, ENTONCES EL SISTEMA rechazará la operación y emitirá un error descriptivo únicamente al socket emisor.
- **RF-04 (Evento):** CUANDO un cliente se une a una sala en estado `LOBBY` que no ha alcanzado el máximo de jugadores del juego seleccionado, EL SISTEMA registrará al jugador con un nuevo `playerId` y `sessionToken` y difundirá el estado público actualizado de la sala a todos sus integrantes.
- **RF-05 (Evento):** CUANDO un socket pierde conexión durante una sala activa, EL SISTEMA marcará al jugador como desconectado sin alterar su `playerId` e iniciará un periodo de gracia de `45` segundos para su reconexión.
- **RF-06 (Evento):** CUANDO un cliente envía `rejoin_session` con un `sessionToken` vigente dentro del periodo de gracia o tras un reinicio del servidor, EL SISTEMA vinculará el nuevo `socketId` al `playerId` existente y le enviará la vista privada actualizada de la sala y la partida.
- **RF-07 (Evento):** CUANDO una partida alcanza el estado `FINISHED` y el anfitrión solicita reiniciar sala (`play_again` / volver al lobby), EL SISTEMA conservará a los jugadores conectados dentro de la misma `Room` y restablecerá el estado a `LOBBY` sin requerir recarga del navegador.
- **RF-28 (Permanente):** EL SISTEMA presentará la plataforma principal, el título del documento web, la pantalla de inicio y el catálogo de salas bajo la identidad de marca **Baraja Maestra**, mostrando dentro del Lobby y del tablero activo el nombre y las reglas específicas del juego seleccionado (ej. `Idiota`).

### Módulo B: Contrato Multi-Juego y Transporte Desacoplado (`games` + WebSockets)

- **RF-08 (Permanente):** EL SISTEMA enrutará todas las jugadas de cualquier juego activo a través de un comando unificado (`game:command`) hacia la instancia `GameEngine` asociada a la `Room`, sin acoplar el servidor WebSocket a eventos exclusivos de un juego concreto.
- **RF-09 (Permanente):** EL SISTEMA generará las cartas en `StandardDeck` con identificadores únicos completamente opacos que no contengan ni permitan deducir el valor (`value`) ni el palo (`suit`) de la carta.
- **RF-10 (Excepción):** SI un cliente envía un comando de juego que no corresponde a su turno, a la fase activa o al esquema del motor en curso, ENTONCES EL SISTEMA rechazará el comando sin mutar el estado de la partida y notificará el motivo al emisor.

### Módulo C: Seguridad, *Fog of War* y Protección contra Bloqueos

- **RF-11 (Permanente):** EL SISTEMA omitirá de cualquier mensaje enviado a los clientes los valores, palos e identificadores reales de las cartas del mazo central, las manos privadas de rivales y las cartas ocultas (`cartasOcultas`), exponiendo para las cartas ocultas únicamente la cantidad o índices posicionales opacos.
- **RF-12 (Permanente):** EL SISTEMA expondrá en el endpoint `GET /health` únicamente métricas agregadas de estado operativo (`status`, `uptime`, conteo numérico de salas activas y estado de conexión a MongoDB), sin revelar códigos de salas ni nombres de jugadores.
- **RF-13 (Estado):** MIENTRAS una sala se encuentre en estado `SETUP` o `PLAYING` con un turno o confirmación pendiente, EL SISTEMA mantendrá un temporizador de acción (`TurnTimer`) configurable por juego.
- **RF-14 (Excepción):** SI el temporizador de acción expira sin respuesta del jugador requerido, ENTONCES EL SISTEMA ejecutará la acción automática de desbloqueo definida por el `GameEngine` correspondiente (auto-confirmación aleatoria en `SETUP` o acción por defecto/avance seguro en `PLAYING`) y sincronizará la sala.
- **RF-15 (Excepción):** SI un mismo socket supera el umbral máximo permitido de solicitudes por ventana de tiempo (*rate limit*), ENTONCES EL SISTEMA bloqueará temporalmente la solicitud y responderá con un error de límite excedido.

### Módulo D: Motor del Juego IDIOTA Blindado (`games/idiota`)

- **RF-16 (Permanente):** EL SISTEMA aplicará en el módulo `games/idiota` un mazo de `108` cartas (dos barajas de `54` cartas) con jerarquía ordinaria `3 < 4 < 5 < 6 < 7 < 9 < 10 < J < Q < K < A`, donde únicamente el `2` reinicia el poder requerido de la pila a `0`, y únicamente el `8` y el `JOKER` queman la pila otorgando turno extra, sin quemar la pila por acumulación de cuatro cartas iguales.
- **RF-17 (Evento):** CUANDO todos los jugadores (entre `3` y `7`) confirman sus `4` cartas visibles de entre las `8` de elección en fase `SETUP`, EL SISTEMA transicionará la partida a `PLAYING` seleccionando al primer jugador de forma aleatoria.
- **RF-18 (Estado):** MIENTRAS un jugador se encuentre en su zona de `cartasOcultas`, EL SISTEMA permitirá seleccionar exactamente `1` posición oculta por jugada.
- **RF-19 (Estado):** MIENTRAS exista una revelación o recogida forzada en curso (`RESOLVING_REVEAL`), EL SISTEMA bloqueará cualquier nuevo comando de juego en esa partida hasta que finalice la resolución de la carta revelada.
- **RF-20 (Evento):** CUANDO un jugador recoge la pila central (de forma voluntaria o tras revelar una carta oculta inferior al tope), EL SISTEMA incorporará la pila a su zona activa (sin exponer públicamente las cartas recogidas si estaba en fase de visibles) y conservará el turno en ese mismo jugador para abrir la siguiente ronda.
- **RF-21 (Evento):** CUANDO un jugador agota todas sus zonas de cartas y solo resta `1` jugador activo con cartas, EL SISTEMA declarará a dicho último jugador como perdedor (`loserId`) y cambiará el estado de la partida a `FINISHED`.
- **RF-22 (Permanente):** EL SISTEMA representará de forma consistente en el frontend de Idiota todas las cartas especiales (`2`, `8` y `JOKER`), normalizando la lectura de `value === 'JOKER'` en reglas visuales y componentes de carta.

### Módulo E: Persistencia de Snapshots en MongoDB y Entorno Docker (`infrastructure`)

- **RF-23 (Evento):** CUANDO el estado de una sala activa o de su `GameEngine` cambie (creación, unión, inicio de fase, jugada resuelta o desconexión), EL SISTEMA guardará de manera asíncrona un *snapshot* serializado de la sala en MongoDB con marca temporal de expiración (TTL).
- **RF-24 (Evento):** CUANDO una sala sea destruida por abandono total o cierre definitivo, EL SISTEMA eliminará su *snapshot* activo de MongoDB.
- **RF-25 (Evento):** CUANDO el proceso del servidor backend inicie y establezca conexión con MongoDB, EL SISTEMA cargará los *snapshots* vigentes desde la base de datos y restaurará en memoria RAM las salas activas junto con sus sesiones válidas.
- **RF-26 (Excepción):** SI MongoDB no está disponible temporalmente durante una jugada en curso, ENTONCES EL SISTEMA registrará el fallo en logs y continuará operando la partida en memoria RAM (*degradación elegante*) sin interrumpir a los jugadores conectados.
- **RF-27 (Permanente):** EL SISTEMA proveerá una configuración `docker-compose.yml` capaz de levantar de forma aislada y reproducible los servicios `mongodb` (con volumen persistente y `healthcheck`), `mongo-express`, `backend` y `frontend`, parametrizando los puertos publicados hacia el host mediante variables de entorno.

---

## 3. Criterios Globales de Éxito de la Fase 1

1. **Aislamiento demostrado:** Crear un motor *mock/dummy* en los tests de `Vitest` prueba que la plataforma ejecuta un segundo juego sin tocar una sola línea de `platform/` ni de `server.js`.
2. **Cero fugas de cartas ocultas:** Inspeccionar el payload WebSocket durante toda una partida de Idiota confirma que ninguna carta oculta ni del mazo viaja con `value`, `suit` o ID descriptivo antes de revelarse.
3. **Resiliencia ante reinicio:** Con una partida en curso (`PLAYING`), reiniciar el contenedor o proceso `backend` permite a los clientes reconectarse automáticamente y continuar la partida en el turno y mano exactos donde quedó.
4. **Entorno Docker operativo:** `docker compose up --build` levanta los 4 contenedores saludables sin colisionar con puertos locales preexistentes en Windows.
