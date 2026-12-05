import { describe, it, expect, vi, afterEach } from 'vitest';
import TurnTimer from '../TurnTimer';

describe('TurnTimer (reloj determinista cancelable)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('programa un temporizador, expone su estado y dispara el callback al expirar', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const timer = new TurnTimer();
    const onExpire = vi.fn();

    expect(timer.isActive).toBe(false);
    expect(timer.getState()).toBeNull();

    timer.schedule('TURN', 5000, onExpire);

    expect(timer.isActive).toBe(true);
    expect(timer.getState()).toEqual({
      type: 'TURN',
      durationMs: 5000,
      expiresAt: Date.now() + 5000,
    });

    vi.advanceTimersByTime(4999);
    expect(onExpire).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onExpire).toHaveBeenCalledTimes(1);
    expect(onExpire).toHaveBeenCalledWith('TURN');
    expect(timer.isActive).toBe(false);
    expect(timer.getState()).toBeNull();
  });

  it('reprogramar cancela el temporizador anterior sin dispararlo', () => {
    vi.useFakeTimers();
    const timer = new TurnTimer();
    const firstCb = vi.fn();
    const secondCb = vi.fn();

    timer.schedule('SETUP', 3000, firstCb);
    vi.advanceTimersByTime(2000);

    timer.schedule('TURN', 4000, secondCb);
    vi.advanceTimersByTime(2000);
    expect(firstCb).not.toHaveBeenCalled();
    expect(secondCb).not.toHaveBeenCalled();

    vi.advanceTimersByTime(2000);
    expect(secondCb).toHaveBeenCalledTimes(1);
    expect(secondCb).toHaveBeenCalledWith('TURN');
  });

  it('cancel() impide la ejecución pendiente y limpia el estado', () => {
    vi.useFakeTimers();
    const timer = new TurnTimer();
    const onExpire = vi.fn();

    timer.schedule('REVEAL_RESOLVE', 3000, onExpire);
    timer.cancel();

    expect(timer.isActive).toBe(false);
    expect(timer.getState()).toBeNull();

    vi.advanceTimersByTime(10_000);
    expect(onExpire).not.toHaveBeenCalled();
  });
});
