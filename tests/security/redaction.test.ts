import { describe, expect, it, vi } from 'vitest';
import { MiDeviceSession } from '../../src/core/device-session.js';
import { MiGateway } from '../../src/core/gateway.js';
import type { MiAccountConfig, MiLogger } from '../../src/core/types.js';
import { HermesWorkerRuntime } from '../../src/adapters/hermes/worker-runtime.js';

const secrets = [
  'password-sentinel',
  'passtoken-sentinel',
  'service-token-sentinel',
];

function account(): MiAccountConfig {
  return {
    accountId: 'main',
    enabled: true,
    userId: 'user',
    password: secrets[0],
    passToken: secrets[1],
    devices: ['kitchen'],
    speakerControl: 'mina',
    heartbeat: 250,
    timeout: 5000,
    streaming: true,
    textChunkLimit: 200,
    debug: false,
    announceOnStart: false,
    startupMessage: 'ready',
    acknowledgeOnReceive: false,
    receiveMessage: 'received',
  };
}

describe('credential redaction', () => {
  it('never emits configured secrets through logs or Worker errors', async () => {
    const logs: unknown[] = [];
    const events: unknown[] = [];
    const logger = Object.fromEntries(
      ['debug', 'info', 'warn', 'error'].map((level) => [
        level,
        (message: string, details?: Record<string, unknown>) => {
          logs.push({ level, message, details });
        },
      ]),
    ) as unknown as MiLogger;
    const gateway = new MiGateway({ deliverInbound: vi.fn() }, {
      hostName: 'security-test',
      logger,
      createSession: (options) => new MiDeviceSession({
        ...options,
        service: {
          init: vi.fn().mockRejectedValue(new Error(secrets.join(' '))),
        } as never,
        poller: { poll: vi.fn() } as never,
        lock: { acquire: vi.fn(), release: vi.fn() } as never,
      }),
    });
    const runtime = new HermesWorkerRuntime(gateway, (event) => events.push(event));

    await runtime.handle({
      version: 1,
      type: 'initialize',
      requestId: 'initialize',
      accounts: [account()],
    });
    const response = await runtime.handle({
      version: 1,
      type: 'start',
      requestId: 'start',
    });
    const output = JSON.stringify({ response, events, logs });

    for (const secret of secrets) expect(output).not.toContain(secret);
  });
});
