import { expect, it } from 'vitest';
import { dialogueRhythm } from './reply-style.js';

it('应声和告别可以收住，短问题仍然要回答', () => {
  for (const input of ['嗯…', '「晚安。」', '谢谢！']) expect(dialogueRhythm(input, [])).toContain('别强开新话题');
  for (const input of ['嗯？', '你是不是不想聊？', '好，几点见？'])
    expect(dialogueRhythm(input, [])).toContain('先回应问题本身');
});
it('明确拒绝时不追问，不把引用的角色话语注入规则', () => {
  expect(dialogueRhythm('算了，我现在不想说。', [])).toContain('已划出界限');
  const result = dialogueRhythm('明天吧', ['吃什么？', '「几点？」']);
  expect(result).toContain('连续两次');
  expect(result).not.toContain('吃什么');
  expect(dialogueRhythm('明天吧', ['吃什么？', '好。'])).not.toContain('连续两次');
});
