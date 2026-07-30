import { describe, expect, it } from 'vitest';
import { validateHermesRequest } from '../../../src/adapters/hermes/protocol.js';

describe('Hermes Worker protocol', () => {
  it('rejects missing request IDs and invalid volume', () => {
    expect(validateHermesRequest({ version: 1, type: 'get_status' })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_REQUEST' },
    });
    expect(validateHermesRequest({
      version: 1,
      type: 'set_volume',
      requestId: 'r1',
      accountId: 'main',
      deviceId: 'kitchen',
      volume: 101,
    })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_ARGUMENT' },
    });
  });

  it('rejects unknown commands without copying request data into the error', () => {
    const result = validateHermesRequest({
      version: 1,
      type: 'unknown',
      requestId: 'r2',
      password: 'password-sentinel',
    });
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'UNKNOWN_REQUEST' },
    });
    expect(JSON.stringify(result)).not.toContain('password-sentinel');
  });

  it('rejects oversized content and invalid credential types', () => {
    expect(validateHermesRequest({
      version: 1,
      type: 'play_text',
      requestId: 'r3',
      accountId: 'main',
      deviceId: 'kitchen',
      text: 'x'.repeat(100_001),
    })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_ARGUMENT' },
    });

    expect(validateHermesRequest({
      version: 1,
      type: 'initialize',
      requestId: 'r4',
      accounts: [{
        accountId: 'main', enabled: true, userId: 123, password: 'secret',
        devices: ['kitchen'], speakerControl: 'mina', heartbeat: 1000,
        timeout: 5000, streaming: true, textChunkLimit: 200, debug: false,
        announceOnStart: false, startupMessage: 'ready',
        acknowledgeOnReceive: false, receiveMessage: 'received',
      }],
    })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_ARGUMENT' },
    });
  });
});
