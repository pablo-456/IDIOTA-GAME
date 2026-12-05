import { describe, it, expect } from 'vitest';
import RateLimiter from '../RateLimiter';

describe('RateLimiter (protección contra abuso por socket)', () => {
  it('RF-15: permite hasta maxRequests en la ventana y bloquea la excedente con retryAfterMs', () => {
    let now = 1000;
    const limiter = new RateLimiter({
      maxRequests: 3,
      windowMs: 5000,
      nowFn: () => now,
    });

    expect(limiter.consume('sock-1')).toEqual({ allowed: true, remaining: 2, retryAfterMs: 0 });
    now += 500;
    expect(limiter.consume('sock-1')).toEqual({ allowed: true, remaining: 1, retryAfterMs: 0 });
    now += 500;
    expect(limiter.consume('sock-1')).toEqual({ allowed: true, remaining: 0, retryAfterMs: 0 });

    const blocked = limiter.consume('sock-1');
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterMs).toBe(4000);
  });

  it('restablece el cupo cuando expira la ventana temporal', () => {
    let now = 0;
    const limiter = new RateLimiter({
      maxRequests: 2,
      windowMs: 1000,
      nowFn: () => now,
    });

    expect(limiter.consume('sock-1').allowed).toBe(true);
    expect(limiter.consume('sock-1').allowed).toBe(true);
    expect(limiter.consume('sock-1').allowed).toBe(false);

    now += 1001;
    expect(limiter.consume('sock-1').allowed).toBe(true);
  });

  it('aísla límites por clave y soporta reset / clear', () => {
    let now = 100;
    const limiter = new RateLimiter({
      maxRequests: 1,
      windowMs: 1000,
      nowFn: () => now,
    });

    expect(limiter.consume('sock-a').allowed).toBe(true);
    expect(limiter.consume('sock-a').allowed).toBe(false);
    expect(limiter.consume('sock-b').allowed).toBe(true);

    limiter.reset('sock-a');
    expect(limiter.consume('sock-a').allowed).toBe(true);

    limiter.clear();
    expect(limiter.consume('sock-b').allowed).toBe(true);
  });
});
