import type { MiAccountConfig } from './types.js';
import { getMiService } from '../integrations/xiaomi/common.js';
import type { MiNA } from '../integrations/xiaomi/mina.js';
import type { MIoT } from '../integrations/xiaomi/miot.js';

export interface MiServiceFactoryOptions {
  service: 'mina' | 'miot';
  userId?: string;
  password?: string;
  passToken?: string;
  did?: string;
  timeout?: number;
  cacheKey: string;
  relogin?: boolean;
}

export type MiServiceFactory = (
  options: MiServiceFactoryOptions,
) => Promise<MiNA | MIoT | undefined>;

export interface MiListedDevice {
  did: string;
  name: string;
  model?: string;
}

export class MiServiceClient {
  private mina?: MiNA;
  private miot?: MIoT;
  private initialization?: Promise<void>;
  private initializedDevice?: string;
  private speakerControl: 'mina' | 'miot' = 'mina';

  constructor(private readonly factory: MiServiceFactory = getMiService) {}

  get deviceId(): string | undefined {
    return this.initializedDevice;
  }

  async init(config: MiAccountConfig, deviceId: string): Promise<void> {
    if (this.initializedDevice && this.initializedDevice !== deviceId) {
      throw new Error(
        `MiServiceClient is already initialized for ${this.initializedDevice}`,
      );
    }
    if (this.initialization) return this.initialization;

    this.initializedDevice = deviceId;
    this.speakerControl = config.speakerControl;
    this.initialization = this.initializeServices(config, deviceId);

    try {
      await this.initialization;
    } catch (error) {
      this.initialization = undefined;
      this.initializedDevice = undefined;
      this.mina = undefined;
      this.miot = undefined;
      throw error;
    }
  }

  async listDevices(config: MiAccountConfig): Promise<MiListedDevice[]> {
    const service = await this.factory(this.factoryOptions(config, undefined, 'mina'));
    if (!service || !isMiNA(service)) return [];

    const devices = await service.getDevices();
    return (devices ?? []).map((device: any) => ({
      did: device.miotDID || device.deviceID || device.name || device.alias,
      name: device.alias || device.name || device.deviceID,
      model: device.model,
    }));
  }

  async getConversations(options?: {
    limit?: number;
    timestamp?: number;
  }) {
    return this.requireMiNA().getConversations(options);
  }

  async playText(text: string): Promise<void> {
    if (!text.trim()) throw new Error('Text is required');

    const success = this.speakerControl === 'miot'
      ? await this.requireMIoT().doAction(5, 1, [text])
      : await this.requireMiNA().play({ text });
    if (!success) throw new Error('Text playback failed');
  }

  async playAudio(rawUrl: string): Promise<void> {
    if (rawUrl.length > 4096) throw new Error('Audio URL is too long');
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      throw new Error('Only HTTP(S) audio URLs are supported');
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error('Only HTTP(S) audio URLs are supported');
    }

    const success = await this.requireMiNA().play({ url: url.toString() });
    if (!success) throw new Error('Audio playback failed');
  }

  async getVolume(): Promise<number | undefined> {
    return this.requireMiNA().getVolume();
  }

  async setVolume(volume: number): Promise<void> {
    if (!Number.isInteger(volume) || volume < 6 || volume > 100) {
      throw new RangeError('Volume must be an integer between 6 and 100');
    }
    if (!await this.requireMiNA().setVolume(volume)) {
      throw new Error('Failed to set volume');
    }
  }

  async pause(): Promise<void> {
    if (!await this.requireMiNA().pause()) throw new Error('Pause failed');
  }

  async stop(): Promise<void> {
    if (!await this.requireMiNA().stop()) throw new Error('Stop failed');
  }

  private async initializeServices(
    config: MiAccountConfig,
    deviceId: string,
  ): Promise<void> {
    const mina = await this.factory(this.factoryOptions(config, deviceId, 'mina'));
    if (!mina || !isMiNA(mina)) {
      throw new Error(`Failed to initialize MiNA for ${deviceId}`);
    }
    this.mina = mina;

    const miot = await this.factory(this.factoryOptions(config, deviceId, 'miot'));
    if (miot && isMIoT(miot)) this.miot = miot;
    if (config.speakerControl === 'miot' && !this.miot) {
      throw new Error(`Failed to initialize MIoT for ${deviceId}`);
    }
  }

  private factoryOptions(
    config: MiAccountConfig,
    did: string | undefined,
    service: 'mina' | 'miot',
  ): MiServiceFactoryOptions {
    return {
      service,
      userId: config.userId,
      password: config.password,
      passToken: config.passToken,
      did,
      timeout: config.timeout,
      cacheKey: `${config.accountId}:${did ?? 'discovery'}`,
    };
  }

  private requireMiNA(): MiNA {
    if (!this.mina) throw new Error('MiNA service is not initialized');
    return this.mina;
  }

  private requireMIoT(): MIoT {
    if (!this.miot) throw new Error('MIoT service is not initialized');
    return this.miot;
  }
}

function isMiNA(service: MiNA | MIoT): service is MiNA {
  return 'play' in service;
}

function isMIoT(service: MiNA | MIoT): service is MIoT {
  return 'doAction' in service;
}
