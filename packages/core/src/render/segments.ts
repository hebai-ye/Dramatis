/**
 * 消息内容的渲染切分（LAYOUT「主对话状态」）。
 *
 * 手绘规格里写得很明确：
 * - 角色动作用 `#` 另起一段，**且不在气泡内**
 * - 一段话里掺杂动作时切分成多段：对白 → 动作 → 对白
 * - 长对白可以拆成多个短气泡，以显出真人感
 *
 * 这是纯粹的表现层规则，但放在 `core` 里：它决定「一条消息到底说了什么」，
 * 换端时不该重写一遍，也不该只在浏览器里能被测试。
 */
export type MessageSegmentKind = 'speech' | 'action';

export interface MessageSegment {
  kind: MessageSegmentKind;
  /** 动作段已剥掉 `#`；对白段保持原样（只去掉首尾空白）。 */
  text: string;
}

export interface RenderOptions {
  /**
   * 单个气泡的软上限（字符数）。
   *
   * 超过就按句子边界切开——模型很爱一次说一大段，而真人聊天是一句一句发的。
   */
  maxBubbleLength?: number;
  /**
   * 说话者的名字。
   *
   * 真实模型经常在回复开头自报家门（`秦娘：# 她拎起酒壶……`）——它是在模仿
   * 历史记录里「名字：台词」的格式。说话者自己的名字在界面上已经由头像与
   * 名字行给出了，正文里再写一遍纯属噪声，而且会把紧随其后的 `#` 动作标记
   * 顶掉。所以这里把它剥掉：只剥**与说话者同名**的前缀，写成别人的名字属于
   * 冒充，要留在正文里让人看见。
   */
  speakerName?: string;
  /**
   * 把**动作段**里的第一人称换成说话人的名字。
   *
   * 模型很爱用「我」写自己的动作（五十回合长跑里几乎每段都是「我把斗笠往上一抬」），
   * 读起来像角色在自己念旁白。界面上的动作是给玩家看的第三方叙述，主语该是名字。
   * 对白里的「我」一个字都不动——那是他在说话。
   *
   * 只改**显示**，不改存储：记忆抽取与语音归属检测读的仍然是模型原本写的东西。
   */
  thirdPersonActions?: boolean;
}

function stripLeadingSpeakerPrefix(content: string, speakerName: string | undefined): string {
  const withoutMarker = stripLeadingMarkers(content);
  if (speakerName === undefined || speakerName.trim() === '') return withoutMarker;

  const name = speakerName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // 「秦娘：」这种自报家门同样是格式噪声（说话人已经由头像与名字行给出）
  return withoutMarker.replace(new RegExp(`^\\s*${name}\\s*[:：]\\s*`), '');
}

/**
 * 反复剥掉开头的转写标记 `【名字】`。
 *
 * 转写标记是我们写进提示词的，角色自己不会这么说话；模型照抄一次之后，
 * 这条消息进入历史、又成了下一轮的样板——于是标记会一个、两个、四个地长下去
 * （真实长跑里真的长到了五个）。所以这里必须**循环剥**，而不是剥一层。
 */
export function stripLeadingMarkers(content: string): string {
  let out = content;
  for (;;) {
    const next = out.replace(/^\s*【[^】\n]{1,16}】\s*/, '');
    if (next === out) return out;
    out = next;
  }
}

export const DEFAULT_MAX_BUBBLE_LENGTH = 110;

/** 句末标点，切分时优先在这些位置断开。 */
const SENTENCE_END = /[。！？!?…；;\n]/;

/**
 * 对白的引号。中英文都收：中文用「」『』与弯引号，英文用直引号。
 */
const QUOTE_PAIRS: Record<string, string> = {
  '「': '」',
  '『': '』',
  '“': '”',
  '"': '"',
};

/** 只有真的像一句话时才单独成段，免得把标点或空白切出来。 */
function isMeaningful(text: string): boolean {
  return /[\p{Script=Han}\p{L}\p{N}]/u.test(text);
}

interface QuotedSpan {
  quoted: boolean;
  text: string;
}

/**
 * 按引号把一行切成「对白」与「非对白」的片段。
 *
 * 这是给**不写动作标记的模型**准备的兜底。它们不肯按约定加 `#`，但几乎总把对白
 * 放进引号里——那我们就反过来用：引号内是对白，引号外是动作。
 */
export function splitByQuotes(line: string): QuotedSpan[] {
  const spans: QuotedSpan[] = [];
  let buffer = '';
  let quoted = false;
  let closer = '';

  const flush = (): void => {
    const text = buffer.trim();
    if (text !== '' && (quoted || isMeaningful(text))) spans.push({ quoted, text });
    buffer = '';
  };

  for (const char of line) {
    if (!quoted) {
      const expected = QUOTE_PAIRS[char];
      if (expected !== undefined) {
        flush();
        quoted = true;
        closer = expected;
        buffer += char;
        continue;
      }
      buffer += char;
      continue;
    }

    buffer += char;
    if (char === closer) {
      flush();
      quoted = false;
      closer = '';
    }
  }

  flush();
  return spans;
}

/** 这一行里有没有成对的引号。 */
function hasQuotedSpan(line: string): boolean {
  return splitByQuotes(line).some((span) => span.quoted);
}

/**
 * 只在引号**之外**做替换，引号里的原样保留。
 *
 * 动作段里也可能夹着引号（`# 她朝门口抬了下下巴。「你问这个做什么。」`），
 * 那里的「我」是角色说的话，不能动。
 */
function mapOutsideQuotes(text: string, transform: (chunk: string) => string): string {
  let out = '';
  let buffer = '';
  let quoted = false;
  let closer = '';

  for (const char of text) {
    if (!quoted) {
      const expected = QUOTE_PAIRS[char];
      if (expected !== undefined) {
        out += transform(buffer);
        buffer = '';
        quoted = true;
        closer = expected;
        out += char;
        continue;
      }
      buffer += char;
      continue;
    }

    out += char;
    if (char === closer) {
      quoted = false;
      closer = '';
    }
  }

  return out + transform(buffer);
}

/**
 * 动作段的第一人称 → 说话人的名字。
 *
 * 三种「我」不动：
 * - **我们**：「陈九们」不是人话，复数留给以后专门处理
 * - **自我**：构词的一部分（自我怀疑），不是代词
 * - **你我**：对举（你我之间），换成名字反而别扭
 */
export function thirdPersonAction(text: string, speakerName: string): string {
  const name = speakerName.trim();
  if (name === '') return text;
  return mapOutsideQuotes(text, (chunk) => rewriteFirstPerson(chunk, name));
}

/** 句末：到这里就是新的一句话，主语该重新给出名字。 */
const SENTENCE_BREAK = /[。！？…\n\s]/;
/** 句内停顿：第二次以主语出现时，中文习惯是省略而不是重念名字。 */
const CLAUSE_BREAK = /[，、；：]/;

function rewriteFirstPerson(chunk: string, name: string): string {
  let out = '';
  let named = false;

  for (let index = 0; index < chunk.length; index += 1) {
    const char = chunk[index];
    if (char !== '我') {
      out += char;
      continue;
    }

    const previous = index === 0 ? '' : (chunk[index - 1] ?? '');
    const next = chunk[index + 1] ?? '';
    // 我们（复数）、自我（构词）、你我（对举）都不动
    if (next === '们' || previous === '自' || previous === '你') {
      out += char;
      continue;
    }

    const atSentenceStart = index === 0 || SENTENCE_BREAK.test(previous);
    const atClauseStart = atSentenceStart || CLAUSE_BREAK.test(previous);
    // 同一句里第二次以主语出现：名字已经给过了，中文习惯是省略。
    // 换了句子就重新给名字——「他比陈九还高。陈九记下了。」比省略清楚。
    if (named && atClauseStart && !atSentenceStart) continue;

    out += name;
    named = true;
  }

  return out;
}

function isActionLine(line: string): boolean {
  return /^\s*#/.test(line);
}

function stripActionMarkers(line: string): string {
  return line.replace(/^\s*#+\s?/, '').trim();
}

/**
 * `#` 不一定出现在行首。
 *
 * 真实模型（DeepSeek 网页版端到端测试）会写成
 * `「上个月的事，六个人，车马一起没的。」# 她朝陈九那边抬了下下巴。`——
 * 动作标记跟在句号后面，与对白挤在同一行。只认行首的话，这个 `#` 会原样
 * 漏进气泡里，看起来像乱码。所以先在**句末标点之后的 `#`** 前面断行，
 * 再走同一套逐行规则。
 *
 * 只在这个位置断：句中偶然出现的 `#`（比如话题标签）不该被动。
 */
const INLINE_ACTION_BREAK = /([。！？…；」』)】])\s*#/g;

export function normalizeActionBreaks(content: string): string {
  return content.replace(INLINE_ACTION_BREAK, '$1\n#');
}

/**
 * 按 `#` 把一段正文切成「对白段」与「动作段」。
 *
 * 规则是逐行的：空行断开一个段落，遇到 `#` 开头的行就换成动作段，
 * 之后再遇到普通行又切回对白段。这样「对白 → 动作 → 对白」天然成立，
 * 而不需要模型严格遵守某种固定格式。
 */
export function splitMessageContent(content: string): MessageSegment[] {
  const segments: MessageSegment[] = [];
  let current: { kind: MessageSegmentKind; lines: string[] } | null = null;

  const flush = (): void => {
    if (!current) return;
    const text = current.lines.join('\n').trim();
    if (text !== '') segments.push({ kind: current.kind, text });
    current = null;
  };

  const lines = normalizeActionBreaks(content).split(/\r?\n/);

  /**
   * 这条消息有没有用引号写对白。
   *
   * 有的话就启用「引号内是对白、引号外是动作」的兜底规则——模型不肯写 `#` 时，
   * 这是唯一可靠的分段依据。没有引号就不启用，免得把整段独白误判成动作。
   */
  const usesQuotes = lines.some((line) => hasQuotedSpan(line));

  for (const rawLine of lines) {
    if (rawLine.trim() === '') {
      flush();
      continue;
    }

    const push = (kind: MessageSegmentKind, text: string): void => {
      if (text === '') return;
      if (!current || current.kind !== kind) {
        flush();
        current = { kind, lines: [] };
      }
      current.lines.push(text);
    };

    if (isActionLine(rawLine)) {
      push('action', stripActionMarkers(rawLine));
      continue;
    }

    const trimmed = rawLine.trim();
    if (!usesQuotes) {
      push('speech', trimmed);
      continue;
    }

    // 引号外的部分当动作，引号内当对白。整行都是动作时（比如纯描写），
    // 它会自然落进 action 段。
    for (const span of splitByQuotes(trimmed)) {
      push(span.quoted ? 'speech' : 'action', span.text);
    }
  }

  flush();
  return segments;
}

/**
 * 把过长的对白切成多个短气泡。
 *
 * 只在句子边界上断开：切在句子中间会让角色看起来像话说一半被人抢了麦。
 * 单句本身超过上限时不再细切——宁可留一个长气泡，也不要切碎一句完整的话。
 */
export function splitLongSpeech(text: string, maxLength = DEFAULT_MAX_BUBBLE_LENGTH): string[] {
  if (maxLength <= 0 || text.length <= maxLength) return [text];

  const pieces: string[] = [];
  let buffer = '';

  for (const char of text) {
    buffer += char;
    const atBoundary = SENTENCE_END.test(char);
    if (atBoundary && buffer.trim().length >= maxLength / 2) {
      pieces.push(buffer.trim());
      buffer = '';
    }
  }

  if (buffer.trim() !== '') pieces.push(buffer.trim());
  return pieces.length === 0 ? [text] : pieces;
}

/**
 * 渲染一条消息所需的全部片段。
 *
 * 对白段已按气泡上限拆开，动作段保持整段——动作是一段连贯的描写，
 * 拆成多个「气泡」毫无意义（它本来就不在气泡里）。
 */
export function renderMessageContent(content: string, options: RenderOptions = {}): MessageSegment[] {
  const maxLength = options.maxBubbleLength ?? DEFAULT_MAX_BUBBLE_LENGTH;
  const pieces: MessageSegment[] = [];
  const cleaned = stripLeadingSpeakerPrefix(content, options.speakerName);

  for (const segment of splitMessageContent(cleaned)) {
    if (segment.kind === 'action') {
      pieces.push(
        options.thirdPersonActions === true && options.speakerName !== undefined
          ? { kind: 'action', text: thirdPersonAction(segment.text, options.speakerName) }
          : segment,
      );
      continue;
    }
    for (const part of splitLongSpeech(segment.text, maxLength)) {
      pieces.push({ kind: 'speech', text: part });
    }
  }

  return pieces;
}

/**
 * 这条消息里有没有「说话」。
 *
 * 用途只有一个但很重要：**只做动作、一个字没说的那一轮不该算发言**。
 * 否则一个全程沉默、只是摇头的角色会被冷却惩罚压住，而公平性又把他往前推，
 * 调度结果会变得没有道理。旁白与系统消息不算发言。
 */
export function hasSpeech(content: string): boolean {
  // 与实际气泡渲染共用解析器。既兼容旧的引号对白，也识别普通输入和 # 动作。
  return splitMessageContent(content).some((part) => part.kind === 'speech');
}

export const ACTION_FORMAT_RULE = '对白不加引号或姓名前缀，动作独占一行，用 # 开头。';

export const ACTION_FORMAT_EXAMPLES = [
  '格式示范（只示范格式，不是本轮内容）：',
  '# 把杯子放到窗边。',
  '我只看见他出了门。',
].join('\n');

/** 内心段留给阅读层，模型历史、记忆和世界书只消费公开正文。 */
export function splitAsides(raw: string) {
  const asides: { after: number; text: string }[] = [];
  let content = '';
  for (const line of raw.split(/\r?\n/u)) {
    const match = /^\s*心声[：:]\s*(.*)$/u.exec(line);
    if (match) {
      const text = match[1]?.trim();
      if (text && content.trim()) asides.push({ after: content.trimEnd().length, text });
    } else {
      content += (content ? '\n' : '') + line;
    }
  }
  return { content, asides };
}

export function renderWithAsides(
  content: string,
  asides: readonly { after: number; text: string }[] | undefined,
  options: RenderOptions = {},
) {
  const result: (MessageSegment | { kind: 'aside'; text: string })[] = [];
  let start = 0;
  for (const { after, text } of asides ?? []) {
    if (after < start || after > content.length) continue;
    result.push(...renderMessageContent(content.slice(start, after), options), { kind: 'aside', text });
    start = after;
  }
  result.push(...renderMessageContent(content.slice(start), options));
  return result;
}
