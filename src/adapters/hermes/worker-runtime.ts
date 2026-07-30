import { randomUUID } from 'node:crypto';
import { validateAccount } from '../../core/config.js';
import type { MiDeviceTarget } from '../../core/gateway.js';
import type { MiAccountConfig, MiDeviceStatus, MiInboundMessage } from '../../core/types.js';
import {
  HERMES_PROTOCOL_VERSION,
  protocolError,
  validateHermesRequest,
  type HermesOutput,
  type ProtocolError,
} from './protocol.js';

export interface HermesGateway {
  startAccount(account: MiAccountConfig, signal?: AbortSignal): Promise<MiDeviceStatus[]>;
  playText(target: MiDeviceTarget, text: string): Promise<void>;
  playAudio(target: MiDeviceTarget, url: string): Promise<void>;
  getVolume(target: MiDeviceTarget): Promise<number | undefined>;
  setVolume(target: MiDeviceTarget, volume: number): Promise<void>;
  listStatus(): MiDeviceStatus[];
  stop(target?: MiDeviceTarget): Promise<void>;
}

export class HermesWorkerRuntime {
  private accounts?: MiAccountConfig[];
  private stopped = false;

  constructor(
    private readonly gateway: HermesGateway,
    private readonly emit: (output: HermesOutput) => void = () => undefined,
  ) {}

  async handle(input: unknown): Promise<HermesOutput> {
    const validation = validateHermesRequest(input);
    if (!validation.ok) {
      return protocolError(validation.requestId, validation.error);
    }
    const request = validation.value;

    try {
      switch (request.type) {
        case 'initialize': {
          const errors = request.accounts.flatMap(validateAccount);
          if (errors.length > 0) {
            return protocolError(request.requestId, {
              code: 'INVALID_CONFIG',
              message: errors.join('; '),
              retryable: false,
            });
          }
          this.accounts = request.accounts;
          return {
            version: HERMES_PROTOCOL_VERSION,
            type: 'ready',
            requestId: request.requestId,
            capabilities: [
              'play_text',
              'play_audio',
              'get_volume',
              'set_volume',
              'get_status',
            ],
          };
        }
        case 'start': {
          if (!this.accounts) {
            return protocolError(request.requestId, {
              code: 'NOT_INITIALIZED',
              message: 'Worker must be initialized before start',
              retryable: false,
            });
          }
          const settled = await Promise.allSettled(
            this.accounts.map((account) => this.gateway.startAccount(account)),
          );
          const statuses = settled.flatMap((result) => (
            result.status === 'fulfilled' ? result.value : []
          ));
          const failed = settled.some((result) => result.status === 'rejected')
            || (
              statuses.some((status) => status.state === 'error')
              && !statuses.some((status) => status.state === 'connected')
            );
          if (failed) {
            return protocolError(request.requestId, {
              code: 'START_FAILED',
              message: 'One or more MiGPT accounts failed to start',
              retryable: true,
            });
          }
          for (const status of this.gateway.listStatus()) this.emitStatus(status);
          return response(request.requestId, { devices: this.gateway.listStatus() });
        }
        case 'play_text':
          await this.gateway.playText(target(request), request.text);
          return response(request.requestId);
        case 'play_audio':
          await this.gateway.playAudio(target(request), request.url);
          return response(request.requestId);
        case 'get_volume':
          return response(request.requestId, {
            volume: await this.gateway.getVolume(target(request)),
          });
        case 'set_volume':
          await this.gateway.setVolume(target(request), request.volume);
          return response(request.requestId);
        case 'get_status': {
          const devices = this.gateway.listStatus().filter((status) => (
            (!request.accountId || status.accountId === request.accountId)
            && (!request.deviceId || status.deviceId === request.deviceId)
          ));
          return response(request.requestId, { devices });
        }
        case 'shutdown':
          await this.shutdown();
          return response(request.requestId);
      }
    } catch (error) {
      return protocolError(request.requestId, publicError(error));
    }
  }

  async deliverInbound(message: MiInboundMessage): Promise<void> {
    this.emit({
      version: HERMES_PROTOCOL_VERSION,
      type: 'inbound_message',
      eventId: randomUUID(),
      message,
    });
  }

  emitStatus(status: MiDeviceStatus): void {
    this.emit({
      version: HERMES_PROTOCOL_VERSION,
      type: 'status_changed',
      eventId: randomUUID(),
      status,
    });
  }

  async shutdown(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    await this.gateway.stop();
  }
}

function target(request: { accountId: string; deviceId: string }): MiDeviceTarget {
  return { accountId: request.accountId, deviceId: request.deviceId };
}

function response(
  requestId: string,
  result?: unknown,
): Extract<HermesOutput, { type: 'response' }> {
  return {
    version: HERMES_PROTOCOL_VERSION,
    type: 'response',
    requestId,
    ...(result === undefined ? {} : { result }),
  };
}

const PUBLIC_ERRORS = new Map([
  ['AMBIGUOUS_DEVICE', 'More than one MiGPT device matches'],
  ['TARGET_REQUIRED', 'Specify the MiGPT account and device'],
  ['DEVICE_IN_USE', 'The MiGPT device is already in use by another host'],
  ['UNKNOWN_DEVICE', 'No matching MiGPT device'],
]);

function publicError(error: unknown): ProtocolError {
  const code = error instanceof Error && 'code' in error
    ? String(error.code)
    : '';
  const publicMessage = PUBLIC_ERRORS.get(code);
  if (publicMessage) {
    return { code, message: publicMessage, retryable: false };
  }
  if (error instanceof RangeError) {
    return {
      code: 'INVALID_ARGUMENT',
      message: 'The request argument is invalid',
      retryable: false,
    };
  }
  return {
    code: 'REQUEST_FAILED',
    message: 'MiGPT Worker request failed',
    retryable: true,
  };
}
