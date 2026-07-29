import { describe, expect, it, vi } from 'vitest';
import { normalizeAccount } from '../../src/core/config.js';
import {
  MiServiceClient,
  type MiServiceFactory,
} from '../../src/core/service-client.js';

function createFactory(created: string[]): MiServiceFactory {
  return async ({ service, did }) => {
    created.push(`${service}:${did}`);
    if (service === 'miot') {
      return {
        doAction: vi.fn().mockResolvedValue(true),
      } as never;
    }
    return {
      play: vi.fn().mockResolvedValue(true),
      getDevices: vi.fn().mockResolvedValue([]),
      getVolume: vi.fn().mockResolvedValue(30),
      setVolume: vi.fn().mockResolvedValue(true),
      pause: vi.fn().mockResolvedValue(true),
      stop: vi.fn().mockResolvedValue(true),
    } as never;
  };
}

function account(device: string, speakerControl: 'mina' | 'miot' = 'mina') {
  return normalizeAccount('main', {
    enabled: true,
    userId: '123',
    password: 'secret',
    devices: [device],
    speakerControl,
  });
}

describe('MiServiceClient', () => {
  it('initializes two devices without sharing state', async () => {
    const created: string[] = [];
    const factory = createFactory(created);
    const kitchen = new MiServiceClient(factory);
    const bedroom = new MiServiceClient(factory);

    await kitchen.init(account('厨房音箱'), '厨房音箱');
    await bedroom.init(account('卧室音箱'), '卧室音箱');

    expect(kitchen.deviceId).toBe('厨房音箱');
    expect(bedroom.deviceId).toBe('卧室音箱');
    expect(created).toEqual([
      'mina:厨房音箱',
      'miot:厨房音箱',
      'mina:卧室音箱',
      'miot:卧室音箱',
    ]);
  });

  it('uses the configured service for text and MiNA for audio URLs', async () => {
    const factory = createFactory([]);
    const client = new MiServiceClient(factory);
    await client.init(account('厨房音箱', 'miot'), '厨房音箱');

    await expect(client.playText('你好')).resolves.toBeUndefined();
    await expect(client.playAudio('https://example.com/audio.mp3')).resolves.toBeUndefined();
    await expect(client.playAudio('file:///tmp/audio.mp3')).rejects.toThrow(
      'Only HTTP(S) audio URLs are supported',
    );
    await expect(client.playAudio(`https://example.com/${'x'.repeat(4096)}`))
      .rejects.toThrow('Audio URL is too long');
  });

  it('rejects invalid volume before calling the device', async () => {
    const client = new MiServiceClient(createFactory([]));
    await client.init(account('厨房音箱'), '厨房音箱');

    await expect(client.setVolume(5)).rejects.toThrow(
      'Volume must be an integer between 6 and 100',
    );
  });

  it('rejects reinitialization for another device', async () => {
    const client = new MiServiceClient(createFactory([]));
    await client.init(account('厨房音箱'), '厨房音箱');

    await expect(client.init(account('卧室音箱'), '卧室音箱')).rejects.toThrow(
      'already initialized for 厨房音箱',
    );
  });
});
