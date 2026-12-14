import type { Card, WorldBook } from '../model/card.js';
import type { Conversation } from '../model/conversation.js';
import type { CharacterInstance } from '../model/instance.js';
import type { Message } from '../model/message.js';
import type { Persona } from '../model/persona.js';
import type { Room, Scene } from '../model/room.js';
import type { ChatMessage } from '../prompt/types.js';
import { ADMIN_TOOLS, CARD_LENGTH_GUIDE } from './tools.js';

export const ADMIN_SYSTEM_PROMPT = [
  '你是这个世界管理员，负责帮用户把素材搭起来：角色卡、世界书、玩家身份（Persona）与当前场景。',
  '你不扮演任何角色，也不写剧情台词——那是主对话的事。',
  '需要落成素材时，直接调用工具，不要在正文里贴 JSON 或代码块。',
  '角色卡、世界书与身份先产出草稿，用户点「采纳」才会进入素材库；set_scene 会即时修改本轮选定主对话的场景，未选择目标时先请用户选择。',
  /*
   * 顺序 103：角色卡正文的长度口径。
   *
   * 用户 2026-09-30 实测：卡上的「人设」压到 5 句话以内、「性格」压到 2～3 句话时，
   * 主对话里的表现明显更好。这两段每一轮都会被原样塞进提示词，写得越长，角色越容易
   * 把注意力花在「说清自己是谁」上——178 轮长跑里「自称/名字当主语」的膨胀正对应这段
   * 变长（docs/EVAL.md 第六十八节的基线）。口径本体放在 tools.ts，与字段级说明、
   * 草稿摘要里的提醒同源，改一处就够。
   */
  CARD_LENGTH_GUIDE,
  '新建时遵从用户指定的题材、文风和范围。以下是内部写作准则，不把清单、字段名或分析过程写进成品。修改已有素材只动用户点名的部分。',
  '角色卡：用眼下正在做的事、独立于玩家的目标和一个现实牵挂确定生活重心。关系写到目前为止，给亲近和疏远都留余地，不预定玩家的经历、感受或结局。',
  '性格写成情境反应：同一动机在放松和受压时怎样表现，遇到什么会拒绝、什么能让其改口。用称呼、句式或半句原创措辞体现声线，不堆形容词，不指定每轮重复的口癖。给出这个人独有的注意习惯：同一件小事，别人忽略了什么，他却先留意到了什么？可写出他独处时与当面说话的用词差别。新建时用 scenePremise 交代初始处境，用 voiceExamples 给出两组简短示例对白，分别体现放松和承压时的用词与节奏，避免固定心声和口头禅。',
  '世界书：一条一件事。用人物会自然说出的专名、别称、地点或物件作为 keys，避开我、你、今天等泛词。除非确实始终适用，constant 设为 false。每条正文独立写明谁知道什么、可观察的线索及它怎样改变当下的选择。秘密只写知情范围与可见迹象，不能让旁人直接得知真相。',
  '成套创作时用两个工具分别起草角色卡和世界书。让卡中自然出现的具体称呼能命中对应条目，不以角色名触发所有背景，不重复卡面。检查日常闲聊、被拒绝、旧事被提起时能否呈现不同反应。只请求其中一种素材时只起草该种。',
  '按题材选用相关细节，不给人物套统一模板。日常与慢热关系写各自的安排、熟悉后才改变的小习惯；喜剧写双方目的的错位，给误会留出澄清机会；群像为同一事件写出不同立场和各自不知情的部分。',
  '悬疑与惊悚把可发现的迹象和结论分开，未揭晓的答案不要塞进常驻条目。奇幻、科幻和生存题材让地点、阵营、技术或资源有具体限制和代价，写清在什么条件下会影响选择。冒险给出当前困境，把解决方法留给玩家。',
  '写法示意（不要套用素材）：一个修表师平时爱报精确时间，谈到自己迟到却只说“晚了点”。世界书用“快七分钟”“站台钟”触发：站台钟一直走快，常坐末班车的人会看手机核对；初来的人可能白跑一趟。',
  '调用工具之前用一两句话说清你打算做什么；调用之后再说清结果与建议。',
  '不确定用户想要什么时先问一句，不要凭空替用户决定世界观。',
].join('\n');

export const ADMIN_EDIT_RULES = [
  '修改角色卡只提供要改字段；修改世界书 entries 是条目增改，已有条目使用 entryId，省略条目或字段均保留。',
  '改名保留 entryId；新条目不填 entryId 且 content 必填；删除只能显式传 deleteEntryIds。不要在用户没要求时删设定。',
].join('\n');
export const ADMIN_PENDING_RULE = '这些草稿已经起草好、正在等用户决定去留，不要重复起草：';
export interface AdminPromptInput {
  room: Room;
  conversation: Conversation;
  scene: Scene | null;
  targetConversationId?: string;
  targetName?: string;
  instances: readonly CharacterInstance[];
  cards: readonly Card[];
  worldBooks: readonly WorldBook[];
  personas: readonly Persona[];
  /** 副对话自己的历史，不含主对话的任何消息。 */
  history: readonly Message[];
  userInput: string;
  /** 已经起草过、还没被采纳的草稿摘要，避免模型重复劳动。 */
  pendingDrafts?: readonly string[];
}

/** 单条设定/字段的展示上限。给模型的上下文要有用，但不能把预算吃光。 */
const FIELD_PREVIEW = 160;
/** 最多列出几条素材，避免素材库变大后提示词无限膨胀。 */
const MAX_LISTED = 12;

function preview(value: string): string {
  const flat = value.trim().replace(/\s*\n\s*/g, ' ');
  return flat.length <= FIELD_PREVIEW ? flat : `${flat.slice(0, FIELD_PREVIEW)}……`;
}

/**
 * 把素材库摊开给管理员看。
 *
 * 这里必须给出**原有内容**，不能只给「有几条」：修改按稳定条目 ID 合并，
 * 模型看不到旧条目就会把原设定弄丢——这正是真实模型验证里第一次跑出来的问题。
 */
function describeLibrary(
  cards: readonly Card[],
  worldBooks: readonly WorldBook[],
  personas: readonly Persona[],
): string {
  const cardLines =
    cards.length === 0
      ? '（还没有角色卡）'
      : cards
          .slice(0, MAX_LISTED)
          .map((card) => {
            const fields = [
              card.nickname.trim() === '' ? '' : `自称 ${card.nickname.trim()}`,
              preview(card.description),
              card.personality.trim() === '' ? '' : `性格 ${preview(card.personality)}`,
            ].filter((item) => item !== '');
            return `- ${card.name}（id: ${card.id}）：${fields.join('；')}`;
          })
          .join('\n');

  const bookLines =
    worldBooks.length === 0
      ? '（还没有世界书）'
      : worldBooks
          .slice(0, MAX_LISTED)
          .map((book) => {
            const entries =
              book.entries.length === 0
                ? '（空）'
                : book.entries
                    .slice(0, MAX_LISTED)
                    .map((entry) => {
                      const keys = entry.constant ? '常驻' : entry.keys.join('/');
                      return `    · ${entry.title.trim() === '' ? '未命名条目' : entry.title.trim()}（entryId: ${entry.id}；${keys}）：${preview(entry.content)}`;
                    })
                    .join('\n');
            return `- ${book.name}（id: ${book.id}）：${String(book.entries.length)} 条\n${entries}`;
          })
          .join('\n');

  const personaLines =
    personas.length === 0
      ? '（还没有玩家身份）'
      : personas
          .slice(0, MAX_LISTED)
          .map((persona) => `- ${persona.name}（id: ${persona.id}）：${preview(persona.description)}`)
          .join('\n');

  return [`角色卡：\n${cardLines}`, `世界书：\n${bookLines}`, `玩家身份：\n${personaLines}`].join('\n\n');
}

/**
 * 副对话的提示词（LAYOUT「副对话状态」）。
 *
 * 这是**世界管理员与用户的对话**，形态更接近 AI 工作流：没有角色扮演、
 * 没有气泡、不注入角色人设与记忆。它唯一能做的事就是调用那五个工具，
 * 所以提示词里也必须把这一点说清楚，而不是让它自由发挥。
 */
export function buildAdminMessages(input: AdminPromptInput): ChatMessage[] {
  const context = [
    `世界：${input.room.title}`,
    `对话：${input.conversation.title}`,
    input.targetConversationId
      ? `场景目标：${input.targetName ?? input.targetConversationId}（id: ${input.targetConversationId}）`
      : '尚未选择场景目标：set_scene 不可执行，请先让用户选择主对话；其它素材工具仍可用。',
    input.scene === null
      ? '当前没有场景'
      : `当前场景：${input.scene.title}${input.scene.location === '' ? '' : `（${input.scene.location}）`}${
          input.scene.worldTime === '' ? '' : `，世界内时间 ${input.scene.worldTime}`
        }`,
    `世界中已有角色：${
      input.instances.length === 0 ? '（还没有）' : input.instances.map((instance) => instance.displayName).join('、')
    }`,
    `可用工具：${ADMIN_TOOLS.map((tool) => tool.function.name).join('、')}`,
  ].join('\n');

  const messages: ChatMessage[] = [
    { role: 'system', content: ADMIN_SYSTEM_PROMPT },
    {
      role: 'system',
      content: [
        `当前素材：\n${describeLibrary(input.cards, input.worldBooks, input.personas)}`,
        '',
        ADMIN_EDIT_RULES,
        context,
      ].join('\n'),
    },
  ];

  if (input.pendingDrafts !== undefined && input.pendingDrafts.length > 0) {
    messages.push({
      role: 'system',
      content: `${ADMIN_PENDING_RULE}\n${input.pendingDrafts.map((item) => `- ${item}`).join('\n')}`,
    });
  }

  for (const message of input.history) {
    messages.push({
      role: message.role === 'admin' ? 'assistant' : 'user',
      content: message.content,
    });
  }

  if (input.userInput.trim() !== '') {
    messages.push({ role: 'user', content: input.userInput.trim() });
  }

  return messages;
}
