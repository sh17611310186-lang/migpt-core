import { describe, expect, it } from 'vitest';
import { abortableDelay, retryDelay } from '../../src/core/retry.js';

describe('retry policy', () => {
  it('uses bounded exponential backoff with deterministic jitter', () => {
    const midpoint = () => 0.5;

    expect(retryDelay(0, 100, 1000, midpoint)).toBe(100);
    expect(retryDelay(3, 100, 1000, midpoint)).toBe(800);
    expect(retryDelay(8, 100, 1000, midpoint)).toBe(1000);
  });

  it('aborts an in-flight delay', async () => {
    const controller = new AbortController();
    const waiting = abortableDelay(60_000, controller.signal);

    controller.abort();

    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('rejects immediately when already aborted', async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(abortableDelay(1, controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
  });
});
