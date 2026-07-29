import type { MiAccountConfig, MiDeviceStatus, MiInboundMessage } from '../core/types.js';

export const HERMES_PROTOCOL_VERSION = 1 as const;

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
  const requestId = nonEmptyString(input.requestId) ?? 'unknown';
  if (input.version !== HERMES_PROTOCOL_VERSION) {
    return invalid(
      requestId,
      'UNSUPPORTED_VERSION',
      `Protocol version ${HERMES_PROTOCOL_VERSION} is required`,
    );
  }
  if (!nonEmptyString(input.requestId)) {
    return invalid('unknown', 'INVALID_REQUEST', 'requestId is required');
  }
  if (!nonEmptyString(input.type)) {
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
        (input.accountId !== undefined && !nonEmptyString(input.accountId))
        || (input.deviceId !== undefined && !nonEmptyString(input.deviceId))
      ) {
        return invalid(requestId, 'INVALID_ARGUMENT', 'status target is invalid');
      }
      return valid(input as unknown as HermesRequest);
    case 'play_text': {
      const targetError = validateTarget(input, requestId);
      if (targetError) return targetError;
      if (!nonEmptyString(input.text)) {
        return invalid(requestId, 'INVALID_ARGUMENT', 'text is required');
      }
      return valid(input as unknown as HermesRequest);
    }
    case 'play_audio': {
      const targetError = validateTarget(input, requestId);
      if (targetError) return targetError;
      if (!nonEmptyString(input.url)) {
        return invalid(requestId, 'INVALID_ARGUMENT', 'url is required');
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
  if (!nonEmptyString(input.accountId) || !nonEmptyString(input.deviceId)) {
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
    nonEmptyString(value.accountId)
    && typeof value.enabled === 'boolean'
    && Array.isArray(value.devices)
    && value.devices.length > 0
    && value.devices.every((device) => nonEmptyString(device))
    && ['mina', 'miot'].includes(String(value.speakerControl))
    && finiteNumber(value.heartbeat)
    && finiteNumber(value.timeout)
    && typeof value.streaming === 'boolean'
    && Number.isInteger(value.textChunkLimit)
    && typeof value.debug === 'boolean'
    && typeof value.announceOnStart === 'boolean'
    && typeof value.startupMessage === 'string'
    && typeof value.acknowledgeOnReceive === 'boolean'
    && typeof value.receiveMessage === 'string'
    && (value.volume === undefined || finiteNumber(value.volume)),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}
