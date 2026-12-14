import type { Message } from '@dramatis/core';

type Variant = Pick<Message, 'content' | 'asides' | 'intent' | 'intentSource' | 'usage'>;

// 只保存回复本身，避免把历史版本嵌套到下一个版本里。
export function changeReply(target: Message, next: Variant | number): Partial<Message> | null {
  const { before = [], after = [] } = target.alternatives ?? {};
  const { content, asides, intent, intentSource, usage } = target;
  const versions = [...before, { content, asides, intent, intentSource, usage }, ...after];
  const index = typeof next === 'number' ? next : versions.push(next) - 1;
  const selected = versions[index];
  if (!selected || index === before.length) return null;
  return {
    content: selected.content,
    asides: selected.asides,
    intent: selected.intent,
    intentSource: selected.intentSource,
    usage: selected.usage,
    alternatives: { before: versions.slice(0, index), after: versions.slice(index + 1) },
  };
}

export function parseIdeas(output: string): string[] {
  const raw: unknown = JSON.parse(
    output
      .trim()
      .replace(/^```(?:json)?/i, '')
      .replace(/```$/, ''),
  );
  if (
    !Array.isArray(raw) ||
    raw.length !== 3 ||
    !raw.every((x) => typeof x === 'string' && x.trim() && x.length <= 500)
  )
    throw new Error('建议格式不正确，请重试。');
  return raw.map((x) => x.trim());
}
