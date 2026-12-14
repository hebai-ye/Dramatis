import {
  ACTION_FORMAT_EXAMPLES,
  ACTION_FORMAT_RULE,
  ADMIN_EDIT_RULES,
  ADMIN_PENDING_RULE,
  ADMIN_SYSTEM_PROMPT,
  ASIDE_REST,
  ASIDE_REWRITE_RULE,
  buildAdminBridgeInstructions,
  CAST_INSTRUCTIONS,
  CHAPTER_SYSTEM,
  DEFAULT_CARD_SYSTEM_PROMPT,
  DIRECTOR_SYSTEM_PROMPT,
  defaultConversationModes,
  defaultSystemPrompt,
  describeModes,
  dialogueRhythm,
  EXTRACTION_SYSTEM_PROMPT,
  NO_REPEAT_RULE,
  PERSONA_RESTRAINT_RULE,
  PUBLIC_REWRITE_RULE,
  REPLY_LENGTH_RULES,
  RHYTHM_VARIANTS,
  SCENE_SYSTEM,
  turnInstruction,
} from '@dramatis/core';
import { translationInstruction } from '../lib/translation';
import { INSPIRATION, TRIAL } from './helpers';
import { UNLIMITED_PROMPT } from './unlimitedPreset';

const modes = defaultConversationModes();
const speaker = '〈发言角色〉';
export const catalog: readonly [string, string, string][] = [
  ['主对话', '基本规则 · 默认', DEFAULT_CARD_SYSTEM_PROMPT],
  [
    '主对话',
    '角色卡参考 · 按需加入',
    '初始情境和示例对白只用于当前发言角色。正式对话首次回应可参考开场语气，试演仅使用你选择的开场。优先保护最近八条原文，空间不足先省略开场，再将有多个 <START> 的示例缩至首组，仍放不下才舍弃示例和初始情境。外部系统和后置指令不替换梦演预设。',
  ],
  ['主对话', '预算紧张时的精简规则', defaultSystemPrompt(speaker, '〈玩家〉')],
  ['主对话', '本轮发言 · 基础模板', turnInstruction({}, speaker, '〈玩家〉', '', [])],
  [
    '主对话',
    '多人归属与纯动作 · 条件示例',
    turnInstruction(
      { turnPosition: { index: 2, total: 3 }, intentMode: 'hold_back' },
      speaker,
      '〈玩家〉',
      '〈身份设定〉',
      ['〈其他在场角色〉'],
    ),
  ],
  [
    '主对话',
    '定向重抽 · 仅本次写作要求',
    '本次写作要求：〈所选方向或自定义内容，最多 300 字符〉。可选更符合人设、更主动一些、更自然一些、增加动作描写、推进剧情。',
  ],
  ['主对话', '本人最近两次回应已有两处心声时', ASIDE_REST],
  ['主对话', '定向重抽 · 心声更自然', ASIDE_REWRITE_RULE],
  ['主对话', '定向重抽 · 只写对白和动作', PUBLIC_REWRITE_RULE],
  ['主对话', '动作格式与示范', [ACTION_FORMAT_RULE, ACTION_FORMAT_EXAMPLES].join('\n')],
  ['主对话', '篇幅 · 普通回复选一档，纯动作轮略过', Object.values(REPLY_LENGTH_RULES).join('\n')],
  ['主对话', '避免重复与人设收敛', [NO_REPEAT_RULE, PERSONA_RESTRAINT_RULE].join('\n')],
  ['主对话', '对话节奏 · 常规', dialogueRhythm('', [])],
  ['主对话', '多人接话、纠正、动作、短回应、拒绝与提问 · 分别触发', Object.values(RHYTHM_VARIANTS).join('\n')],
  [
    '条件与素材',
    '玩家先说、静默、场记 · 各自启用',
    describeModes({ ...modes, playerFirst: true, silent: true, historyMode: 'recap-aware' }).join('\n'),
  ],
  ['条件与素材', '入场策略 · 开放时没有附加指令', Object.values(CAST_INSTRUCTIONS).join('\n')],
  [
    '条件与素材',
    '动态内容 · 以本轮原文为准',
    '角色卡和性格、玩家身份、在场名单、场景时间地点、场景摘要、章节、前几场、召回记忆、跨对话记忆、旧对话原文、命中世界书条目以及旧对话保留的高级系统提示。世界书也可能作为单独的 system 消息插入历史。普通聊天记录按 user 和 assistant 发送。',
  ],
  ['条件与素材', '无限制 · 挂载后按世界书参与预算', UNLIMITED_PROMPT],
  ['独立调用', '群聊导演 · 选择发言者与发言方式', DIRECTOR_SYSTEM_PROMPT],
  ['独立调用', '本轮记忆提取', EXTRACTION_SYSTEM_PROMPT],
  ['独立调用', '场景场记', SCENE_SYSTEM],
  ['独立调用', '章节回顾', CHAPTER_SYSTEM],
  ['独立调用', '世界管理员 · 副对话与素材创作', ADMIN_SYSTEM_PROMPT],
  [
    '独立调用',
    '管理员 · 素材修改与待确认草稿',
    [ADMIN_EDIT_RULES, ADMIN_PENDING_RULE, '另附实际素材、世界、对话、目标场景、在场角色、工具名及待确认草稿。'].join(
      '\n',
    ),
  ],
  ['独立调用', '管理员 · 网页版工具格式', buildAdminBridgeInstructions()],
  ['独立调用', '玩家回复灵感', INSPIRATION],
  ['独立调用', '临时试演 · 节奏随上文变化', [TRIAL, dialogueRhythm('', []), REPLY_LENGTH_RULES.normal].join('\n')],
  [
    '独立调用',
    '模型翻译 · 单条与批量，以中文为例',
    [translationInstruction('zh', false), translationInstruction('zh', true)].join('\n\n'),
  ],
];
