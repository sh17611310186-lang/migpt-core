import { describe, expect, it } from 'vitest';
import {
  buildSpeakerPrompt,
  chunkSpeech,
  sanitizeSpeech,
} from '../../src/core/speech.js';

describe('speech policy', () => {
  it('never invents cross-channel delivery', () => {
    const prompt = buildSpeakerPrompt('厨房音箱');

    expect(prompt).toContain('厨房音箱');
    expect(prompt).toContain('不要声称已经发送');
    expect(prompt).not.toMatch(/已发送到|发送到你的邮箱|发送到微信/);
  });

  it('removes code, link targets, raw URLs, and markdown markers', () => {
    const value = sanitizeSpeech(
      '# 结果\n- [详情](https://example.com/doc)\n```ts\nconst x = 1;\n```\n访问 https://example.com 继续。',
    );

    expect(value).toBe('结果 详情 访问 继续。');
  });

  it('splits at sentence punctuation before hard limits', () => {
    expect(chunkSpeech('第一句话。第二句话。', 6)).toEqual([
      '第一句话。',
      '第二句话。',
    ]);
  });

  it('counts Unicode code points when a hard split is required', () => {
    expect(chunkSpeech('😀😀😀', 2)).toEqual(['😀😀', '😀']);
  });
});
