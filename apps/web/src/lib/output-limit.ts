import type { Message } from '@dramatis/core';

// 同一回合的多条回复只计一次，旁白换场、重抽及本轮已写入的消息不加轮次。
export function generationRound(history: readonly Pick<Message, 'turnId' | 'role' | 'deletedAt'>[], turnId?: string) {
  const earlier = new Set<string>();
  for (const m of history) {
    if (m.deletedAt || m.turnId === turnId) continue;
    if (m.role === 'player' || m.role === 'character') earlier.add(m.turnId);
  }
  return earlier.size + 1;
}
export function replyTokenLimit(round: number) {
  return round <= 20 ? 5000 : round <= 100 ? 7000 : 10000;
}

// 给常规长窗口留足生成空间，小窗口至少保留原配置可用的提示词空间的一部分。
export function replyReserve(profile: { maxTokens: number; reserveForReply: number }, limit: number) {
  return Math.max(profile.reserveForReply, Math.min(limit, Math.floor(profile.maxTokens / 3)));
}
