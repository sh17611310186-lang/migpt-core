import { describe, expect, it } from 'vitest';
import {
  normalizeAccount,
  redactSecrets,
  validateAccount,
} from '../../src/core/config.js';

describe('normalizeAccount', () => {
  it('inherits global settings and applies account overrides', () => {
    const result = normalizeAccount(
      'kitchen',
      {
        enabled: true,
        userId: '123',
        password: 'secret',
        devices: ['全局音箱'],
        heartbeat: 1500,
        systemPrompt: '只说结论',
        acknowledgeOnReceive: true,
        receiveMessage: '全局收到',
      },
      {
        devices: ['厨房音箱'],
        receiveMessage: '厨房收到',
      },
    );

    expect(result).toMatchObject({
      accountId: 'kitchen',
      enabled: true,
      userId: '123',
      devices: ['厨房音箱'],
      heartbeat: 1500,
      systemPrompt: '只说结论',
      acknowledgeOnReceive: true,
      receiveMessage: '厨房收到',
      speakerControl: 'mina',
      textChunkLimit: 200,
    });
    expect(validateAccount(result)).toEqual([]);
  });

  it('reports exact paths for invalid account fields', () => {
    const account = normalizeAccount('main', {}, { heartbeat: 100 });

    expect(validateAccount(account)).toEqual([
      'accounts.main.userId is required',
      'accounts.main.password or passToken is required',
      'accounts.main.devices must contain at least one device',
      'accounts.main.heartbeat must be between 250 and 60000',
    ]);
  });

  it('redacts secrets recursively without mutating input', () => {
    const input = {
      userId: '123',
      password: 'password-sentinel',
      nested: {
        passToken: 'pass-sentinel',
        serviceToken: 'service-sentinel',
        Authorization: 'Bearer auth-sentinel',
      },
    };

    expect(redactSecrets(input)).toEqual({
      userId: '[REDACTED]',
      password: '[REDACTED]',
      nested: {
        passToken: '[REDACTED]',
        serviceToken: '[REDACTED]',
        Authorization: '[REDACTED]',
      },
    });
    expect(input.password).toBe('password-sentinel');
  });
});
