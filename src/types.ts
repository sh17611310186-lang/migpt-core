export type {
  MiGPTConfig,
  MiGPTAccountConfig,
  ResolvedMiAccount,
  ExtendedOpenClawConfig,
} from './config.js';
export type { IMessage } from './message.js';
export type {
  MiAccountConfig,
  MiAccountInput,
  MiDeviceHandle,
  MiDeviceState,
  MiDeviceStatus,
  MiHostAdapter,
  MiInboundMessage,
  MiLogger,
  SpeakerControl,
} from './core/types.js';

// Device types
export interface MiDevice {
  did: string;
  name: string;
  model?: string;
  mac?: string;
}

// Message event types
export interface MiMessageEvent {
  channel: 'migpt';
  accountId: string;
  from: string;
  fromName: string;
  text: string;
  timestamp: number;
}
