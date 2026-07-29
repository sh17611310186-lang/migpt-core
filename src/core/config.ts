import type { MiAccountConfig, MiAccountInput } from './types.js';

const SECRET_KEYS = new Set([
  'password',
  'passtoken',
  'servicetoken',
  'ssecurity',
  'nonce',
  'userid',
  'authorization',
  'cookie',
  'apikey',
  'api_key',
  'token',
]);

const DEFAULT_STARTUP_MESSAGE = 'MiGPT 已上线，随时为您服务';
const DEFAULT_RECEIVE_MESSAGE = '收到，处理中';

function valueFrom<T>(
  overrides: T | undefined,
  globalValue: T | undefined,
  fallback: T,
): T {
  return overrides ?? globalValue ?? fallback;
}

export function normalizeAccount(
  accountId: string,
  globalConfig: MiAccountInput,
  overrides: MiAccountInput = {},
): MiAccountConfig {
  const devices = valueFrom(overrides.devices, globalConfig.devices, []);

  return {
    accountId,
    enabled: valueFrom(overrides.enabled, globalConfig.enabled, false),
    name: overrides.name ?? globalConfig.name,
    userId: overrides.userId ?? globalConfig.userId,
    password: overrides.password ?? globalConfig.password,
    passToken: overrides.passToken ?? globalConfig.passToken,
    devices: devices.map((device) => device.trim()).filter(Boolean),
    speakerControl: valueFrom(
      overrides.speakerControl,
      globalConfig.speakerControl,
      'mina',
    ),
    heartbeat: valueFrom(overrides.heartbeat, globalConfig.heartbeat, 1000),
    timeout: valueFrom(overrides.timeout, globalConfig.timeout, 5000),
    streaming: valueFrom(overrides.streaming, globalConfig.streaming, true),
    textChunkLimit: valueFrom(
      overrides.textChunkLimit,
      globalConfig.textChunkLimit,
      200,
    ),
    volume: overrides.volume ?? globalConfig.volume,
    debug: valueFrom(overrides.debug, globalConfig.debug, false),
    systemPrompt: overrides.systemPrompt ?? globalConfig.systemPrompt,
    announceOnStart: valueFrom(
      overrides.announceOnStart,
      globalConfig.announceOnStart,
      false,
    ),
    startupMessage: valueFrom(
      overrides.startupMessage,
      globalConfig.startupMessage,
      DEFAULT_STARTUP_MESSAGE,
    ),
    acknowledgeOnReceive: valueFrom(
      overrides.acknowledgeOnReceive,
      globalConfig.acknowledgeOnReceive,
      false,
    ),
    receiveMessage: valueFrom(
      overrides.receiveMessage,
      globalConfig.receiveMessage,
      DEFAULT_RECEIVE_MESSAGE,
    ),
  };
}

export function validateAccount(config: MiAccountConfig): string[] {
  const prefix = `accounts.${config.accountId}`;
  const errors: string[] = [];

  if (!config.userId?.trim()) {
    errors.push(`${prefix}.userId is required`);
  }
  if (!config.password && !config.passToken) {
    errors.push(`${prefix}.password or passToken is required`);
  }
  if (config.devices.length === 0) {
    errors.push(`${prefix}.devices must contain at least one device`);
  }
  if (config.heartbeat < 250 || config.heartbeat > 60_000) {
    errors.push(`${prefix}.heartbeat must be between 250 and 60000`);
  }
  if (config.timeout < 1000 || config.timeout > 120_000) {
    errors.push(`${prefix}.timeout must be between 1000 and 120000`);
  }
  if (config.textChunkLimit < 20 || config.textChunkLimit > 1000) {
    errors.push(`${prefix}.textChunkLimit must be between 20 and 1000`);
  }
  if (
    config.volume !== undefined
    && (!Number.isInteger(config.volume) || config.volume < 6 || config.volume > 100)
  ) {
    errors.push(`${prefix}.volume must be an integer between 6 and 100`);
  }

  return errors;
}

export function redactSecrets<T>(value: T): T {
  return redactValue(value) as T;
}

export function publicFailureCode(error: unknown): string {
  if (error instanceof Error && 'code' in error) {
    const code = String(error.code);
    if (/^[A-Z][A-Z0-9_]{1,63}$/.test(code)) return code;
  }
  if (error instanceof RangeError) return 'INVALID_ARGUMENT';
  if (error instanceof DOMException && error.name === 'AbortError') {
    return 'ABORTED';
  }
  return 'REQUEST_FAILED';
}

function redactValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(redactValue);
  }
  if (!value || typeof value !== 'object') {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, nested]) => [
      key,
      SECRET_KEYS.has(key.toLowerCase()) ? '[REDACTED]' : redactValue(nested),
    ]),
  );
}
