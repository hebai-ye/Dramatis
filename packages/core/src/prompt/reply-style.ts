import type { ReplyLength } from '../model/conversation.js';

// 篇幅控制表达方式。实际生成上限由模型请求的 token 预算决定。
export const REPLY_LENGTH_RULES: Record<ReplyLength, string> = {
  short: '回答长度（偏短）：直接给出最重要的一句回应或一个动作，必要时再补充关键细节。',
  normal:
    '回答长度（标准）：跟随话题和对方的节奏。日常交流自然接话，遇到复杂问题或情绪转折时，把自己的反应说清楚再停。',
  long: '回答长度（偏长）：有内容可展开时，写出自己的观察、权衡和行动，让每一段带来变化。简单应答和告别仍可自然收住。',
};

export const NO_REPEAT_RULE =
  '可以连着做几个不同的动作，只写有变化的细节。动作句不要用你自己的名字当主语。已经答过的事不要复述，除非对方追问或情况改变。';
export const PERSONA_RESTRAINT_RULE = '人设要挑场合。同一个习惯或身世不要连着几轮反复说，让它体现在具体的选择里。';

/** 主对话和临时试演共用。只看当前角色可见的对话，不追加一次模型调用。 */
export const RHYTHM_VARIANTS = {
  followUp:
    '先看刚才谁对谁说了什么。若问题已有人回答，或点名问的是别人，只补充自己亲历的差异或当下反应。没有新信息时，一个动作就够了。',
  correction: '对方在纠正理解。按更正后的意思接话，已被否定的猜测不要继续当作事实。',
  action: '对方只写了动作。回应你能察觉的变化，别把动作读成台词，也别替对方断定动机。',
  brief: '对方只作简短回应，结合上文判断是在应声还是告别。能简短回应就收住，别强开新话题。',
  boundary: '对方已划出界限，尊重停顿或转题，别换个说法继续追问。',
  question: '先回应问题本身。若不愿答，可按性格回避或拒绝，别复述问题。',
  repeatedQuestion: '你已连续两次以问句结尾。这次优先给出自己的反应或决定，避免继续盘问。',
};

export function dialogueRhythm(input: string, previous: readonly string[], followUp = false): string {
  const turn = input
    .trim()
    .replace(/[「」“”]/gu, '')
    .trim();
  const rules = [
    '接住对方刚表达的具体意思，用自己的措辞回应。顾及彼此熟悉程度和你手头的事，允许不同意、犹豫或改变主意。关系变化要有经过。',
    '说到对方能接话的地方就停，给彼此留出反应的时间。',
  ];
  if (followUp) rules.push(RHYTHM_VARIANTS.followUp);
  if (/^(?:嗯+|哦+|好(?:的|吧)?|行|知道了|没事|谢谢|晚安|再见|噢+|唉|[.…]+|ok|thanks)[，,。.!！…~～ ]*$/iu.test(turn)) {
    rules.push(RHYTHM_VARIANTS.brief);
  } else if (
    /(?:^|[，。！,\s])(?:我(?:现在|暂时|今天)?|咱们|我们)?(?:不想说|不想聊|别再问|别问了|到此为止|别提了|不要再问|不方便说|换个话题|让我静静|先不谈)/u.test(
      turn,
    )
  ) {
    rules.push(RHYTHM_VARIANTS.boundary);
  } else if (/^(?:你误会了|我说的是|我指的是|我没这么说|不是[，,]我(?:是说|说的是))/u.test(turn)) {
    rules.push(RHYTHM_VARIANTS.correction);
  } else if (/^#.+/u.test(turn) && turn.split('\n').every((line) => !line.trim() || line.trim().startsWith('#'))) {
    rules.push(RHYTHM_VARIANTS.action);
  } else if (!followUp && /[？?]$/u.test(turn)) {
    rules.push(RHYTHM_VARIANTS.question);
  }
  if (previous.length >= 2 && previous.slice(-2).every((s) => /[？?][」”"’）)\s]*$/u.test(s.trim()))) {
    rules.push(RHYTHM_VARIANTS.repeatedQuestion);
  } else rules.push('只有缺少关键信息才需要澄清，不必每轮反问。');
  return rules.join('\n');
}
