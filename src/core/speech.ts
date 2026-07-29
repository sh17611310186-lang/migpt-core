const RAW_URL = /https?:\/\/\S+/giu;
const FENCED_CODE = /```[\s\S]*?```/gu;
const MARKDOWN_LINK = /\[([^\]]+)\]\([^\s)]+\)/gu;
const MARKDOWN_MARKER = /(^|\n)\s{0,3}(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)/gu;
const INLINE_MARKER = /[*_~`]+/gu;

export function buildSpeakerPrompt(deviceName: string): string {
  return [
    `你正在通过小米音箱“${deviceName}”与用户对话。`,
    '回复应简短、自然、口语化，只包含适合直接朗读的文字。',
    '不要输出代码、Markdown、原始网址或复杂表格。',
    '如果内容不适合完整播报，请如实说明当前无法通过音箱完整呈现。',
    '除非工具确实完成了操作，否则不要声称已经发送、保存或通知到其他渠道。',
  ].join('\n');
}

export function sanitizeSpeech(text: string): string {
  return text
    .replace(FENCED_CODE, ' ')
    .replace(MARKDOWN_LINK, '$1')
    .replace(RAW_URL, ' ')
    .replace(MARKDOWN_MARKER, '$1')
    .replace(INLINE_MARKER, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

export function chunkSpeech(text: string, limit: number): string[] {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError('Speech chunk limit must be a positive integer');
  }

  const chunks: string[] = [];
  let remaining = Array.from(text.trim());

  while (remaining.length > limit) {
    const window = remaining.slice(0, limit);
    const splitAt = findBoundary(window, limit);
    const chunk = remaining.slice(0, splitAt).join('').trim();
    if (chunk) chunks.push(chunk);
    remaining = remaining.slice(splitAt);
    while (remaining[0] && /\s/u.test(remaining[0])) remaining.shift();
  }

  const tail = remaining.join('').trim();
  if (tail) chunks.push(tail);
  return chunks;
}

function findBoundary(window: string[], limit: number): number {
  const minimum = Math.max(1, Math.floor(limit * 0.4));
  const preferred = ['\n', '。', '！', '？', '.', '!', '?', '；', ';', '，', ','];

  for (const separator of preferred) {
    const index = window.lastIndexOf(separator);
    if (index >= 0 && index + 1 >= minimum) return index + 1;
  }

  for (let index = window.length - 1; index >= minimum; index -= 1) {
    if (/\s/u.test(window[index])) return index;
  }

  return limit;
}
