import { createHash } from 'node:crypto';
import type { MiInboundMessage } from './types.js';

export interface MiConversationRecord {
  query?: string;
  time?: number;
  answers?: Array<{ type?: string }>;
}

export interface MiConversationPage {
  records?: MiConversationRecord[];
}

export interface MiConversationSource {
  getConversations(options?: {
    limit?: number;
    timestamp?: number;
  }): Promise<MiConversationPage | undefined>;
}

const MAX_SEEN_MESSAGES = 512;

export class MiMessagePoller {
  private initialized = false;
  private cursor = Number.NEGATIVE_INFINITY;
  private readonly seen = new Set<string>();

  constructor(
    private readonly accountId: string,
    private readonly deviceId: string,
    private readonly deviceName: string,
    private readonly source: MiConversationSource,
  ) {}

  async poll(): Promise<MiInboundMessage[]> {
    const conversation = await this.source.getConversations({ limit: 20 });
    const messages = (conversation?.records ?? [])
      .filter(isUserConversation)
      .map((record) => this.toMessage(record))
      .sort((left, right) => (
        left.timestamp - right.timestamp || left.id.localeCompare(right.id)
      ));

    if (!this.initialized) {
      this.initialized = true;
      for (const message of messages) this.remember(message.id);
      this.advanceCursor(messages);
      return [];
    }

    const fresh = messages.filter((message) => (
      message.timestamp >= this.cursor && !this.seen.has(message.id)
    ));
    for (const message of fresh) this.remember(message.id);
    this.advanceCursor(messages);
    return fresh;
  }

  reset(): void {
    this.initialized = false;
    this.cursor = Number.NEGATIVE_INFINITY;
    this.seen.clear();
  }

  private toMessage(record: Required<Pick<MiConversationRecord, 'query' | 'time'>>): MiInboundMessage {
    const text = normalizeQuery(record.query);
    return {
      id: createHash('sha256')
        .update(`${this.accountId}\0${this.deviceId}\0${record.time}\0${text}`)
        .digest('hex'),
      accountId: this.accountId,
      deviceId: this.deviceId,
      deviceName: this.deviceName,
      text,
      timestamp: record.time,
    };
  }

  private remember(id: string): void {
    this.seen.delete(id);
    this.seen.add(id);
    if (this.seen.size > MAX_SEEN_MESSAGES) {
      const oldest = this.seen.values().next().value;
      if (oldest) this.seen.delete(oldest);
    }
  }

  private advanceCursor(messages: MiInboundMessage[]): void {
    for (const message of messages) {
      this.cursor = Math.max(this.cursor, message.timestamp);
    }
  }
}

function isUserConversation(
  record: MiConversationRecord,
): record is Required<Pick<MiConversationRecord, 'query' | 'time'>> & MiConversationRecord {
  if (!record.query?.trim() || !Number.isFinite(record.time)) return false;
  if (!record.answers) return true;
  return record.answers.length === 1
    && ['TTS', 'LLM'].includes(record.answers[0]?.type ?? '');
}

function normalizeQuery(query: string): string {
  return query.normalize('NFKC').replace(/\s+/gu, ' ').trim();
}
