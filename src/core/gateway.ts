import { MiDeviceSession, type MiDeviceSessionOptions } from './device-session.js';
import type {
  MiAccountConfig,
  MiDeviceStatus,
  MiHostAdapter,
  MiLogger,
} from './types.js';

export interface MiDeviceTarget {
  accountId?: string;
  deviceId?: string;
}

export interface MiGatewayOptions {
  hostName: string;
  dataDir?: string;
  logger?: MiLogger;
  createSession?: (options: MiDeviceSessionOptions) => MiDeviceSession;
}

export type MiGatewayErrorCode =
  | 'AMBIGUOUS_DEVICE'
  | 'TARGET_REQUIRED'
  | 'DEVICE_EXISTS'
  | 'UNKNOWN_DEVICE';

export class MiGatewayError extends Error {
  constructor(readonly code: MiGatewayErrorCode, message: string) {
    super(message);
    this.name = 'MiGatewayError';
  }
}

export class MiGateway {
  private readonly sessions = new Map<string, MiDeviceSession>();
  private readonly createSession: (options: MiDeviceSessionOptions) => MiDeviceSession;

  constructor(
    private readonly host: MiHostAdapter,
    private readonly options: MiGatewayOptions,
  ) {
    this.createSession = options.createSession ?? ((sessionOptions) => (
      new MiDeviceSession(sessionOptions)
    ));
  }

  async startAccount(
    account: MiAccountConfig,
    signal?: AbortSignal,
  ): Promise<MiDeviceStatus[]> {
    if (!account.enabled) return [];
    const pending: MiDeviceSession[] = [];

    for (const deviceId of account.devices) {
      const key = deviceKey(account.accountId, deviceId);
      if (this.sessions.has(key)) {
        throw new MiGatewayError('DEVICE_EXISTS', `Device session ${key} already exists`);
      }
      const session = this.createSession({
        account,
        deviceId,
        host: this.host,
        hostName: this.options.hostName,
        dataDir: this.options.dataDir,
        logger: this.options.logger,
      });
      this.sessions.set(key, session);
      pending.push(session);
    }

    await Promise.allSettled(pending.map((session) => session.start(signal)));
    return pending.map((session) => session.getStatus());
  }

  getDevice(target: MiDeviceTarget = {}): MiDeviceSession {
    const matches = [...this.sessions.values()].filter((session) => (
      (!target.accountId || session.account.accountId === target.accountId)
      && (!target.deviceId || session.deviceId === target.deviceId)
    ));
    if (matches.length === 0) {
      throw new MiGatewayError('UNKNOWN_DEVICE', 'No matching MiGPT device');
    }
    if (matches.length > 1) {
      throw new MiGatewayError('TARGET_REQUIRED', 'More than one MiGPT device matches');
    }
    return matches[0];
  }

  listStatus(): MiDeviceStatus[] {
    return [...this.sessions.values()].map((session) => session.getStatus());
  }

  async wait(): Promise<void> {
    await Promise.all([...this.sessions.values()].map((session) => session.done));
  }

  playText(target: MiDeviceTarget, text: string): Promise<void> {
    return this.getDevice(target).playText(text);
  }

  playAudio(target: MiDeviceTarget, url: string): Promise<void> {
    return this.getDevice(target).playAudio(url);
  }

  getVolume(target: MiDeviceTarget): Promise<number | undefined> {
    return this.getDevice(target).getVolume();
  }

  setVolume(target: MiDeviceTarget, volume: number): Promise<void> {
    return this.getDevice(target).setVolume(volume);
  }

  async stop(target?: MiDeviceTarget): Promise<void> {
    if (target) {
      const session = this.getDevice(target);
      await session.stop();
      this.sessions.delete(deviceKey(session.account.accountId, session.deviceId));
      return;
    }
    const sessions = [...this.sessions.values()];
    await Promise.allSettled(sessions.map((session) => session.stop()));
    this.sessions.clear();
  }
}

function deviceKey(accountId: string, deviceId: string): string {
  return `${accountId}:${deviceId}`;
}
