import { describe, it, expect, afterEach } from 'vitest';
import { createAppServer } from '../server';

describe('server.js — GET /health sanitizado (RF-12)', () => {
  const servers = [];

  afterEach(async () => {
    while (servers.length > 0) {
      await servers.pop().close();
    }
  });

  it('expone únicamente métricas agregadas sin filtrar códigos de salas ni nombres de jugadores', async () => {
    const appServer = createAppServer({ mongoUri: '' });
    servers.push(appServer);
    await appServer.initialize();

    // Crear una sala privada con nombre identificable
    const created = appServer.roomManager.createRoom('sock-secret', 'JugadorSecreto', {
      gameType: 'idiota',
      isPublic: false,
    });
    expect(created.success).toBe(true);

    await new Promise((resolve) => {
      appServer.server.listen(0, '127.0.0.1', resolve);
    });
    const { port } = appServer.server.address();

    const response = await fetch(`http://127.0.0.1:${port}/health`);
    expect(response.status).toBe(200);

    const bodyText = await response.text();
    const data = JSON.parse(bodyText);

    expect(data).toMatchObject({
      status: 'ok',
      activeRoomsCount: 1,
      mongoConnected: false,
    });
    expect(typeof data.uptime).toBe('number');
    expect(Object.keys(data).sort()).toEqual([
      'activeRoomsCount',
      'mongoConnected',
      'status',
      'uptime',
    ]);

    expect(bodyText).not.toContain(created.roomId);
    expect(bodyText).not.toContain('JugadorSecreto');
  });
});
