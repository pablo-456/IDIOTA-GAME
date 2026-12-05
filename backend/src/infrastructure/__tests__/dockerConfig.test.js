import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const ROOT_DIR = path.resolve(__dirname, '../../../..');

function readRepoFile(relPath) {
  const fullPath = path.join(ROOT_DIR, relPath);
  expect(fs.existsSync(fullPath), `Falta archivo requerido: ${relPath}`).toBe(true);
  return fs.readFileSync(fullPath, 'utf8');
}

describe('Infraestructura Docker (RF-27)', () => {
  it('incluye todos los archivos Docker y de configuración esperados', () => {
    const required = [
      'docker-compose.yml',
      '.env.example',
      'backend/Dockerfile',
      'backend/.dockerignore',
      'frontend/Dockerfile',
      'frontend/.dockerignore',
      'frontend/nginx.conf',
    ];
    for (const rel of required) {
      expect(fs.existsSync(path.join(ROOT_DIR, rel)), `Falta ${rel}`).toBe(true);
    }
  });

  it('docker-compose.yml define los 4 servicios, red aislada, volumen persistente y puerto Mongo seguro', () => {
    const compose = readRepoFile('docker-compose.yml');

    expect(compose).toContain('mongodb:');
    expect(compose).toContain('mongo-express:');
    expect(compose).toContain('backend:');
    expect(compose).toContain('frontend:');

    expect(compose).toContain('baraja_mongo_data:');
    expect(compose).toContain('baraja_net:');
    expect(compose).toContain('${MONGO_HOST_PORT:-27018}:27017');
    expect(compose).toContain('healthcheck:');
    expect(compose).toContain('condition: service_healthy');
  });

  it('backend/Dockerfile aplica buenas prácticas de producción (node:20-alpine, npm ci --omit=dev, USER node, HEALTHCHECK)', () => {
    const dockerfile = readRepoFile('backend/Dockerfile');

    expect(dockerfile).toContain('FROM node:20-alpine');
    expect(dockerfile).toContain('npm ci --omit=dev');
    expect(dockerfile).toContain('USER node');
    expect(dockerfile).toContain('HEALTHCHECK');
    expect(dockerfile).toContain('src/server.js');
  });

  it('frontend/Dockerfile usa build multi-stage hacia nginx:1.27-alpine con fallback SPA', () => {
    const dockerfile = readRepoFile('frontend/Dockerfile');
    const nginxConf = readRepoFile('frontend/nginx.conf');

    expect(dockerfile).toContain('AS builder');
    expect(dockerfile).toContain('FROM nginx:1.27-alpine');
    expect(dockerfile).toContain('npm run build');
    expect(nginxConf).toContain('try_files $uri $uri/ /index.html;');
  });
});
