import { randomUUID } from 'node:crypto';
import type { ChannelOutboundAdapter } from 'openclaw/plugin-sdk';
import { resolveMiAccount, type ExtendedOpenClawConfig } from '../../config.js';
import { publicFailureCode } from '../../core/config.js';
import { chunkSpeech } from '../../core/speech.js';
import type { MiInboundMessage } from '../../core/types.js';
import { getMiGPTRuntime } from '../../runtime.js';
import { createOpenClawHost } from './inbound.js';
import { openClawManager, toCoreAccount } from './manager.js';

export const miOutbound: ChannelOutboundAdapter = {
  deliveryMode: 'direct',
  chunker: chunkSpeech,
  chunkerMode: 'plain',
  textChunkLimit: 200,

  async sendText({ to, text, accountId, cfg }) {
    try {
      const resolved = await ensureAccount(
        cfg as ExtendedOpenClawConfig,
        accountId,
      );
      const deviceId = normalizeDeviceTarget(to);
      await openClawManager.playText({
        accountId: resolved.accountId,
        deviceId,
      }, text);
      recordOutbound(resolved.accountId);
      return { channel: 'migpt', messageId: `migpt:${randomUUID()}` };
    } catch (error) {
      return { channel: 'migpt', error: asError(error) };
    }
  },

  async sendMedia({ to, text, mediaUrl, accountId, cfg }) {
    try {
      const resolved = await ensureAccount(
        cfg as ExtendedOpenClawConfig,
        accountId,
      );
      const target = {
        accountId: resolved.accountId,
        deviceId: normalizeDeviceTarget(to),
      };
      if (text?.trim()) await openClawManager.playText(target, text);
      if (mediaUrl) await openClawManager.playAudio(target, mediaUrl);
      recordOutbound(resolved.accountId);
      return { channel: 'migpt', messageId: `migpt:${randomUUID()}` };
    } catch (error) {
      return { channel: 'migpt', error: asError(error) };
    }
  },
};

async function ensureAccount(cfg: ExtendedOpenClawConfig, accountId?: string) {
  const account = resolveMiAccount(cfg, accountId);
  if (!account.configured) throw new Error('MiGPT account is not configured');
  if (!account.enabled) throw new Error('MiGPT account is disabled');
  if (openClawManager.hasAccount(account.accountId)) return account;

  const runtime = getMiGPTRuntime();
  const host = createOpenClawHost({
    runtime,
    cfg,
    systemPrompt: account.config.systemPrompt,
    reply: deliverReply,
  });
  await openClawManager.startAccount(toCoreAccount(account), host);
  return account;
}

async function deliverReply(
  message: MiInboundMessage,
  payload: { text?: string; mediaUrl?: string; mediaUrls?: string[] },
): Promise<void> {
  const target = { accountId: message.accountId, deviceId: message.deviceId };
  if (payload.text?.trim()) await openClawManager.playText(target, payload.text);
  const urls = [...(payload.mediaUrls ?? [])];
  if (payload.mediaUrl && !urls.includes(payload.mediaUrl)) urls.push(payload.mediaUrl);
  for (const url of urls) await openClawManager.playAudio(target, url);
  recordOutbound(message.accountId);
}

function recordOutbound(accountId: string): void {
  getMiGPTRuntime().channel.activity.record({
    channel: 'migpt',
    accountId,
    direction: 'outbound',
  });
}

function normalizeDeviceTarget(target: string): string {
  const deviceId = target.replace(/^migpt:/iu, '').trim();
  if (!deviceId) throw new Error('MiGPT device target is required');
  return deviceId;
}

function asError(error: unknown): Error {
  return new Error(publicFailureCode(error));
}
