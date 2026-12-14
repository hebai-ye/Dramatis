// 兼容旧回复的意图前缀；新回复从对白或动作开始。
export type IntentKind = 'ask' | 'wait' | 'initiate' | 'other';

export interface SplitIntent {
  /** 声明里的一句话；没声明时为 null。 */
  intent: string | null;
  /** 去掉意图行之后的正文。 */
  body: string;
}

/** 行首的意图声明。中英文冒号都收。 */
const INTENT_LINE = /^\s*(?:意图|intent)\s*[:：]\s*(.*)$/i;

export function splitIntent(content: string): SplitIntent {
  const lines = content.split(/\r?\n/);

  for (const [index, line] of lines.entries()) {
    const match = INTENT_LINE.exec(line);
    if (!match) {
      // 只认开头：前面先出现别的正文，就不再当它是意图声明
      if (line.trim() !== '') return { intent: null, body: content };
      continue;
    }

    const intent = (match[1] ?? '').trim();
    if (intent === '') continue;

    const rest = lines
      .slice(index + 1)
      .join('\n')
      .replace(/^\s*\n+/, '');
    return { intent, body: rest };
  }

  return { intent: null, body: content };
}

/**
 * 把一句自由文本的意图归成四类。
 *
 * 关键词判断很粗，但用途只有两个：界面上标一下、调度器给一点点权重，
 * 判错也只是一次加减分。**不做语义理解**，因为没有多余调用可用。
 */
const KIND_RULES: Array<{ kind: IntentKind; pattern: RegExp }> = [
  // 先看「按兵不动」：这类常常同时出现「等」与「看」，包含关系会盖住后面的判断
  { kind: 'wait', pattern: /观察|静观|沉默|不表态|按兵不动|旁观|先听|只听|看情况|等他/ },
  { kind: 'ask', pattern: /问|追问|打听|试探|确认|质问|套话/ },
  { kind: 'initiate', pattern: /提醒|警告|劝阻|劝|建议|提出|点破|拦住|阻止|挑明/ },
];

export function intentKind(intent: string | null | undefined): IntentKind {
  if (intent === null || intent === undefined) return 'other';
  for (const rule of KIND_RULES) {
    if (rule.pattern.test(intent)) return rule.kind;
  }
  return 'other';
}

export const ASIDE_RULE = [
  '直接说话或行动。寒暄、应声、交代事情，照常接话就够了。对白和动作已经让人看懂的地方，留白。',
  '只有一句没说出口的话能让这一刻多一层意思时，才在触发它的台词或动作后另起一行写「心声：」。接下来可以继续说话。念头真的转了弯，才值得再写一处。',
  '用你私下会用的词。顺着刚听见的一个字、手里的一件东西，写你下意识惦记的那件事，半句话也行。别分析自己的性格、解释动作、替对方读心或编造共同往事。',
].join('\n');

export const ASIDE_REST =
  '你最近已经写过几处心声。这次优先让对白、停顿和行动自己传意，除非出现新的隐情，否则略去心声。';
export const ASIDE_REWRITE = '心声更自然';
export const PUBLIC_REWRITE = '只写对白和动作';
export const ASIDE_REWRITE_RULE =
  '按这个人的口气，写下这一刻差点脱口而出、最终咽回去的那句话。让它紧跟触发它的细节。删掉情绪总结和自我剖析，找不到合适的一句就留白。';
export const PUBLIC_REWRITE_RULE = '这次只写旁人能听见的对白和看得见的动作，省略心声及心理说明。';
