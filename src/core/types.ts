export type SpeakerControl = 'mina' | 'miot';

export interface MiAccountInput {
  enabled?: boolean;
  name?: string;
  userId?: string;
  password?: string;
  passToken?: string;
  devices?: string[];
  speakerControl?: SpeakerControl;
  heartbeat?: number;
  timeout?: number;
  streaming?: boolean;
  textChunkLimit?: number;
  volume?: number;
  debug?: boolean;
  systemPrompt?: string;
  announceOnStart?: boolean;
  startupMessage?: string;
  acknowledgeOnReceive?: boolean;
  receiveMessage?: string;
}

export interface MiAccountConfig {
  accountId: string;
  enabled: boolean;
  name?: string;
  userId?: string;
  password?: string;
  passToken?: string;
  devices: string[];
  speakerControl: SpeakerControl;
  heartbeat: number;
  timeout: number;
  streaming: boolean;
  textChunkLimit: number;
  volume?: number;
  debug: boolean;
  systemPrompt?: string;
  announceOnStart: boolean;
  startupMessage: string;
  acknowledgeOnReceive: boolean;
  receiveMessage: string;
}

export interface MiInboundMessage {
  id: string;
  accountId: string;
  deviceId: string;
  deviceName: string;
  text: string;
  timestamp: number;
}

export interface MiHostAdapter {
  deliverInbound(message: MiInboundMessage): Promise<void>;
}

export interface MiDeviceHandle {
  start(signal?: AbortSignal): Promise<void>;
  stop(): Promise<void>;
  playText(text: string): Promise<void>;
  playAudio(url: string): Promise<void>;
  getVolume(): Promise<number | undefined>;
  setVolume(volume: number): Promise<void>;
  getStatus(): MiDeviceStatus;
}

export type MiDeviceState =
  | 'idle'
  | 'starting'
  | 'connected'
  | 'stopping'
  | 'stopped'
  | 'error';

export interface MiDeviceStatus {
  accountId: string;
  deviceId: string;
  deviceName: string;
  state: MiDeviceState;
  lastConnectedAt?: number;
  lastInboundAt?: number;
  lastOutboundAt?: number;
  lastError?: string;
}

export interface MiLogger {
  debug(message: string, details?: Record<string, unknown>): void;
  info(message: string, details?: Record<string, unknown>): void;
  warn(message: string, details?: Record<string, unknown>): void;
  error(message: string, details?: Record<string, unknown>): void;
}
