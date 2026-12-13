import { expect, it } from 'vitest';
import { generationRound, replyReserve, replyTokenLimit } from './output-limit';

it.each([
  [1, 5000],
  [20, 5000],
  [21, 7000],
  [100, 7000],
  [101, 10000],
  [200, 10000],
  [300, 10000],
] as const)('第 %i 轮每位角色最多 %i token', (round, expected) => {
  expect(replyTokenLimit(round)).toBe(expected);
});
it('同时回复、重抽与换场不会提前升档', () => {
  const history = Array.from({ length: 19 }, (_, i) => ({
    role: 'player' as const,
    turnId: String(i),
    deletedAt: null,
  }));
  const current = { turnId: 'current', role: 'character' as const, deletedAt: null };
  const all = [...history, { ...current, turnId: 'scene', role: 'narration' as const }, current, current];
  expect(generationRound(all, 'current')).toBe(20);
  expect(generationRound(all, 'next')).toBe(21);
});
it('长窗口预留可覆盖生成上限，小窗口不被撑满', () => {
  expect(replyReserve({ maxTokens: 65536, reserveForReply: 4096 }, 10000)).toBe(10000);
  expect(replyReserve({ maxTokens: 6000, reserveForReply: 1000 }, 10000)).toBe(2000);
});
