import type { CardId, WorldBookId } from './ids.js';
import { newId, nowIso } from './ids.js';

/**
 * 参考 SillyTavern Default 的主提示与 Group Nudge。角色身份由实例块提供。
 * https://github.com/SillyTavern/SillyTavern/blob/release/default/content/presets/openai/Default.json
 */
export const DEFAULT_CARD_SYSTEM_PROMPT = [
  '沉浸在眼前的场景中。只写本轮指定角色的下一条回应。输出只包含角色的行为与对话。',
  '以当前角色卡、已知事实和亲身经历为准。历史中【名字】后的第一人称属于标记的说话人；旁白是场景信息。听见别人说起一件事，不等于亲历或拥有它。',
  '接住对方向你说的那一句。同伴已回答时，只补充你自己的反应、分歧或新信息。问题明确问别人时，不抢答。遇到指代不清且影响回答的细节再澄清。',
  '用这个人平时的语气说话。动作与必要的五感细节用 # 开头，独占一行。对白不加引号，不写姓名前缀。',
  '有动机时主动推进一步。需要玩家表态或做决定时给他选择的空间，可以用疑问句；简短应声或告别可以自然收住。',
  '禁止事项：不要输出本应属于玩家角色的对话，不替任何其他角色决定动作、感受或下一句台词。不要替整场戏收尾。',
].join('\n');

/**
 * 角色卡 —— 模板层（设计文档 §2.1）。
 *
 * 一张卡可以派生出任意多个角色实例；实例的记忆与关系不随卡变动。
 *
 * 顺序 90（用户裁定「彻底删除已有数据」）删掉了七个人设为「高级字段」的成员：
 * `scenario`、`firstMessage`、`alternateGreetings`、`exampleMessages`、
 * `systemPrompt`、`postHistoryInstructions`、`creatorNotes`。
 * 卡里只剩「这一轮该怎么演这个角色」真正需要的东西：名字、昵称、描述、性格、
 * 元信息与世界书；「基本规则」那段固定提示词由 `DEFAULT_CARD_SYSTEM_PROMPT` 提供，
 * 不再由每张卡各带一份——用户要的是「所有对话都强制用同一套预设」。
 */
export interface Card {
  /** 仅读取用于自选试演，不自动写入正式对话。 */
  previewGreetings?: string[];
  id: CardId;
  name: string;
  /** 角色对玩家的自称或昵称，留空则用 name。 */
  nickname: string;
  description: string;
  personality: string;
  creator: string;
  characterVersion: string;
  tags: string[];
  /** 卡内嵌的世界书（SillyTavern 的 character_book）。M0 仅原样保留。 */
  embeddedWorldBook: unknown | null;
  /** 未识别的扩展字段原样保留，避免导入时静默丢数据（设计文档 §9.2）。 */
  extensions: Record<string, unknown>;
  source: CardSource;
  /**
   * 时间戳与软删除（P2-6）。
   *
   * 卡原本一个时间字段都没有（只有 `source.importedAt`）。同步按实体比对
   * `updatedAt`、按墓碑传播删除，所以卡与世界书也得有——这是原计划里
   * 以为「其余实体已经有了」、实际上漏掉的一处。
   */
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

/**
 * 顺序 90 从卡上删掉的字段名。
 *
 * 载体是遗留数据：老库里、同步推来的记录里、封存文件里都还带着它们。
 * 只要有一处把它们原样写回库，删掉的字段就会「复活」——所以任何写卡的通道
 * 以及数据库迁移都要用 `stripRemovedCardFields` 过一遍。
 */
export const REMOVED_CARD_FIELDS = [
  'scenario',
  'firstMessage',
  'alternateGreetings',
  'exampleMessages',
  'systemPrompt',
  'postHistoryInstructions',
  'creatorNotes',
] as const;

/**
 * 剥掉卡上已删字段的遗留值。
 *
 * 返回 `null` 表示「这条记录本来就没有这些字段」——调用方据此跳过写库：
 * 迁移里对整表逐条 put 是没必要的开销，而没有这些字段的卡本来也不该被改动。
 * 返回值保留了输入里的其他一切（含 `id`、`updatedAt`、`deletedAt`），
 * 因为 `EntityStore.put` 是整条覆盖。
 */
export function stripRemovedCardFields<T extends object>(record: T): T | null {
  const source = record as Record<string, unknown>;
  const present = REMOVED_CARD_FIELDS.filter((key) => key in source);
  if (present.length === 0) return null;
  const stripped: Record<string, unknown> = { ...source };
  for (const key of present) delete stripped[key];
  return stripped as T;
}

export interface CardSource {
  kind: 'png' | 'json' | 'manual';
  fileName?: string;
  /** 原始 spec 标识，例如 chara_card_v2。 */
  spec: string;
  specVersion: string;
  importedAt: string;
}

/** 世界书（设计文档 §9.1）。M0 只做导入与关键词匹配。 */
export interface WorldBook {
  id: WorldBookId;
  name: string;
  entries: WorldBookEntry[];
  /** 未识别字段原样保留。 */
  extensions: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

/** 选择逻辑，数值对齐 SillyTavern 的 selectiveLogic。 */
export const SelectiveLogic = {
  /** 主键命中，且次级键中任意一个命中。 */
  AND_ANY: 0,
  /** 主键命中，且并非全部次级键都命中。 */
  NOT_ALL: 1,
  /** 主键命中，且没有任何次级键命中。 */
  NOT_ANY: 2,
  /** 主键命中，且全部次级键都命中。 */
  AND_ALL: 3,
} as const;

export type SelectiveLogicValue = (typeof SelectiveLogic)[keyof typeof SelectiveLogic];

/** 插入位置，对齐 SillyTavern 的 position 数值。 */
export type WorldBookPosition = 'before_char' | 'after_char' | 'before_an' | 'after_an' | 'at_depth' | 'unknown';

export interface WorldBookEntry {
  id: string;
  title: string;
  keys: string[];
  secondaryKeys: string[];
  content: string;
  /** 常驻条目，不需要关键词命中。 */
  constant: boolean;
  selective: boolean;
  selectiveLogic: SelectiveLogicValue;
  /** 排序权重，越大越靠前。 */
  order: number;
  position: WorldBookPosition;
  depth: number;
  /** 0 ~ 100，命中后按此概率插入。 */
  probability: number;
  useProbability: boolean;
  disabled: boolean;
  caseSensitive: boolean;
  matchWholeWords: boolean;
  /** null 表示继承全局设置。 */
  scanDepth: number | null;
  preventRecursion: boolean;
  excludeRecursion: boolean;
  group: string;
  extensions: Record<string, unknown>;
}

/**
 * 从零创建一张角色卡（ROADMAP P3 的编辑器需要）。
 *
 * 与导入路径共用同一个模型，所以手写的卡和导入的卡在系统里没有区别，
 * 将来导出时也不需要特殊处理。
 */
export function createBlankCard(overrides: Partial<Card> = {}): Card {
  const now = nowIso();
  return {
    id: newId() as CardId,
    name: '未命名角色',
    nickname: '',
    description: '',
    personality: '',
    creator: '',
    characterVersion: '',
    tags: [],
    embeddedWorldBook: null,
    extensions: {},
    source: { kind: 'manual', spec: 'dramatis', specVersion: '1', importedAt: now },
    ...overrides,
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
    deletedAt: overrides.deletedAt ?? null,
  };
}

export interface WorldBookEntryDraft {
  title?: string;
  keys?: string[];
  content?: string;
  constant?: boolean;
  order?: number;
  probability?: number;
}

/** 新建一条世界书条目，默认是「关键词触发、顺序 100、必然插入」。 */
export function createWorldBookEntry(draft: WorldBookEntryDraft = {}): WorldBookEntry {
  return {
    id: newId(),
    title: draft.title ?? '新条目',
    keys: draft.keys ?? [],
    secondaryKeys: [],
    content: draft.content ?? '',
    constant: draft.constant ?? false,
    selective: true,
    selectiveLogic: SelectiveLogic.AND_ANY,
    order: draft.order ?? 100,
    position: 'before_char',
    depth: 4,
    probability: draft.probability ?? 100,
    useProbability: true,
    disabled: false,
    caseSensitive: false,
    matchWholeWords: false,
    scanDepth: null,
    preventRecursion: true,
    excludeRecursion: false,
    group: '',
    extensions: {},
  };
}

export function createBlankWorldBook(name = '未命名世界书'): WorldBook {
  const now = nowIso();
  return {
    id: newId() as WorldBookId,
    name,
    entries: [],
    extensions: {},
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}
