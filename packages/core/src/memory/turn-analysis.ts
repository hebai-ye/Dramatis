import type { CharacterInstance } from '../model/instance.js';
import type { Message } from '../model/message.js';
import type { Scene } from '../model/room.js';
import { type AffectUpdate, parseAffectUpdates } from './affect.js';
import { buildExtractionMessages, extractJsonObject, parseExtraction } from './extract.js';
import type { ExtractedMemory } from './types.js';

export interface TurnAnalysisInput {
  scene: Scene | null;
  cast: readonly CharacterInstance[];
  playerName: string;
  messages: readonly Message[];
}

export interface TurnAnalysis {
  extraction: ExtractedMemory;
  updates: AffectUpdate[];
}

// 新对话仅提取记忆。下方解析器仍接受旧版混合格式。
export const buildTurnAnalysisMessages = buildExtractionMessages;

/**
 * 把合并输出拆回两份结构化结果。
 *
 * 复用两个单件解析器（它们各自做过容错），只在这里补一层形状归一：
 * 模型有时会把答案嵌套成 `{"memory":{…},"affect":{…}}`——两种都给过示例，
 * 哪种出现都不该让整轮分析作废。
 */
export function parseTurnAnalysis(raw: string): TurnAnalysis {
  const root = extractJsonObject(raw);
  const record = typeof root === 'object' && root !== null ? (root as Record<string, unknown>) : {};

  const memoryCandidate = record.memory ?? record.extraction ?? record;
  const affectCandidate = record.affect ?? record.state ?? record;

  const extraction = parseExtraction(JSON.stringify(memoryCandidate));
  const updates = parseAffectUpdates(JSON.stringify(affectCandidate));

  return { extraction, updates };
}
