import { describe, expect, it } from 'vitest';
import { miGPTPlugin } from '../../../src/adapters/openclaw/channel.js';
import { resolveMiAccount } from '../../../src/adapters/openclaw/config.js';

describe('OpenClaw compatibility', () => {
  it('keeps the legacy channel id and account config path', () => {
    expect(miGPTPlugin.id).toBe('migpt');
    expect(miGPTPlugin.reload).toEqual({ configPrefixes: ['channels.migpt'] });
  });

  it('inherits every runtime setting for named accounts', () => {
    const account = resolveMiAccount({
      channels: {
        migpt: {
          enabled: true,
          userId: 'user',
          password: 'secret',
          devices: ['global'],
          heartbeat: 1800,
          streaming: false,
          textChunkLimit: 88,
          volume: 25,
          accounts: {
            home: { enabled: true, devices: ['kitchen'] },
          },
        },
      },
    } as never, 'home');

    expect(account.config).toMatchObject({
      heartbeat: 1800,
      streaming: false,
      textChunkLimit: 88,
      volume: 25,
    });
  });
});
