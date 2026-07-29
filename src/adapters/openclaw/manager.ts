import { normalizeAccount } from '../../core/config.js';
import {
  MiGateway,
  MiGatewayError,
  type MiDeviceTarget,
  type MiGatewayOptions,
} from '../../core/gateway.js';
import type {
  MiAccountConfig,
  MiDeviceHandle,
  MiDeviceStatus,
  MiHostAdapter,
  MiLogger,
} from '../../core/types.js';
import type { ResolvedMiAccount } from '../../config.js';

interface ManagedGateway {
  startAccount(account: MiAccountConfig, signal?: AbortSignal): Promise<MiDeviceStatus[]>;
  getDevice(target?: MiDeviceTarget): MiDeviceHandle;
  listStatus(): MiDeviceStatus[];
  wait(): Promise<void>;
  stop(target?: MiDeviceTarget): Promise<void>;
}

interface OpenClawManagerOptions {
  dataDir?: string;
  createGateway?: (
    host: MiHostAdapter,
    options: MiGatewayOptions & { accountId: string },
  ) => ManagedGateway;
}

export class OpenClawManager {
  private readonly gateways = new Map<string, ManagedGateway>();
  private readonly createGateway: NonNullable<OpenClawManagerOptions['createGateway']>;

  constructor(private readonly options: OpenClawManagerOptions = {}) {
    this.createGateway = options.createGateway ?? ((host, gatewayOptions) => (
      new MiGateway(host, gatewayOptions)
    ));
  }

  hasAccount(accountId: string): boolean {
    return this.gateways.has(accountId);
  }

  async startAccount(
    account: MiAccountConfig,
    host: MiHostAdapter,
    signal?: AbortSignal,
    logger?: MiLogger,
  ): Promise<MiDeviceStatus[]> {
    const active = this.gateways.get(account.accountId);
    if (active) return active.listStatus();

    const gateway = this.createGateway(host, {
      accountId: account.accountId,
      hostName: 'openclaw',
      dataDir: this.options.dataDir,
      logger,
    });
    this.gateways.set(account.accountId, gateway);
    try {
      return await gateway.startAccount(account, signal);
    } catch (error) {
      this.gateways.delete(account.accountId);
      throw error;
    }
  }

  async waitAccount(accountId: string): Promise<void> {
    await this.gateways.get(accountId)?.wait();
  }

  async stopAccount(accountId: string): Promise<void> {
    const gateway = this.gateways.get(accountId);
    if (!gateway) return;
    this.gateways.delete(accountId);
    await gateway.stop();
  }

  resolveDevice(target: MiDeviceTarget = {}): MiDeviceHandle {
    const candidates = [...this.gateways.entries()].flatMap(([accountId, gateway]) => (
      gateway.listStatus()
        .filter((status) => (
          (!target.accountId || status.accountId === target.accountId)
          && (!target.deviceId || status.deviceId === target.deviceId)
        ))
        .map((status) => ({ accountId, gateway, status }))
    ));

    if (candidates.length === 0) {
      throw new MiGatewayError('UNKNOWN_DEVICE', 'No matching active MiGPT device');
    }
    if (candidates.length > 1) {
      throw new MiGatewayError('AMBIGUOUS_DEVICE', 'Specify accountId and device');
    }
    const candidate = candidates[0];
    return candidate.gateway.getDevice({
      accountId: candidate.accountId,
      deviceId: candidate.status.deviceId,
    });
  }

  listStatus(): MiDeviceStatus[] {
    return [...this.gateways.values()].flatMap((gateway) => gateway.listStatus());
  }

  async playText(target: MiDeviceTarget, text: string): Promise<void> {
    await this.resolveDevice(target).playText(text);
  }

  async playAudio(target: MiDeviceTarget, url: string): Promise<void> {
    await this.resolveDevice(target).playAudio(url);
  }

  async getVolume(target: MiDeviceTarget): Promise<number | undefined> {
    return this.resolveDevice(target).getVolume();
  }

  async setVolume(target: MiDeviceTarget, volume: number): Promise<void> {
    await this.resolveDevice(target).setVolume(volume);
  }
}

export function toCoreAccount(account: ResolvedMiAccount): MiAccountConfig {
  return normalizeAccount(account.accountId, {
    ...account.config,
    enabled: account.enabled,
    devices: account.devices,
  });
}

export const openClawManager = new OpenClawManager();
