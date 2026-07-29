import { describe, expect, it, vi } from 'vitest';
import { MiGateway } from '../../src/core/gateway.js';
import type { MiAccountConfig, MiHostAdapter } from '../../src/core/types.js';

function account(): MiAccountConfig {
  return {
    accountId: 'home', enabled: true, userId: 'user', password: 'secret',
    devices: ['kitchen', 'bedroom'], speakerControl: 'mina', heartbeat: 250,
    timeout: 5000, streaming: true, textChunkLimit: 200, debug: false,
    announceOnStart: false, startupMessage: 'ready',
    acknowledgeOnReceive: false, receiveMessage: 'received',
  };
}

describe('dual-device routing', () => {
  it('routes simultaneous conversations to their originating speakers', async () => {
    const played = new Map<string, string[]>();
    let gateway: MiGateway;
    const host: MiHostAdapter = {
      deliverInbound: async (message) => {
        await gateway.playText(
          { accountId: message.accountId, deviceId: message.deviceId },
          `${message.deviceName}回复`,
        );
      },
    };
    gateway = new MiGateway(host, {
      hostName: 'integration-test',
      createSession: ({ account: config, deviceId, host: adapter }) => ({
        account: config,
        deviceId,
        done: Promise.resolve(),
        start: vi.fn(async () => adapter.deliverInbound({
          id: `message-${deviceId}`,
          accountId: config.accountId,
          deviceId,
          deviceName: deviceId,
          text: `打开${deviceId}会话`,
          timestamp: Date.now(),
        })),
        stop: vi.fn(),
        playText: vi.fn(async (text: string) => {
          played.set(deviceId, [...(played.get(deviceId) ?? []), text]);
        }),
        playAudio: vi.fn(),
        getVolume: vi.fn(),
        setVolume: vi.fn(),
        getStatus: () => ({
          accountId: config.accountId,
          deviceId,
          deviceName: deviceId,
          state: 'connected',
        }),
      }) as never,
    });

    await gateway.startAccount(account());

    expect(played.get('kitchen')).toEqual(['kitchen回复']);
    expect(played.get('bedroom')).toEqual(['bedroom回复']);
  });
});
