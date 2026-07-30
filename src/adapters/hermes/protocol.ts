import type { MiAccountConfig, MiDeviceStatus, MiInboundMessage } from '../../core/types.js';

export const HERMES_PROTOCOL_VERSION = 1 as const;
const MAX_IDENTIFIER_LENGTH = 512;
const MAX_TEXT_LENGTH = 100_000;
const MAX_URL_LENGTH = 4096;
const MAX_PROMPT_LENGTH = 20_000;
const MAX_CREDENTIAL_LENGTH = 8192;
const MAX_DEVICES = 100;

interface BaseRequest {
  version: 1;
  requestId: string;
}

export type HermesRequest =
  | (BaseRequest & { type: 'initialize'; accounts: MiAccountConfig[] })
  | (BaseRequest & { type: 'start' })
  | (BaseRequest & DeviceTarget & { type: 'play_text'; text: string })
  | (BaseRequest & DeviceTarget & { type: 'play_audio'; url: string })
  | (BaseRequest & DeviceTarget & { type: 'get_volume' })
  | (BaseRequest & DeviceTarget & { type: 'set_volume'; volume: number })
  | (BaseRequest & Partial<DeviceTarget> & { type: 'get_status' })
  | (BaseRequest & { type: 'shutdown' });

export interface DeviceTarget {
  accountId: string;
  deviceId: string;
}

export interface ProtocolError {
  code: string;
  message: string;
  retryable: boolean;
}

export type HermesOutput =
  | {
      version: 1;
      type: 'ready';
      requestId: string;
      capabilities: string[];
    }
  | {
      version: 1;
      type: 'response';
      requestId: string;
      result?: unknown;
    }
  | {
      version: 1;
      type: 'error';
      requestId: string;
      error: ProtocolError;
    }
  | {
      version: 1;
      type: 'inbound_message';
      eventId: string;
      message: MiInboundMessage;
    }
  | {
      version: 1;
      type: 'status_changed';
      eventId: string;
      status: MiDeviceStatus;
    };

export type RequestValidation =
  | { ok: true; value: HermesRequest }
  | { ok: false; requestId: string; error: ProtocolError };

export function validateHermesRequest(input: unknown): RequestValidation {
  if (!isRecord(input)) {
    return invalid('unknown', 'INVALID_REQUEST', 'Request must be a JSON object');
  }
  const requestId = boundedString(input.requestId, MAX_IDENTIFIER_LENGTH) ?? 'unknown';
  if (input.version !== HERMES_PROTOCOL_VERSION) {
    return invalid(
      requestId,
      'UNSUPPORTED_VERSION',
      `Protocol version ${HERMES_PROTOCOL_VERSION} is required`,
    );
  }
  if (!boundedString(input.requestId, MAX_IDENTIFIER_LENGTH)) {
    return invalid('unknown', 'INVALID_REQUEST', 'requestId is required');
  }
  if (!boundedString(input.type, 64)) {
    return invalid(requestId, 'INVALID_REQUEST', 'type is required');
  }

  switch (input.type) {
    case 'initialize':
      if (!Array.isArray(input.accounts) || !input.accounts.every(isAccountConfig)) {
        return invalid(requestId, 'INVALID_ARGUMENT', 'accounts must contain valid account configs');
      }
      return valid(input as unknown as HermesRequest);
    case 'start':
    case 'shutdown':
      return valid(input as unknown as HermesRequest);
    case 'get_status':
      if (
        (input.accountId !== undefined && !boundedString(input.accountId, MAX_IDENTIFIER_LENGTH))
        || (input.deviceId !== undefined && !boundedString(input.deviceId, MAX_IDENTIFIER_LENGTH))
      ) {
        return invalid(requestId, 'INVALID_ARGUMENT', 'status target is invalid');
      }
      return valid(input as unknown as HermesRequest);
    case 'play_text': {
      const targetError = validateTarget(input, requestId);
      if (targetError) return targetError;
      if (!boundedString(input.text, MAX_TEXT_LENGTH)) {
        return invalid(requestId, 'INVALID_ARGUMENT', 'text is invalid or too long');
      }
      return valid(input as unknown as HermesRequest);
    }
    case 'play_audio': {
      const targetError = validateTarget(input, requestId);
      if (targetError) return targetError;
      if (!boundedString(input.url, MAX_URL_LENGTH)) {
        return invalid(requestId, 'INVALID_ARGUMENT', 'url is invalid or too long');
      }
      return valid(input as unknown as HermesRequest);
    }
    case 'get_volume': {
      const targetError = validateTarget(input, requestId);
      return targetError ?? valid(input as unknown as HermesRequest);
    }
    case 'set_volume': {
      const targetError = validateTarget(input, requestId);
      if (targetError) return targetError;
      if (!Number.isInteger(input.volume) || (input.volume as number) < 6 || (input.volume as number) > 100) {
        return invalid(requestId, 'INVALID_ARGUMENT', 'volume must be an integer between 6 and 100');
      }
      return valid(input as unknown as HermesRequest);
    }
    default:
      return invalid(requestId, 'UNKNOWN_REQUEST', 'Unknown request type');
  }
}

export function protocolError(
  requestId: string,
  error: ProtocolError,
): Extract<HermesOutput, { type: 'error' }> {
  return {
    version: HERMES_PROTOCOL_VERSION,
    type: 'error',
    requestId,
    error,
  };
}

function validateTarget(
  input: Record<string, unknown>,
  requestId: string,
): Extract<RequestValidation, { ok: false }> | undefined {
  if (
    !boundedString(input.accountId, MAX_IDENTIFIER_LENGTH)
    || !boundedString(input.deviceId, MAX_IDENTIFIER_LENGTH)
  ) {
    return invalid(requestId, 'INVALID_ARGUMENT', 'accountId and deviceId are required');
  }
  return undefined;
}

function valid(value: HermesRequest): RequestValidation {
  return { ok: true, value };
}

function invalid(
  requestId: string,
  code: string,
  message: string,
  retryable = false,
): Extract<RequestValidation, { ok: false }> {
  return { ok: false, requestId, error: { code, message, retryable } };
}

function isAccountConfig(value: unknown): value is MiAccountConfig {
  if (!isRecord(value)) return false;
  return Boolean(
    boundedString(value.accountId, MAX_IDENTIFIER_LENGTH)
    && typeof value.enabled === 'boolean'
    && Array.isArray(value.devices)
    && value.devices.length > 0
    && value.devices.length <= MAX_DEVICES
    && value.devices.every((device) => boundedString(device, MAX_IDENTIFIER_LENGTH))
    && optionalString(value.name, MAX_IDENTIFIER_LENGTH)
    && optionalString(value.userId, MAX_CREDENTIAL_LENGTH)
    && optionalString(value.password, MAX_CREDENTIAL_LENGTH)
    && optionalString(value.passToken, MAX_CREDENTIAL_LENGTH)
    && ['mina', 'miot'].includes(String(value.speakerControl))
    && finiteNumber(value.heartbeat)
    && finiteNumber(value.timeout)
    && typeof value.streaming === 'boolean'
    && Number.isInteger(value.textChunkLimit)
    && typeof value.debug === 'boolean'
    && typeof value.announceOnStart === 'boolean'
    && boundedString(value.startupMessage, MAX_TEXT_LENGTH)
    && typeof value.acknowledgeOnReceive === 'boolean'
    && boundedString(value.receiveMessage, MAX_TEXT_LENGTH)
    && optionalString(value.systemPrompt, MAX_PROMPT_LENGTH)
    && (value.volume === undefined || finiteNumber(value.volume)),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function boundedString(value: unknown, maxLength: number): string | undefined {
  const result = nonEmptyString(value);
  return result && result.length <= maxLength ? result : undefined;
}

function optionalString(value: unknown, maxLength: number): boolean {
  return value === undefined || Boolean(boundedString(value, maxLength));
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}
