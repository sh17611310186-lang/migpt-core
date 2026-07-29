import { describe, expect, it } from 'vitest';
import {
  MiMessagePoller,
  type MiConversationPage,
} from '../../src/core/message-poller.js';

function source(pages: MiConversationPage[]) {
  let index = 0;
  return {
    async getConversations(): Promise<MiConversationPage> {
      return pages[Math.min(index++, pages.length - 1)] ?? { records: [] };
    },
  };
}

function record(query: string, time: number) {
  return { query, time, answers: [{ type: 'TTS' }] };
}

describe('MiMessagePoller', () => {
  it('establishes an initial cursor and returns later messages oldest first', async () => {
    const poller = new MiMessagePoller('main', 'kitchen', '厨房音箱', source([
      { records: [record('历史', 10)] },
      { records: [record('新二', 30), record('新一', 20)] },
    ]));

    expect(await poller.poll()).toEqual([]);
    expect((await poller.poll()).map((message) => message.text)).toEqual([
      '新一',
      '新二',
    ]);
  });

  it('creates stable IDs and delivers a repeated record only once', async () => {
    const repeated = record('打开客厅灯', 20);
    const poller = new MiMessagePoller('main', 'kitchen', '厨房音箱', source([
      { records: [record('历史', 10)] },
      { records: [repeated] },
      { records: [repeated] },
    ]));

    await poller.poll();
    const [message] = await poller.poll();
    expect(message.id).toMatch(/^[a-f0-9]{64}$/);
    expect(await poller.poll()).toEqual([]);
  });

  it('ignores music records with multiple answers', async () => {
    const poller = new MiMessagePoller('main', 'kitchen', '厨房音箱', source([
      { records: [record('历史', 10)] },
      {
        records: [{
          query: '播放音乐',
          time: 20,
          answers: [{ type: 'TTS' }, { type: 'Audio' }],
        }],
      },
    ]));

    await poller.poll();
    expect(await poller.poll()).toEqual([]);
  });
});
