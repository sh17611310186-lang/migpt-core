import { describe, expect, it, vi } from 'vitest';
import { MiDeviceSession } from '../../src/core/device-session.js';
import type { MiAccountConfig, MiHostAdapter } from '../../src/core/types.js';

function account(): MiAccountConfig {
  return {
    accountId: 'main', enabled: true, userId: 'user', password: 'secret',
    devices: ['kitchen'], speakerControl: 'mina', heartbeat: 250,
    timeout: 5000, streaming: true, textChunkLimit: 200, debug: false,
    announceOnStart: false, startupMessage: 'ready',
    acknowledgeOnReceive: false, receiveMessage: '收到',
  };
}

describe('MiDeviceSession', () => {
  it('does not acquire or initialize when already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const lock = { acquire: vi.fn(), release: vi.fn() };
    const service = { init: vi.fn() };
    const session = new MiDeviceSession({
      account: account(),
      deviceId: 'kitchen',
      host: { deliverInbound: vi.fn() },
      lock: lock as never,
      service: service as never,
      poller: { poll: vi.fn() } as never,
    });

    await expect(session.start(controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(lock.acquire).not.toHaveBeenCalled();
    expect(service.init).not.toHaveBeenCalled();
  });

  it('serializes playback per device', async () => {
    const order: string[] = [];
    const service = {
      init: vi.fn(),
      playText: vi.fn(async (text: string) => {
        order.push(`start:${text}`);
        await Promise.resolve();
        order.push(`end:${text}`);
      }),
    };
    const session = new MiDeviceSession({
      account: account(),
      deviceId: 'kitchen',
      host: { deliverInbound: vi.fn() } as MiHostAdapter,
      service: service as never,
      poller: { poll: vi.fn().mockResolvedValue([]) } as never,
      lock: { acquire: vi.fn(), release: vi.fn() } as never,
    });

    await Promise.all([session.playText('一'), session.playText('二')]);
    expect(order).toEqual(['start:一', 'end:一', 'start:二', 'end:二']);
  });

  it('acknowledges before delivering a new inbound message', async () => {
    const config = { ...account(), acknowledgeOnReceive: true };
    const order: string[] = [];
    const controller = new AbortController();
    const host: MiHostAdapter = {
      deliverInbound: vi.fn(async () => {
        order.push('deliver');
        controller.abort();
      }),
    };
    const service = {
      init: vi.fn(),
      playText: vi.fn(async () => { order.push('ack'); }),
    };
    const poll = vi.fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{
        id: 'message', accountId: 'main', deviceId: 'kitchen',
        deviceName: 'kitchen', text: '你好', timestamp: 20,
      }]);
    const session = new MiDeviceSession({
      account: config,
      deviceId: 'kitchen',
      host,
      service: service as never,
      poller: { poll } as never,
      lock: { acquire: vi.fn(), release: vi.fn() } as never,
      delay: vi.fn().mockResolvedValue(undefined),
    });

    await session.start(controller.signal);
    await session.done;
    expect(order).toEqual(['ack', 'deliver']);
    expect(session.getStatus().state).toBe('stopped');
  });

  it('retries host delivery without acknowledging the same message twice', async () => {
    const config = { ...account(), acknowledgeOnReceive: true };
    const controller = new AbortController();
    const service = { init: vi.fn(), playText: vi.fn() };
    const deliverInbound = vi.fn()
      .mockRejectedValueOnce(new Error('host unavailable'))
      .mockImplementationOnce(async () => controller.abort());
    const poll = vi.fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{
        id: 'message', accountId: 'main', deviceId: 'kitchen',
        deviceName: 'kitchen', text: '你好', timestamp: 20,
      }]);
    const session = new MiDeviceSession({
      account: config,
      deviceId: 'kitchen',
      host: { deliverInbound },
      service: service as never,
      poller: { poll } as never,
      lock: { acquire: vi.fn(), release: vi.fn() } as never,
      delay: vi.fn().mockResolvedValue(undefined),
    });

    await session.start(controller.signal);
    await session.done;
    expect(deliverInbound).toHaveBeenCalledTimes(2);
    expect(service.playText).toHaveBeenCalledTimes(1);
    expect(poll).toHaveBeenCalledTimes(2);
  });
});
