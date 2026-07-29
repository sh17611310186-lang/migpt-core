import type { PluginRuntime } from 'openclaw/plugin-sdk';
import { buildSpeakerPrompt } from '../../core/speech.js';
import type { MiHostAdapter, MiInboundMessage } from '../../core/types.js';

export interface OpenClawInboundPayload {
  Body: string;
  BodyForAgent: string;
  RawBody: string;
  CommandBody: string;
  From: string;
  To: string;
  SessionKey: string;
  AccountId: string;
  ChatType: 'direct';
  SenderId: string;
  SenderName: string;
  Provider: 'migpt';
  Surface: 'migpt';
  MessageSid: string;
  Timestamp: number;
  OriginatingChannel: 'migpt';
  OriginatingTo: string;
  CommandAuthorized: true;
}

export function buildOpenClawInbound(
  message: MiInboundMessage,
  systemPrompt?: string,
): OpenClawInboundPayload {
  const prompt = [
    buildSpeakerPrompt(message.deviceName),
    systemPrompt?.trim(),
    `用户说：${message.text}`,
  ].filter(Boolean).join('\n\n');
  const from = `migpt:${message.deviceId}`;
  const to = `migpt:${message.accountId}`;

  return {
    Body: message.text,
    BodyForAgent: prompt,
    RawBody: message.text,
    CommandBody: message.text,
    From: from,
    To: to,
    SessionKey: `${message.accountId}:${message.deviceId}`,
    AccountId: message.accountId,
    ChatType: 'direct',
    SenderId: message.deviceId,
    SenderName: message.deviceName,
    Provider: 'migpt',
    Surface: 'migpt',
    MessageSid: `migpt:${message.id}`,
    Timestamp: message.timestamp,
    OriginatingChannel: 'migpt',
    OriginatingTo: to,
    CommandAuthorized: true,
  };
}

export interface OpenClawHostOptions {
  runtime: PluginRuntime;
  cfg: unknown;
  systemPrompt?: string;
  reply: (message: MiInboundMessage, payload: {
    text?: string;
    mediaUrl?: string;
    mediaUrls?: string[];
  }) => Promise<void>;
  log?: { info?(message: string): void };
}

export function createOpenClawHost(options: OpenClawHostOptions): MiHostAdapter {
  return {
    async deliverInbound(message) {
      const mapped = buildOpenClawInbound(message, options.systemPrompt);
      options.runtime.channel.activity.record({
        channel: 'migpt',
        accountId: message.accountId,
        direction: 'inbound',
      });
      const envelopeOptions = options.runtime.channel.reply
        .resolveEnvelopeFormatOptions(options.cfg);
      const body = options.runtime.channel.reply.formatInboundEnvelope({
        ...mapped,
        envelopeOptions,
      });
      const context = options.runtime.channel.reply.finalizeInboundContext({
        ...mapped,
        Body: body,
      });

      await options.runtime.channel.reply.dispatchReplyWithBufferedBlockDispatcher({
        ctx: context,
        cfg: options.cfg,
        dispatcherOptions: {
          responsePrefix: '',
          deliver: async (payload, info) => {
            options.log?.info?.(
              `[migpt:${message.accountId}] delivering ${info.kind} reply`,
            );
            await options.reply(message, payload);
          },
        },
      });
    },
  };
}
