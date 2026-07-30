import { describe, expect, it, vi } from 'vitest';
import { OpenClawManager } from '../../../src/adapters/openclaw/manager.js';
import type { MiAccountConfig, MiDeviceStatus } from '../../../src/core/types.js';

function account(accountId: string, deviceId: string): MiAccountConfig {
  return {
    accountId, enabled: true, userId: 'user', password: 'secret',
    devices: [deviceId], speakerControl: 'mina', heartbeat: 250,
    timeout: 5000, streaming: true, textChunkLimit: 200, debug: false,
    announceOnStart: false, startupMessage: 'ready',
    acknowledgeOnReceive: false, receiveMessage: '收到',
  };
}

describe('OpenClawManager', () => {
  it('never resolves an outbound target across accounts', async () => {
    const played: string[] = [];
    const createGateway = vi.fn((_host, options: { accountId: string }) => {
      const status: MiDeviceStatus = {
        accountId: options.accountId,
        deviceId: 'speaker',
        deviceName: 'speaker',
        state: 'connected',
      };
      return {
        startAccount: vi.fn().mockResolvedValue([status]),
        listStatus: () => [status],
        getDevice: () => ({
          playText: async (text: string) => played.push(`${options.accountId}:${text}`),
        }),
        stop: vi.fn(),
        wait: vi.fn(),
      };
    });
    const manager = new OpenClawManager({ createGateway: createGateway as never });
    const host = { deliverInbound: vi.fn() };

    await manager.startAccount(account('home', 'speaker'), host);
    await manager.startAccount(account('office', 'speaker'), host);
    await manager.playText({ accountId: 'office', deviceId: 'speaker' }, '测试');

    expect(played).toEqual(['office:测试']);
    await expect(manager.playText({ deviceId: 'speaker' }, '错误')).rejects
      .toMatchObject({ code: 'TARGET_REQUIRED' });
  });
});
