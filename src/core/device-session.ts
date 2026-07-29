import { DeviceLock } from './device-lock.js';
import { publicFailureCode } from './config.js';
import { MiMessagePoller } from './message-poller.js';
import { abortableDelay, retryDelay } from './retry.js';
import { MiServiceClient } from './service-client.js';
import { chunkSpeech, sanitizeSpeech } from './speech.js';
import type {
  MiAccountConfig,
  MiDeviceStatus,
  MiHostAdapter,
  MiInboundMessage,
  MiLogger,
} from './types.js';

export interface MiDeviceSessionOptions {
  account: MiAccountConfig;
  deviceId: string;
  host: MiHostAdapter;
  hostName?: string;
  dataDir?: string;
  service?: MiServiceClient;
  poller?: MiMessagePoller;
  lock?: DeviceLock;
  logger?: MiLogger;
  delay?: typeof abortableDelay;
}

const silentLogger: MiLogger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
};

export class MiDeviceSession {
  readonly account: MiAccountConfig;
  readonly deviceId: string;
  readonly deviceName: string;
  done: Promise<void> = Promise.resolve();

  private readonly host: MiHostAdapter;
  private readonly service: MiServiceClient;
  private readonly poller: MiMessagePoller;
  private readonly lock: DeviceLock;
  private readonly logger: MiLogger;
  private readonly delay: typeof abortableDelay;
  private controller?: AbortController;
  private playbackTail: Promise<void> = Promise.resolve();
  private readonly pendingInbound: Array<{
    message: MiInboundMessage;
    acknowledged: boolean;
  }> = [];
  private status: MiDeviceStatus;

  constructor(options: MiDeviceSessionOptions) {
    this.account = options.account;
    this.deviceId = options.deviceId;
    this.deviceName = options.deviceId;
    this.host = options.host;
    this.service = options.service ?? new MiServiceClient();
    this.poller = options.poller ?? new MiMessagePoller(
      options.account.accountId,
      options.deviceId,
      this.deviceName,
      this.service,
    );
    this.lock = options.lock ?? new DeviceLock({
      accountId: options.account.accountId,
      accountKey: options.account.userId,
      deviceId: options.deviceId,
      host: options.hostName ?? 'unknown',
      dataDir: options.dataDir,
    });
    this.logger = options.logger ?? silentLogger;
    this.delay = options.delay ?? abortableDelay;
    this.status = {
      accountId: options.account.accountId,
      deviceId: options.deviceId,
      deviceName: this.deviceName,
      state: 'idle',
    };
  }

  async start(signal?: AbortSignal): Promise<void> {
    if (this.controller) throw sessionError('ALREADY_STARTED', 'Device session is already started');
    signal?.throwIfAborted();
    this.controller = new AbortController();
    const abort = () => this.controller?.abort();
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    this.setState('starting');

    try {
      this.controller.signal.throwIfAborted();
      await this.lock.acquire();
      await this.service.init(this.account, this.deviceId);
      if (this.account.volume !== undefined) {
        await this.service.setVolume(this.account.volume);
      }
      if (this.account.announceOnStart) {
        await this.playText(this.account.startupMessage);
      }
      await this.poller.poll();
      this.status.lastConnectedAt = Date.now();
      this.setState('connected');
    } catch (error) {
      this.fail(error);
      await this.lock.release();
      signal?.removeEventListener('abort', abort);
      throw error;
    }

    this.done = this.runLoop(this.controller.signal)
      .catch((error) => {
        if (!isAbortError(error)) this.fail(error);
      })
      .finally(async () => {
        signal?.removeEventListener('abort', abort);
        await this.lock.release();
        if (this.status.state !== 'error') this.setState('stopped');
      });
  }

  async stop(): Promise<void> {
    if (!this.controller) return;
    if (this.status.state !== 'error' && this.status.state !== 'stopped') {
      this.setState('stopping');
    }
    this.controller.abort();
    await this.done;
    await this.playbackTail;
  }

  playText(text: string): Promise<void> {
    return this.enqueuePlayback(async () => {
      const sanitized = sanitizeSpeech(text);
      if (!sanitized) throw sessionError('EMPTY_SPEECH', 'No speakable text remains');
      for (const chunk of chunkSpeech(sanitized, this.account.textChunkLimit)) {
        await this.service.playText(chunk);
      }
      this.status.lastOutboundAt = Date.now();
    });
  }

  playAudio(url: string): Promise<void> {
    return this.enqueuePlayback(async () => {
      await this.service.playAudio(url);
      this.status.lastOutboundAt = Date.now();
    });
  }

  getVolume(): Promise<number | undefined> {
    return this.service.getVolume();
  }

  setVolume(volume: number): Promise<void> {
    return this.enqueuePlayback(() => this.service.setVolume(volume));
  }

  getStatus(): MiDeviceStatus {
    return { ...this.status };
  }

  private async runLoop(signal: AbortSignal): Promise<void> {
    let failures = 0;
    while (!signal.aborted) {
      try {
        const wait = failures === 0
          ? this.account.heartbeat
          : retryDelay(failures - 1, this.account.heartbeat, 30_000);
        await this.delay(wait, signal);

        if (this.pendingInbound.length === 0) {
          const messages = await this.poller.poll();
          this.pendingInbound.push(...messages.map((message) => ({
            message,
            acknowledged: false,
          })));
        }

        while (this.pendingInbound.length > 0) {
          if (signal.aborted) return;
          const pending = this.pendingInbound[0];
          if (this.account.acknowledgeOnReceive && !pending.acknowledged) {
            await this.playText(this.account.receiveMessage);
            pending.acknowledged = true;
          }
          await this.host.deliverInbound(pending.message);
          this.status.lastInboundAt = Date.now();
          this.pendingInbound.shift();
        }
        failures = 0;
        this.status.lastError = undefined;
      } catch (error) {
        if (isAbortError(error)) throw error;
        failures += 1;
        const code = publicFailureCode(error);
        this.status.lastError = code;
        this.logger.warn('MiGPT device polling will retry', {
          accountId: this.account.accountId,
          deviceName: this.deviceName,
          attempt: failures,
          error: code,
        });
      }
    }
  }

  private enqueuePlayback(operation: () => Promise<void>): Promise<void> {
    const result = this.playbackTail.then(operation, operation);
    this.playbackTail = result.catch(() => undefined);
    return result;
  }

  private setState(state: MiDeviceStatus['state']): void {
    this.status.state = state;
  }

  private fail(error: unknown): void {
    const code = publicFailureCode(error);
    this.status.state = 'error';
    this.status.lastError = code;
    this.logger.error('MiGPT device session failed', {
      accountId: this.account.accountId,
      deviceName: this.deviceName,
      error: code,
    });
  }
}

function sessionError(code: string, message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code });
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}
