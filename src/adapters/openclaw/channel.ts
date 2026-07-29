import type { ChannelPlugin } from 'openclaw/plugin-sdk';
import {
  deleteMiAccount,
  formatMiAllowFrom,
  listMiAccountIds,
  MIGPT_DEFAULT_ACCOUNT_ID,
  resolveDefaultMiAccountId,
  resolveMiAccount,
  resolveMiAllowFrom,
  setMiAccountEnabled,
  type ExtendedOpenClawConfig,
  type ResolvedMiAccount,
} from '../../config.js';
import { redactSecrets, validateAccount } from '../../core/config.js';
import type { MiInboundMessage, MiLogger } from '../../core/types.js';
import { miGPTOnboardingAdapter } from '../../onboarding.js';
import { getMiGPTRuntime } from '../../runtime.js';
import { createOpenClawHost } from './inbound.js';
import { openClawManager, toCoreAccount } from './manager.js';
import { miOutbound } from './outbound.js';

const meta = {
  id: 'migpt',
  label: 'MiGPT',
  selectionLabel: '小米音箱 (MiGPT)',
  docsPath: '/channels/migpt',
  docsLabel: 'migpt',
  blurb: '小米小爱音箱语音对话。',
  aliases: ['xiaomi', 'mico'],
  order: 60,
};

export const miGPTPlugin: ChannelPlugin<ResolvedMiAccount> = {
  id: 'migpt',
  meta,
  capabilities: {
    chatTypes: ['direct'],
    polls: false,
    threads: false,
    media: true,
    reactions: false,
    edit: false,
    reply: false,
    blockStreaming: false,
  },
  reload: { configPrefixes: ['channels.migpt'] },
  onboarding: miGPTOnboardingAdapter,

  agentPrompt: {
    description: '音箱播报规范',
    getConfig: (cfg: ExtendedOpenClawConfig) => ({
      enabled: true,
      systemPrompt: cfg.channels?.migpt?.systemPrompt,
    }),
    applyConfig: (cfg: ExtendedOpenClawConfig, updates: { systemPrompt?: string }) => ({
      ...cfg,
      channels: {
        ...cfg.channels,
        migpt: {
          ...cfg.channels?.migpt,
          ...(updates.systemPrompt === undefined
            ? {}
            : { systemPrompt: updates.systemPrompt }),
        },
      },
    }),
  },

  config: {
    listAccountIds: (cfg) => listMiAccountIds(cfg as ExtendedOpenClawConfig),
    resolveAccount: (cfg, accountId) => (
      resolveMiAccount(cfg as ExtendedOpenClawConfig, accountId)
    ),
    defaultAccountId: (cfg) => resolveDefaultMiAccountId(cfg as ExtendedOpenClawConfig),
    setAccountEnabled: ({ cfg, accountId, enabled }) => (
      setMiAccountEnabled(cfg as ExtendedOpenClawConfig, accountId, enabled)
    ),
    deleteAccount: ({ cfg, accountId }) => (
      deleteMiAccount(cfg as ExtendedOpenClawConfig, accountId)
    ),
    isConfigured: (account) => account.configured,
    describeAccount: (account) => ({
      accountId: account.accountId,
      enabled: account.enabled,
      configured: account.configured,
      name: account.name,
      devices: account.devices,
    }),
    resolveAllowFrom: ({ cfg, accountId }) => (
      resolveMiAllowFrom(cfg as ExtendedOpenClawConfig, accountId)
    ),
    formatAllowFrom: ({ allowFrom }) => formatMiAllowFrom(allowFrom),
  },

  setup: {
    resolveAccountId: ({ accountId }: { accountId?: string }) => (
      accountId?.trim().toLowerCase() || MIGPT_DEFAULT_ACCOUNT_ID
    ),
    applyAccountConfig: ({ cfg, accountId, input }) => applySetupConfig(
      cfg as ExtendedOpenClawConfig,
      accountId,
      input,
    ),
    validateInput: ({ input }: { input: Record<string, unknown> }) => {
      if (!input.userId) return '小米 ID (userId) 是必需的';
      if (!input.passToken && !input.password) return '需要提供 passToken 或 password';
      return null;
    },
  },

  messaging: {
    normalizeTarget: (target: string) => {
      const id = target.replace(/^migpt:/iu, '').trim();
      return id
        ? { ok: true, to: id }
        : { ok: false, error: 'Invalid target format' };
    },
    targetResolver: {
      looksLikeId: (id: string) => id.length > 0 && id.length < 100,
      hint: 'MiGPT 目标格式：设备名称（如：客厅音箱）',
    },
  },

  outbound: miOutbound,

  gateway: {
    startAccount: async (ctx) => {
      const { account, abortSignal, log, cfg } = ctx;
      if (!account.configured) {
        log?.error(`[migpt:${account.accountId}] 账户未配置`);
        return;
      }

      const coreAccount = toCoreAccount(account);
      const errors = validateAccount(coreAccount);
      if (errors.length > 0) {
        const message = errors.join('; ');
        log?.error(`[migpt:${account.accountId}] ${message}`);
        ctx.setStatus({ ...ctx.getStatus(), lastError: message });
        return;
      }

      const runtime = getMiGPTRuntime();
      const host = createOpenClawHost({
        runtime,
        cfg,
        systemPrompt: coreAccount.systemPrompt,
        log,
        reply: deliverReply,
      });

      try {
        const statuses = await openClawManager.startAccount(
          coreAccount,
          host,
          abortSignal,
          toLogger(log),
        );
        const connected = statuses.some((status) => status.state === 'connected');
        ctx.setStatus({
          ...ctx.getStatus(),
          running: connected,
          connected,
          lastConnectedAt: latest(statuses.map((status) => status.lastConnectedAt)),
          lastError: statuses.find((status) => status.lastError)?.lastError ?? null,
        });
        await openClawManager.waitAccount(account.accountId);
      } finally {
        await openClawManager.stopAccount(account.accountId);
        ctx.setStatus({
          ...ctx.getStatus(),
          running: false,
          connected: false,
        });
      }
    },
  },

  status: {
    defaultRuntime: {
      accountId: MIGPT_DEFAULT_ACCOUNT_ID,
      running: false,
      connected: false,
      lastConnectedAt: null,
      lastError: null,
      lastInboundAt: null,
      lastOutboundAt: null,
    },
    buildChannelSummary: ({ snapshot }) => ({
      configured: snapshot.configured ?? false,
      running: snapshot.running ?? false,
      connected: snapshot.connected ?? false,
      lastConnectedAt: snapshot.lastConnectedAt ?? null,
      lastError: snapshot.lastError ?? null,
    }),
    buildAccountSnapshot: ({ account, runtime }) => ({
      accountId: account?.accountId ?? MIGPT_DEFAULT_ACCOUNT_ID,
      name: account?.name,
      enabled: account?.enabled ?? false,
      configured: Boolean(account?.configured),
      devices: account?.devices,
      running: runtime?.running ?? false,
      connected: runtime?.connected ?? false,
      lastConnectedAt: runtime?.lastConnectedAt ?? null,
      lastError: runtime?.lastError ?? null,
      lastInboundAt: runtime?.lastInboundAt ?? null,
      lastOutboundAt: runtime?.lastOutboundAt ?? null,
    }),
  },
};

async function deliverReply(
  message: MiInboundMessage,
  payload: { text?: string; mediaUrl?: string; mediaUrls?: string[] },
): Promise<void> {
  const target = { accountId: message.accountId, deviceId: message.deviceId };
  if (payload.text?.trim()) await openClawManager.playText(target, payload.text);
  const urls = [...(payload.mediaUrls ?? [])];
  if (payload.mediaUrl && !urls.includes(payload.mediaUrl)) urls.push(payload.mediaUrl);
  for (const url of urls) await openClawManager.playAudio(target, url);
  getMiGPTRuntime().channel.activity.record({
    channel: 'migpt',
    accountId: message.accountId,
    direction: 'outbound',
  });
}

function applySetupConfig(
  cfg: ExtendedOpenClawConfig,
  accountId: string | undefined,
  input: Record<string, unknown>,
): ExtendedOpenClawConfig {
  const migpt = cfg.channels?.migpt ?? {};
  const account = {
    userId: input.userId as string | undefined,
    password: input.password as string | undefined,
    passToken: input.passToken as string | undefined,
    devices: input.devices as string[] | undefined,
    enabled: true,
  };
  const id = accountId || MIGPT_DEFAULT_ACCOUNT_ID;
  if (id === MIGPT_DEFAULT_ACCOUNT_ID) {
    return {
      ...cfg,
      channels: { ...cfg.channels, migpt: { ...migpt, ...account } },
    };
  }
  return {
    ...cfg,
    channels: {
      ...cfg.channels,
      migpt: {
        ...migpt,
        accounts: { ...migpt.accounts, [id]: account },
      },
    },
  };
}

function toLogger(log?: {
  debug?(message: string): void;
  info?(message: string): void;
  warn?(message: string): void;
  error?(message: string): void;
}): MiLogger | undefined {
  if (!log) return undefined;
  const write = (level: 'debug' | 'info' | 'warn' | 'error') => (
    message: string,
    details?: Record<string, unknown>,
  ) => log[level]?.(
    `${message}${details ? ` ${JSON.stringify(redactSecrets(details))}` : ''}`,
  );
  return {
    debug: write('debug'),
    info: write('info'),
    warn: write('warn'),
    error: write('error'),
  };
}

function latest(values: Array<number | undefined>): number | null {
  const present = values.filter((value): value is number => value !== undefined);
  return present.length > 0 ? Math.max(...present) : null;
}
