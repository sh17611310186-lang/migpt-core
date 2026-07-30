import { describe, expect, it } from 'vitest';
import { buildOpenClawInbound } from '../../../src/adapters/openclaw/inbound.js';

describe('OpenClaw inbound mapping', () => {
  it('uses a stable device session and a truthful ephemeral prompt', () => {
    const mapped = buildOpenClawInbound({
      id: 'stable-id',
      accountId: 'main',
      deviceId: 'kitchen',
      deviceName: '厨房音箱',
      text: '今天天气？',
      timestamp: 20,
    });

    expect(mapped.SessionKey).toBe('main:kitchen');
    expect(mapped.MessageSid).toBe('migpt:stable-id');
    expect(mapped.BodyForAgent).toContain('今天天气？');
    expect(mapped.BodyForAgent).not.toMatch(/已发送到|邮箱|微信/);
  });
});
