# Constitución Técnica del Proyecto — Baraja Maestra (Plataforma Multi-Juego de Cartas)

**Baraja Maestra** es la marca e identidad de la plataforma contenedora (pantalla de inicio, Lobby, sesiones e infraestructura), mientras que cada juego (*Idiota*, *Terna y Cuarta*, etc.) conserva su identidad propia dentro de su módulo y mesa de juego.

Este documento define los principios arquitectónicos, estándares de calidad y reglas innegociables que gobiernan todo el ciclo de vida del repositorio. Ningún cambio de código puede violar estos principios.

---

## 1. Principios Arquitectónicos Innegociables

1. **Arquitectura Vertical por Juego (*Package by Feature* + Núcleo Agnóstico):**
   - La plataforma (`platform/`) gestiona salas (`Room`), sesiones, reconexiones, temporizadores y transporte WebSocket sin conocer las reglas concretas de ningún juego.
   - Cada juego vive aislado en su propio directorio (`games/idiota/`, `games/terna/`, etc.) tanto en `backend/` como en `frontend/`, comunicándose con la plataforma únicamente mediante un contrato común (`GameEngine` — *Strategy* + *Factory* + *Command Pattern*).
   - **Dirección de dependencias (DIP):** `games/<juego>` puede consumir utilidades puras de `shared/` (ej. `StandardDeck`), pero `platform/` y `shared/` **jamás** importan detalles concretos de un juego específico.

2. **Servidor Autoritativo y *Zero-Trust* (*Fog of War* Estricto):**
   - El cliente es puramente presentacional; toda regla de negocio y transición de estado se valida en el servidor.
   - **Prohibición de fuga de estado oculto:** Ningún payload enviado al cliente (`PrivateView` o `PublicView`) puede incluir el valor, palo o un identificador predecible de cartas boca abajo o en el mazo. Los identificadores de cartas deben ser opacos (sin codificar rango ni palo en el string del ID).

3. **Identidad de Dominio Desacoplada del Transporte:**
   - Todo jugador posee un `playerId` inmutable (UUID de dominio) independiente del `socket.id` efímero de Socket.IO. Reconectar un socket actualiza únicamente el enlace de transporte en `SessionManager`, nunca la clave primaria del jugador dentro de la partida.

4. **Patrón de Estado Híbrido (*Hot-State RAM* + *Write-Behind Snapshots* en MongoDB):**
   - Las jugadas en tiempo real se procesan en memoria RAM para garantizar latencia mínima.
   - Los cambios relevantes de estado de salas y partidas activas se persisten de forma asíncrona (*write-behind*) como *snapshots* en MongoDB, permitiendo rehidratar las salas automáticamente tras un reinicio del backend y limpiando registros obsoletos mediante índices TTL.

5. **Determinismo de Motores de Juego:**
   - Ningún `GameEngine` depende directamente de `socket.io`, `express` ni de `setTimeout` huérfanos en la capa de red. Las fases transitorias (como revelaciones dramáticas o bloqueos temporales) forman parte explícita del estado del motor para impedir condiciones de carrera.

---

## 2. Metodología de Desarrollo y Calidad (SDD + TDD)

1. **Spec-Driven Development (SDD):**
   - Ningún archivo de código fuente se crea o modifica sin contar previamente con especificación aprobada (`spec.md` bajo sintaxis EARS) y plan de tareas atómicas aprobado (`tasks.md`).
2. **Test-Driven Development (TDD) Estricto:**
   - Ciclo obligatorio **Red → Green → Refactor** usando `Vitest` (y `@testing-library/react` en componentes de interfaz).
   - Todo motor de reglas (`games/<juego>`) debe ser 100% testeable en aislamiento sin levantar servidores HTTP, WebSockets ni contenedores.
3. **Código Limpio y Comentarios Veraces:**
   - Prohibido conservar código muerto o comentarios de reglas descartadas. Si el comportamiento cambia, la documentación viva ([docs/memory.md](./docs/memory.md)) se actualiza en la misma entrega.

---

## 3. Infraestructura, Entorno Host y Seguridad Operativa

1. **Contenedorización Limpia con Docker:**
   - La infraestructura (`mongodb`, `mongo-express`, `backend`, `frontend`) se orquesta mediante `docker-compose.yml` utilizando redes internas aisladas, volúmenes nombrados persistentes y `healthchecks` explícitos.
   - Los puertos expuestos hacia el sistema host (Windows) serán parametrizables mediante variables de entorno (`.env`) para evitar colisiones con servicios locales preexistentes (como instancias locales de MongoDB en `27017`).
2. **Gestión de Dependencias y Entorno Windows:**
   - Uso exclusivo de `npm` con dependencias locales al proyecto (prohibido `npm install -g`).
   - Todos los scripts y comandos operativos de terminal mantienen compatibilidad nativa con PowerShell en Windows.
3. **Seguridad de Control de Versiones:**
   - Cero interacciones automáticas con repositorios remotos (`git push`, PRs) salvo instrucción explícita del desarrollador.
