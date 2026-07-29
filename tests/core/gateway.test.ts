import { describe, expect, it, vi } from 'vitest';
import { MiGateway, MiGatewayError } from '../../src/core/gateway.js';
import type { MiAccountConfig } from '../../src/core/types.js';

function account(): MiAccountConfig {
  return {
    accountId: 'main', enabled: true, userId: 'user', password: 'secret',
    devices: ['kitchen', 'bedroom'], speakerControl: 'mina', heartbeat: 250,
    timeout: 5000, streaming: true, textChunkLimit: 200, debug: false,
    announceOnStart: false, startupMessage: 'ready',
    acknowledgeOnReceive: false, receiveMessage: '收到',
  };
}

describe('MiGateway', () => {
  it('keeps device startup isolated and requires an unambiguous target', async () => {
    const started: string[] = [];
    const gateway = new MiGateway({ deliverInbound: vi.fn() }, {
      hostName: 'test',
      createSession: ({ account: config, deviceId }) => ({
        account: config,
        deviceId,
        start: vi.fn(async () => {
          started.push(deviceId);
          if (deviceId === 'kitchen') throw new Error('offline');
        }),
        stop: vi.fn(),
        playText: vi.fn(),
        playAudio: vi.fn(),
        getVolume: vi.fn(),
        setVolume: vi.fn(),
        getStatus: () => ({
          accountId: config.accountId,
          deviceId,
          deviceName: deviceId,
          state: deviceId === 'kitchen' ? 'error' : 'connected',
        }),
      }) as never,
    });

    const statuses = await gateway.startAccount(account());
    expect(started).toEqual(['kitchen', 'bedroom']);
    expect(statuses.map((status) => status.state)).toEqual(['error', 'connected']);
    expect(() => gateway.getDevice()).toThrowError(MiGatewayError);
    expect(gateway.getDevice({ deviceId: 'bedroom' }).deviceId).toBe('bedroom');
  });
});
