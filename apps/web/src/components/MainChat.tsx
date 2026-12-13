import {
  type CastName,
  type CharacterInstance,
  type Conversation,
  type ConversationId,
  type ConversationModes,
  DEFAULT_HISTORY_NEAR_WINDOW,
  historyPolicyOf,
  type InstanceId,
  type Message,
  type MessageId,
  type ReplyLength,
  replyLengthOf,
  type Scene,
  type SignatureOwner,
  speakerLimitOf,
  unlimitedModeOf,
} from '@dramatis/core';
import {
  type MouseEvent,
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { BusyContext } from '../lib/busy-context';
import { type ChatSend, useChatDraft } from '../lib/chat-draft';
import { useChatViewportVisibility } from '../lib/chat-visibility';
import { countRender } from '../lib/render-count';
import { isNearBottom } from '../lib/scroll';
import { useCoarsePointer } from '../lib/viewport';
import { Composer } from './Composer';
import { IconPlus, IconScene } from './Icons';
import { type MessageHandlers, MessageList } from './MessageItem';
import { Inspiration } from './ReplyTools';
import { StreamingBubble } from './StreamingBubble';
import { WebBridgePanel, type WebBridgeState } from './WebBridgePanel';

/**
 * 没有角色卡素材时的空签名（顺序 79）。
 *
 * 做成模块级常量而不是 `[]`：`MessageList` 是按引用比较的 `memo`，每次渲染造新数组
 * 会让几百条消息全部重画。
 */
const EMPTY_SIGNATURES: readonly SignatureOwner[] = [];

interface Props {
  conversation: Conversation;
  scene: Scene | null;
  messages: Message[];
  cast: CharacterInstance[];
  avatars: Readonly<Record<string, string | null>>;
  busy: boolean;
  ready: boolean;
  /** 已归档的对话只用于回顾，不能再说话。 */
  archived: boolean;
  /**
   * 从记忆面板「跳到原句」时亮一下的那条消息（T11）。
   *
   * 带上 `seq` 是为了让「同一条记忆连点两次」也能重新高亮一次——
   * 只比 id 的话第二次点击什么都不发生，用户会以为按钮坏了。
   * 它只负责滚动与高亮，不改数据。
   */
  focus?: FocusRequest | null;
  onFocusConsumed?: (seq: number, found: boolean) => void;
  /**
   * 手机顶栏点角色条时递进来的「把这段文字插到光标处」（用户 2026-09-24 要求）。
   *
   * 带 `seq` 的理由与 `focus` 一样：同一个名字连点两次，第二次也要真的插进去。
   * 只插文字、不改任何数据——插进去之后用户自己接着写，或直接发送。
   */
  insertRequest?: { text: string; seq: number } | null;
  /** 心理活动是否默认展开（个性化里可改；默认收起）。 */
  showIntent?: boolean;
  /** 网页版桥接：非 null 时正等着用户把网页版的输出贴回来。 */
  bridge?: WebBridgeState | null;
  /** 没配 API Key：这一轮的提示词要用户自己贴到网页版。 */
  manualMode?: boolean;
  onConfigureDeepSeekKey?: () => void;
  onBridgeReply?: (text: string) => void;
  onBridgeAnalysis?: (text: string) => void;
  onBridgeSkip?: () => void;
  onSend: ChatSend;
  draftScope?: string;
  onStop: () => void;
  onActor?: (id: InstanceId) => void;
  storyTools?: React.ReactNode;
  onSuggest?: (signal: AbortSignal) => Promise<string[]>;
  onRegenerate: (id: MessageId, option?: string | number) => void;
  onEdit: (id: MessageId, content: string) => void | Promise<void>;
  onDelete: (id: MessageId) => void;
  /** 改对话模式：传要改的那几个字段（对话级，落 `ConversationModes`）。 */
  onChangeModes: (patch: Partial<ConversationModes>) => void;
  /**
   * 无限制模式的正文（仓库里固定一份，所有对话共用；用户 2026-09-26 裁定，顺序 92）。
   *
   * 正文在 `apps/web/src/prompt/unlimited-preset.txt`，会被编译进公开可下载的 JS——这是
   * 用户明确接受的取舍（早先版本为了保密把它挪进本机库，本批又搬了回来，来龙去脉写在
   * `packages/core/src/prompt/unlimited.ts` 与 `apps/web/src/prompt/unlimitedPreset.ts`）。
   * 这里只用它判断「配没配好」，不渲染正文、不给编辑口。
   */
  unlimitedPrompt: string;
  onOpenScene: () => void;
  /** 从右栏把角色拖进来：进入当前场景。 */
  onDropInstance: (id: InstanceId) => void;
  /** 改归属：这条其实是别人说的（T18）。 */
  onReassign: (id: MessageId, instanceId: InstanceId) => void;
  /**
   * 每个角色「只有他写过」的说法（顺序 79）。App 里 `useMemo` 造好，
   * 用来提示「这条回复里有别人的东西」，只透传给消息列表。
   */
  signatures?: readonly SignatureOwner[];
}

/** 「跳到原句」的一次请求：`seq` 让重复点击同一条也能再闪一次。 */
export interface FocusRequest {
  id: MessageId;
  seq: number;
  conversationId: ConversationId;
  /** True after navigation has finished loading the requested conversation. */
  settled?: boolean;
}

const MODE_OPTIONS: Array<{
  key: string;
  label: string;
  note: string;
  read: (modes: ConversationModes) => boolean;
  write: (checked: boolean) => Partial<ConversationModes>;
}> = [
  {
    key: 'playerFirst',
    label: '角色等我先说',
    note: '所有角色都必须在你发言之后才能接话',
    read: (modes) => modes.playerFirst === true,
    write: (checked) => ({ playerFirst: checked }),
  },
  {
    key: 'silent',
    label: '静默模式',
    note: '你连续说话期间，其他角色只能做动作，不能开口',
    read: (modes) => modes.silent === true,
    write: (checked) => ({ silent: checked }),
  },
  {
    key: 'intentFirst',
    label: '意图先行',
    note: '发言前先花一次便宜调用判断「这一轮谁开口、他想做什么」；关掉可以省一次调用',
    // 老数据里没有 intentFirst 这个字段，缺省视为开
    read: (modes) => modes.intentFirst !== false,
    write: (checked) => ({ intentFirst: checked }),
  },
  {
    key: 'historyMode',
    label: '场记覆盖后收起远处原文',
    note: `已被场记压过、又不在最近 ${String(DEFAULT_HISTORY_NEAR_WINDOW)} 条里的原文不再逐条带给模型，由场记、章节与记忆代表；你提到关键词时会取回原文。关掉就是原文全带（超出窗口才从最旧的丢）`,
    read: (modes) => historyPolicyOf(modes).mode === 'recap-aware',
    write: (checked) => ({ historyMode: checked ? 'recap-aware' : 'full' }),
  },
  /*
   * 无限制模式（用户 2026-09-25 点名；2026-09-26 追加「不可更改、不可阅读」，
   * 同日又裁定「仓库里固定一份，所有对话共用」＝顺序 92）。
   *
   * 它替换了原来那个「高级系统提示 · 当前对话」输入框：提示词不再一条对话一份地手打，
   * 而是**仓库里的一份固定正文**（`apps/web/src/prompt/unlimited-preset.txt`，
   * 经 `prompt/unlimitedPreset.ts` 读成字符串）。这里只留一个**对话级**开关，与其它模式一致；
   * 正文的编辑口、显示口、字数都不给（用户要求不可更改、不可阅读）。
   *
   * 正文为空（仓库里那份文件还没填）时开关照常显示，但不会改变提示词（下面会说明一句）。
   */
  {
    key: 'unlimited',
    label: '无限制模式',
    note: '把内置的那段提示词整块加进这条对话的系统提示（不可丢弃，预算紧张时也不让位）',
    read: (modes) => unlimitedModeOf(modes),
    write: (checked) => ({ unlimited: checked }),
  },
];

/**
 * 回答长度（顺序 67e，用户点名）。
 *
 * 178 轮真实模型长跑里，回复从平均 171 字涨到 325 字，而且越写越像旁白。
 * 长度不能靠硬截断收拾（那会切掉半句话），所以给用户三个档位，
 * 由提示词里的规则去管；缺省「标准」与老数据一致。
 */
const REPLY_LENGTH_OPTIONS: Array<{ value: ReplyLength; label: string; note: string }> = [
  { value: 'short', label: '偏短', note: '两三句、60 字以内，节奏快' },
  { value: 'normal', label: '标准', note: '三到五句、150 字以内（默认）' },
  { value: 'long', label: '偏长', note: '可以写到 400 字，适合铺陈场景' },
];

const SPEAKER_LIMIT_OPTIONS = [
  { value: 1, label: '1 人' },
  { value: 2, label: '2 人（默认）' },
  { value: 3, label: '3 人' },
] as const;

function shorten(text: string, max: number): string {
  const trimmed = text.trim().replace(/\s*\n\s*/g, ' ');
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max)}……`;
}

/**
 * 一条回复的用量。
 *
 * 显示成「提示 1.2k / 输出 240」而不是一个总数：BYOK 用户看的是钱，
 * 输入与输出的单价常常不一样（P3-7）。
 */
function formatUsage(usage: Message['usage']): string {
  if (usage === undefined) return '';
  const compact = (value: number): string => (value >= 1000 ? `${(value / 1000).toFixed(1)}k` : String(value));
  return `提示 ${compact(usage.promptTokens)} / 输出 ${compact(usage.completionTokens)} token`;
}

/**
 * 手机上按住多久算「长按」（毫秒）。
 *
 * 450 是折中：再短会和「想滚动却按到了」打架，再长用户会以为没反应。
 * 桌面的右键不需要这个值——`contextmenu` 是浏览器直接给的。
 */
const LONG_PRESS_MS = 450;

/** Read the current preference for every jump, including changes while the chat stays open. */
export function scrollChatTo(target: Pick<HTMLElement, 'scrollTo'>, top: number, instant = false): void {
  const reducedMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  target.scrollTo({ top, behavior: instant || reducedMotion ? 'auto' : 'smooth' });
}

/**
 * 输入区「＋」里的便捷指令（用户 2026-09-21 要求）。
 *
 * 背景：`#` 在 Dramatis 里是「这一段是动作、不是台词」的标记（LAYOUT 规格），
 * 但玩家得先知道有这回事才会用——把写法直接摆进菜单，点一下即插入，
 * 光标落在标记之后，接着写就行。
 *
 * `caret` 是插入后光标该停的位置（相对插入内容开头）：`#` 之后是 1，
 * 引号要落在两个引号**中间**所以也是 1。
 */
const QUICK_COMMANDS: { label: string; insert: string; caret: number; note: string }[] = [
  { label: '# 动作', insert: '#', caret: 1, note: '后面写你要做的事；动作不进气泡，和台词分开' },
  { label: '「台词」', insert: '「」', caret: 1, note: '光标落在引号中间，写你要说的话' },
];

/**
 * 主对话（LAYOUT「主对话状态」）。
 *
 * 形态是**群聊**：圆形头像、名字、聊天气泡，动作另起一段且不进气泡。
 * 输入区底部那排按钮是规格里点名要有的：加号设置对话模式，场景设置与切换。
 *
 * 顺序 59 之后它自己不再拿流式文本：正在生成的那条由 `StreamingBubble` 订阅 store 自己画，
 * 已落盘的消息由 `MessageList`（memo）画——输入框打字、token 到达都不再重画整个列表。
 */
function MainChatImpl({
  conversation,
  scene,
  messages,
  cast,
  avatars,
  busy,
  ready,
  archived,
  focus = null,
  onFocusConsumed,
  insertRequest = null,
  showIntent = false,
  bridge = null,
  manualMode = false,
  onBridgeReply,
  onBridgeAnalysis,
  onBridgeSkip,
  onSend,
  draftScope,
  onStop,
  onActor,
  storyTools,
  onSuggest,
  onRegenerate,
  onEdit,
  onDelete,
  onChangeModes,
  unlimitedPrompt,
  onOpenScene,
  onDropInstance,
  onReassign,
  signatures,
  onConfigureDeepSeekKey,
}: Props) {
  countRender('MainChat');
  const coarsePointer = useCoarsePointer();
  /**
   * 消息列表只要「谁在场、叫什么」（顺序 62）。
   *
   * `cast` 是角色实例数组，而实例的情绪/关系**每轮都会被后台分析改写**——
   * 一改就是新数组，600 条消息跟着重画一遍（实测一轮 36 次整表重画）。
   * 名字没变时这里保持同一个引用，`MessageList` 的 memo 才拦得住。
   */
  const castKey = cast.map((member) => `${member.id}:${member.displayName}`).join('|');
  // biome-ignore lint/correctness/useExhaustiveDependencies: 故意的——只在名字变了时才换引用
  const castNames = useMemo<CastName[]>(
    () => cast.map((member) => ({ id: member.id, displayName: member.displayName })),
    [castKey],
  );
  const {
    input,
    setInput,
    submit: submitDraft,
    notice: sendNotice,
  } = useChatDraft(draftScope ?? conversation.id, onSend);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const { visible, visibleRef, scrollVisibility } = useChatViewportVisibility(bodyRef, inputRef, conversation.id);
  const consumedFocus = useRef<number | null>(null);
  const consumedInsert = useRef<number | null>(null);
  const highlightTimer = useRef<number | null>(null);
  const [editingId, setEditingId] = useState<MessageId | null>(null);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const modeMenuId = useId();
  const modeTriggerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!modeMenuOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented || !visibleRef.current) return;
      setModeMenuOpen(false);
      modeTriggerRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [modeMenuOpen, visibleRef]);
  /**
   * 无限制模式的正文是**仓库里固定的一份**（顺序 92），而且用户 2026-09-26 明说了两件事：
   * 词已经设定好、**不可更改**；内容**不可阅读**。
   *
   * 所以这里既不留编辑框，也不显示正文，**连字数都不显示**——只说明配没配好。
   * 装配那一侧由 `useTurnRunner` 直接取同一个常量，界面不参与。
   */
  const unlimitedReady = unlimitedPrompt.trim() !== '';
  /**
   * 旧版「高级系统提示 · 当前对话」（顺序 67e 的输入框）还留着内容的证据。
   *
   * 界面不再提供编辑入口，但那段文字**仍然在装配**——用户当初写下的要求不该因为
   * 一次界面重构就悄悄失效。留着就说明一句，并给一个显式的清空入口。
   */
  const legacyAdvancedPrompt = conversation.modes.advancedSystemPrompt?.trim() ?? '';
  const [dragOver, setDragOver] = useState(false);
  const [highlightId, setHighlightId] = useState<MessageId | null>(null);
  /**
   * 右键 / 长按打开的那张小菜单（用户 2026-09-21 的要求）。
   *
   * 桌面：右键任意一条消息 → 菜单；鼠标悬停也会露出几个常用操作。
   * 手机：长按（iOS 走触摸计时，安卓的右键事件就是长按）。
   * 菜单里除了编辑/删除/重抽，还带 Token 用量——那行字以前常驻在气泡下面，太抢眼。
   */
  const [menuFor, setMenuFor] = useState<MessageId | null>(null);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const pressTimer = useRef<number | null>(null);
  /** 长按那一刻手指在哪：菜单就开在那儿，闭着眼睛也知道自己按的是哪条。 */
  const pressPoint = useRef({ x: 0, y: 0 });

  /**
   * 长按之后浏览器还会补一次 click；不吞掉它，刚打开的菜单会被
   * 上面那个「点任意处关闭」立刻收走，用户看到的就是「长按没反应」。
   */
  const swallowNextClick = useRef(false);

  const openMenu = useCallback(
    (id: MessageId, x: number, y: number): void => {
      if (!visibleRef.current) return;
      setMenuFor(id);
      setMenuAt({ x, y });
    },
    [visibleRef],
  );
  const closeMenu = useCallback((): void => {
    setMenuFor(null);
    setMenuAt(null);
  }, []);

  /*
   * 菜单挂在 body 上（聊天气泡住在滚动容器里，绝对定位会被那块 `overflow` 裁掉——
   * 实测最下面那条消息的菜单整个看不见，量出来的坐标是对的，人在屏幕上找不到它）。
   * 既然挂出来了，就得自己保证它不出屏：量一次实际尺寸，推回可视区。
   */
  useLayoutEffect(() => {
    const node = menuRef.current;
    if (menuFor === null || menuAt === null || node === null) return;

    const rect = node.getBoundingClientRect();
    const margin = 8;
    let dx = 0;
    let dy = 0;
    if (rect.right > window.innerWidth - margin) dx = window.innerWidth - margin - rect.right;
    if (rect.left + dx < margin) dx = margin - (rect.left + dx);
    if (rect.bottom > window.innerHeight - margin) dy = window.innerHeight - margin - rect.bottom;
    if (rect.top + dy < margin) dy = margin - (rect.top + dy);
    if (dx === 0 && dy === 0) return;

    setMenuAt({ x: menuAt.x + dx, y: menuAt.y + dy });
  }, [menuFor, menuAt]);

  /** 手指一移开或一滑动就取消：那是在滚动，不是长按。 */
  const cancelPress = useCallback((): void => {
    if (pressTimer.current === null) return;
    window.clearTimeout(pressTimer.current);
    pressTimer.current = null;
  }, []);

  /** 长按开始计时。安卓上长按也会派发 contextmenu，两条路都开同一个菜单，重复无副作用。 */
  const startPress = useCallback(
    (id: MessageId, x: number, y: number): void => {
      cancelPress();
      pressPoint.current = { x, y };
      pressTimer.current = window.setTimeout(() => {
        pressTimer.current = null;
        swallowNextClick.current = true;
        openMenu(id, pressPoint.current.x, pressPoint.current.y);
      }, LONG_PRESS_MS);
    },
    [cancelPress, openMenu],
  );

  const swallowClick = useCallback((event: MouseEvent<HTMLElement>): void => {
    if (!swallowNextClick.current) return;
    swallowNextClick.current = false;
    event.preventDefault();
    event.stopPropagation();
  }, []);

  // 组件卸载（切对话 / 切账户）时别把计时器留着，否则它会在后台开一个已经没人看的菜单
  useEffect(
    () => () => {
      if (pressTimer.current !== null) window.clearTimeout(pressTimer.current);
      if (highlightTimer.current !== null) window.clearTimeout(highlightTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (menuFor === null) return;
    /*
     * 点菜单里面不算「点外面」：菜单里有个下拉（改归属），选它的时候
     * 不能让菜单先自己关掉。以前靠菜单上的 stopPropagation，那会在
     * 一个纯容器 div 上挂 onClick——a11y 规则会报，也没必要。
     */
    const onAnyClick = (event: globalThis.MouseEvent): void => {
      const target = event.target;
      if (target instanceof Element && target.closest('.row-menu') !== null) return;
      setMenuFor(null);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setMenuFor(null);
    };
    window.addEventListener('click', onAnyClick);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', onAnyClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuFor]);
  useEffect(() => {
    if (visible) return;
    cancelPress();
    closeMenu();
    setModeMenuOpen(false);
    setDragOver(false);
    swallowNextClick.current = false;
  }, [visible, cancelPress, closeMenu]);

  /*
   * 输入框跟着字数长高（最多 200px，再多就自己滚）。
   * 长度交给浏览器量（scrollHeight），不自己算行数——换行、中英文混排、
   * 手机上的软键盘都会影响实际高度，只有它自己知道。
   */
  // biome-ignore lint/correctness/useExhaustiveDependencies: 这里就是要跟着 input 重跑；它读的是 DOM 量出来的高度，代码里不出现 input 的值
  useEffect(() => {
    const node = inputRef.current;
    if (node === null) return;
    node.style.height = 'auto';
    node.style.height = `${String(Math.min(node.scrollHeight, 200))}px`;
  }, [input]);

  /*
   * 新消息落下来时要不要跟到底部（审计 B17）。
   *
   * 以前是无条件滚到底：用户往上翻着看旧剧情，后台一条消息落库就被拽回底部。
   * 现在只在「本来就贴着底部（80px 内）」或「是自己刚发的那句」时跟；否则只亮一个
   * 「有新消息」的小按钮，点了再下去。流式长出来的那部分由 StreamingBubble 自己按同样的规矩跟。
   */
  const nearBottomRef = useRef(true);
  const [readingHistory, setReadingHistory] = useState(false);
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const [hasNewBelow, setHasNewBelow] = useState(false);
  const onBodyScroll = useCallback(() => {
    const node = bodyRef.current;
    if (node === null || !visibleRef.current) return;
    const near = isNearBottom(node);
    nearBottomRef.current = near;
    setAwayFromBottom(!near);
    // A located message within the ordinary follow threshold still counts as reading.
    // Manual scrolling all the way to the bottom explicitly resumes following.
    if (node.scrollHeight - node.clientHeight - node.scrollTop <= 2) {
      setReadingHistory(false);
      setHasNewBelow(false);
    } else if (near && !readingHistory) setHasNewBelow(false);
  }, [visibleRef, readingHistory]);
  const jumpToBottom = useCallback(() => {
    if (!visibleRef.current) return;
    nearBottomRef.current = true;
    setReadingHistory(false);
    setAwayFromBottom(false);
    setHasNewBelow(false);
    const node = bodyRef.current;
    if (node !== null) scrollChatTo(node, node.scrollHeight);
  }, [visibleRef]);

  const lastMessage = messages[messages.length - 1];
  const lastMessageKey = lastMessage === undefined ? '' : `${lastMessage.id}:${String(lastMessage.content.length)}`;
  const lastIsPlayer = lastMessage?.role === 'player';
  const conversationKeyRef = useRef<string | null>(null);
  const lastMessageKeyRef = useRef<string | null>(null);
  // Decide follow mode before post-commit scroll events can measure the newly enlarged history.
  useLayoutEffect(() => {
    const switched = conversationKeyRef.current !== conversation.id;
    const changed = lastMessageKeyRef.current !== lastMessageKey;
    conversationKeyRef.current = conversation.id;
    lastMessageKeyRef.current = lastMessageKey;
    const node = bodyRef.current;
    if (node === null) return;
    if (!visibleRef.current) {
      if (lastMessageKey !== '' && changed) {
        if (!readingHistory && scrollVisibility.followHiddenRef.current === true) node.scrollTop = node.scrollHeight;
        else setHasNewBelow(true);
      }
      return;
    }
    if (switched) {
      nearBottomRef.current = true;
      setReadingHistory(false);
      setAwayFromBottom(false);
      setHasNewBelow(false);
    }
    if (lastMessageKey === '' || (!switched && !changed)) return;
    // 定位请求还没消费时，让定位效应掌管滚动。
    if (focus?.conversationId === conversation.id && consumedFocus.current !== focus.seq) return;
    if (switched || (!readingHistory && !awayFromBottom && (lastIsPlayer || nearBottomRef.current))) {
      nearBottomRef.current = true;
      setReadingHistory(false);
      setAwayFromBottom(false);
      setHasNewBelow(false);
      scrollChatTo(node, node.scrollHeight, switched);
      return;
    }
    setHasNewBelow(true);
  }, [
    lastMessageKey,
    lastIsPlayer,
    focus,
    conversation.id,
    awayFromBottom,
    visibleRef,
    scrollVisibility,
    readingHistory,
  ]);

  /**
   * 跳到原句（T11）。
   *
   * 高亮的时长是刻意的：闪一下就走，用户看得到「就是这一条」，
   * 又不会让整屏一直有人在发光。
   */
  // biome-ignore lint/correctness/useExhaustiveDependencies: messages 变化表示延迟加载的目标节点可能刚挂载，需要重试 DOM 定位。
  useEffect(() => {
    if (!visible || focus === null || focus.conversationId !== conversation.id || consumedFocus.current === focus.seq) {
      return;
    }
    const body = bodyRef.current;
    const node = Array.from(body?.querySelectorAll<HTMLElement>('[data-message-id]') ?? []).find(
      (message) => message.dataset.messageId === focus.id,
    );
    if (body === null) return;
    // A pending navigation may not have loaded its messages yet.
    if (node === undefined && focus.settled !== true) return;
    consumedFocus.current = focus.seq;
    conversationKeyRef.current = conversation.id;
    lastMessageKeyRef.current = lastMessageKey;
    onFocusConsumed?.(focus.seq, node !== undefined);
    if (node === undefined) return;
    nearBottomRef.current = false;
    setReadingHistory(true);
    setAwayFromBottom(true);
    setHasNewBelow(false);
    const rect = node.getBoundingClientRect();
    const top = body.scrollTop + rect.top - body.getBoundingClientRect().top - (body.clientHeight - rect.height) / 2;
    scrollChatTo(body, Math.max(0, top), true);
    setHighlightId(focus.id);
    if (highlightTimer.current !== null) window.clearTimeout(highlightTimer.current);
    highlightTimer.current = window.setTimeout(() => setHighlightId(null), 2600);
  }, [focus, messages, conversation.id, onFocusConsumed, visible, lastMessageKey]);

  /*
   * 只有最后一条角色回复可以重抽：更早的回复换掉之后，后面那些回复是照着旧版本说的，
   * 整条线就自相矛盾了。顺序 97 只保证同一轮里其他人的回复**不再被连带删掉**，
   * 不改变这条入口限制。
   */
  const latest = messages.at(-1);
  const lastCharacterId = latest?.role === 'character' ? latest.id : null;

  const submit = (): void => {
    if (!ready || busy || archived || bridge !== null) return;
    void submitDraft();
  };

  /**
   * 把一段标记插到光标处（「＋」里的便捷指令用它）。
   *
   * 光标是**插在中间**而不是扔到最后：点「# 动作」的人下一步就是写字，
   * 让他还要再按一下方向键属于没做完。
   */
  const insertAtCursor = (text: string, caretOffset: number): void => {
    const node = inputRef.current;
    const start = node?.selectionStart ?? input.length;
    const end = node?.selectionEnd ?? input.length;
    setInput(`${input.slice(0, start)}${text}${input.slice(end)}`);
    setModeMenuOpen(false);
    window.requestAnimationFrame(() => {
      const target = inputRef.current;
      if (target === null || !visibleRef.current) return;
      target.focus({ preventScroll: true });
      target.setSelectionRange(start + caretOffset, start + caretOffset);
    });
  };

  /*
   * 顶栏角色条点一下 → 把名字插到光标处（用户 2026-09-24 要求）。
   *
   * 插完**聚焦输入框并把光标放在名字后面**：下一步就是写你要问他的那句话，
   * 不该再让人点一下输入框。`insertRequest` 换了引用才跑，所以同一个名字连点两次
   * 也会插两次（`seq` 由 App 递增）。
   */
  // biome-ignore lint/correctness/useExhaustiveDependencies: 只在请求变化时插一次；把 input 放进依赖会因为「插入本身改了 input」而自己触发自己
  useEffect(() => {
    if (!visible || insertRequest === null || consumedInsert.current === insertRequest.seq) return;
    consumedInsert.current = insertRequest.seq;
    const node = inputRef.current;
    const start = node?.selectionStart ?? input.length;
    const end = node?.selectionEnd ?? input.length;
    setInput(`${input.slice(0, start)}${insertRequest.text}${input.slice(end)}`);
    window.requestAnimationFrame(() => {
      const target = inputRef.current;
      if (target === null || !visibleRef.current) return;
      target.focus({ preventScroll: true });
      const caret = start + insertRequest.text.length;
      target.setSelectionRange(caret, caret);
    });
  }, [insertRequest, visible, visibleRef]);

  const editScope = JSON.stringify([draftScope, conversation.roomId, conversation.id]);
  const editOwner = useRef({ scope: editScope, id: null as MessageId | null, revision: 0, active: true });
  if (editOwner.current.scope !== editScope) {
    editOwner.current.active = false;
    editOwner.current = { scope: editScope, id: null, revision: 0, active: true };
    setEditingId(null);
  }
  const currentEditOwner = editOwner.current;
  useEffect(() => {
    currentEditOwner.active = true;
    return () => {
      currentEditOwner.active = false;
    };
  }, [currentEditOwner]);
  const startEdit = useCallback((id: MessageId): void => {
    editOwner.current.id = id;
    editOwner.current.revision += 1;
    setEditingId(id);
  }, []);
  const cancelEdit = useCallback((): void => {
    editOwner.current.id = null;
    editOwner.current.revision += 1;
    setEditingId(null);
  }, []);
  const saveEdit = useCallback(
    async (id: MessageId, content: string, latestContent?: () => string | null): Promise<void> => {
      const owner = editOwner.current;
      const revision = owner.revision;
      const current = () =>
        owner.active && editOwner.current === owner && owner.id === id && owner.revision === revision;
      if (!current()) return;
      let next = content;
      while (current()) {
        await onEdit(id, next);
        if (!current()) return;
        const latest = latestContent?.() ?? (latestContent ? null : next);
        // A composition begun during this write remains an unsaved local draft.
        if (latest === null) return;
        if (latest === next) {
          owner.id = null;
          setEditingId(null);
          return;
        }
        next = latest;
      }
    },
    [onEdit],
  );

  /** 每条消息共用的那组回调：一个稳定的对象，几百条 MessageItem 才能被 memo 跳过。 */
  const handlers = useMemo<MessageHandlers>(
    () => ({
      onContextMenu: openMenu,
      onPressStart: startPress,
      onPressCancel: cancelPress,
      onClickCapture: swallowClick,
      onStartEdit: startEdit,
      onCancelEdit: cancelEdit,
      onEdit: saveEdit,
      onActor,
      onRegenerate,
      onDelete,
      onReassign,
    }),
    [
      openMenu,
      startPress,
      cancelPress,
      swallowClick,
      startEdit,
      cancelEdit,
      saveEdit,
      onActor,
      onRegenerate,
      onDelete,
      onReassign,
    ],
  );

  const menuMessage = menuFor === null ? null : (messages.find((message) => message.id === menuFor) ?? null);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: 拖拽天生是鼠标动作；键盘路径在角色详情里（在场状态可切换）
    <section
      className={dragOver ? 'chat-surface drop-active' : 'chat-surface'}
      onDragOver={(event) => {
        event.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragOver(false);
        const dropped = event.dataTransfer.getData('text/dramatis-instance');
        if (dropped !== '') onDropInstance(dropped as InstanceId);
      }}
    >
      <div className="chat-body" ref={bodyRef} onScroll={onBodyScroll}>
        {archived ? (
          <div className="notice warn">
            <strong>这是一条已归档的对话</strong>
            <p>情绪、关系与记忆已经回滚到它开始之前；这里只用于回顾，不能再接着说话。</p>
          </div>
        ) : null}

        {messages.length === 0 && !busy ? (
          conversation.kind === 'side' ? (
            <p className="hint">让管理员帮你起草角色卡、世界书，或者设置当前场景。</p>
          ) : (
            <div className="chat-empty-state">
              <span className="chat-empty-symbol" aria-hidden="true">
                <IconScene />
              </span>
              <strong>故事从这里开始</strong>
              <p>选好在场角色，写下第一句话。舞台已经为他们留好了位置。</p>
            </div>
          )
        ) : null}

        {/*
          `busy` 不进消息列表的 prop（顺序 91）：它只走 context，订阅它的只有每条消息下面
          那排按钮，翻转时几百条消息的 `memo` 才能真的跳过（原因见 lib/busy-context.ts）。
        */}
        <BusyContext.Provider value={busy}>
          <MessageList
            messages={messages}
            cast={castNames}
            avatars={avatars}
            lastCharacterId={lastCharacterId}
            editingId={editingId}
            highlightId={highlightId}
            menuFor={menuFor}
            showIntent={showIntent}
            archived={archived}
            manualMode={manualMode}
            signatures={signatures ?? EMPTY_SIGNATURES}
            handlers={handlers}
          />
        </BusyContext.Provider>

        <StreamingBubble
          key={conversation.id}
          busy={busy}
          onStop={onStop}
          lastMessageId={messages[messages.length - 1]?.id ?? null}
          suspendAutoScroll={
            readingHistory ||
            awayFromBottom ||
            (focus?.conversationId === conversation.id && consumedFocus.current !== focus.seq)
          }
          bottomRef={bottomRef}
          scrollVisibility={scrollVisibility}
          cast={castNames}
          avatars={avatars}
        />

        {awayFromBottom || readingHistory || hasNewBelow ? (
          <button type="button" className="jump-to-latest" onClick={jumpToBottom}>
            {hasNewBelow ? '↓ 有新消息' : '↓ 回到底部'}
          </button>
        ) : null}

        <div ref={bottomRef} />
      </div>

      {visible && menuMessage !== null
        ? createPortal(
            <div
              className="row-menu"
              ref={menuRef}
              style={menuAt === null ? undefined : { left: menuAt.x, top: menuAt.y }}
            >
              {menuMessage.id === lastCharacterId ? (
                <button
                  type="button"
                  className="ghost"
                  disabled={busy || archived || manualMode}
                  onClick={() => {
                    closeMenu();
                    onRegenerate(menuMessage.id);
                  }}
                >
                  重抽
                </button>
              ) : null}
              <button
                type="button"
                className="ghost"
                disabled={busy || archived}
                onClick={() => {
                  closeMenu();
                  startEdit(menuMessage.id);
                }}
              >
                编辑
              </button>
              <button
                type="button"
                className="ghost danger"
                disabled={busy || archived}
                onClick={() => {
                  closeMenu();
                  if (window.confirm('删除这条消息？')) onDelete(menuMessage.id);
                }}
              >
                删除
              </button>
              {cast.length > 1 && menuMessage.role === 'character' ? (
                <label className="attr-pick">
                  改归属
                  <select
                    value={menuMessage.speakerInstanceId ?? ''}
                    disabled={busy || archived}
                    onChange={(event) => {
                      closeMenu();
                      onReassign(menuMessage.id, event.target.value as InstanceId);
                    }}
                  >
                    {cast.map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.displayName}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {formatUsage(menuMessage.usage) === '' ? null : (
                <span className="hint">{formatUsage(menuMessage.usage)}</span>
              )}
            </div>,
            document.body,
          )
        : null}

      {/*
        网页版桥接（没有 API Key 时的第一条路）：面板就摆在输入框上方，
        因为它和输入框是同一步——先贴出去，再把结果贴回来。
      */}
      {bridge === null || onBridgeReply === undefined || onBridgeAnalysis === undefined ? null : (
        <WebBridgePanel
          bridge={bridge}
          busy={busy}
          disabled={archived}
          onReply={onBridgeReply}
          onAnalysis={onBridgeAnalysis}
          onSkip={onBridgeSkip ?? (() => {})}
        />
      )}

      {manualMode && bridge === null ? (
        <p className="hint bridge-hint">
          尚未配置 Key
          {onConfigureDeepSeekKey === undefined ? null : (
            <>
              {' · '}
              <button type="button" className="ghost" onClick={onConfigureDeepSeekKey}>
                配置 DeepSeek Key
              </button>
            </>
          )}
        </p>
      ) : null}

      {/*
        输入区（用户 2026-09-21：照 Codex 的样子重做）。

        结构上就一件事：**一个盒子**。输入框和下面那排控件都住在这个盒子里，
        焦点态由盒子统一表示（`.composer-box:focus-within`），所以不用再画
        「大输入框 + 外面一排带边框的小按钮」那种两层结构。
      */}
      {sendNotice === null ? null : (
        <p className="notice error composer-notice" role="alert">
          {sendNotice}
        </p>
      )}
      <Composer
        value={input}
        onChange={setInput}
        inputRef={inputRef}
        disabled={!ready || archived}
        busy={busy}
        /*
         * 桥接开着的时候不让再发一句：那会把「正等着贴回来」的这一步冲掉，
         * 而已经落盘的玩家消息又撤不回来。先把手上的这一轮转完。
         */
        bridgeOpen={bridge !== null}
        manualMode={manualMode && bridge === null}
        bridgeTitle="先把这一轮贴回来（或点「放弃这一轮」）再发下一句"
        onSend={submit}
        onStop={onStop}
        placeholder={
          archived
            ? '已归档的对话不能再说话'
            : ready
              ? coarsePointer
                ? '说点什么……'
                : '说点什么……（Enter 发送）'
              : '先导入角色卡'
        }
        tools={
          <>
            {storyTools}
            {onSuggest && !manualMode && !archived && (
              <Inspiration
                key={conversation.id + latest?.id}
                request={onSuggest}
                insert={(text) => insertAtCursor(text, text.length)}
                disabled={busy || !ready || bridge !== null}
              />
            )}
            <div className="mode-anchor">
              <button
                ref={modeTriggerRef}
                type="button"
                className={modeMenuOpen ? 'composer-chip mode-trigger open' : 'composer-chip mode-trigger'}
                disabled={archived}
                title="设置当前对话的模式"
                aria-label="对话模式"
                aria-expanded={modeMenuOpen}
                aria-controls={modeMenuId}
                onClick={() => setModeMenuOpen((open) => !open)}
              >
                <span className="mode-trigger-icon">
                  <IconPlus />
                </span>
              </button>
              {visible && modeMenuOpen ? (
                <div id={modeMenuId} className="mode-menu">
                  <p className="hint">对话模式（只影响这条对话）</p>
                  {MODE_OPTIONS.map((mode) => (
                    <label key={mode.key} className="mode-option">
                      <input
                        type="checkbox"
                        checked={mode.read(conversation.modes)}
                        disabled={archived}
                        onChange={(event) => onChangeModes(mode.write(event.target.checked))}
                      />
                      <span>
                        <strong>{mode.label}</strong>
                        <span className="hint">{mode.note}</span>
                      </span>
                    </label>
                  ))}

                  <p className="hint">本轮最多回应人数</p>
                  <p className="hint">这是上限，不是配额；导演只挑该接话的人，每多一人会多一次完整生成。</p>
                  {SPEAKER_LIMIT_OPTIONS.map((option) => (
                    <label key={option.value} className="mode-option">
                      <input
                        type="radio"
                        name={`speaker-limit-${conversation.id}`}
                        checked={speakerLimitOf(conversation.modes) === option.value}
                        disabled={archived}
                        onChange={() => onChangeModes({ maxSpeakers: option.value })}
                      />
                      <span>
                        <strong>{option.label}</strong>
                      </span>
                    </label>
                  ))}

                  <p className="hint">回答长度</p>
                  {REPLY_LENGTH_OPTIONS.map((option) => (
                    <label key={option.value} className="mode-option">
                      <input
                        type="radio"
                        name={`reply-length-${conversation.id}`}
                        checked={replyLengthOf(conversation.modes) === option.value}
                        disabled={archived}
                        onChange={() => onChangeModes({ replyLength: option.value })}
                      />
                      <span>
                        <strong>{option.label}</strong>
                        <span className="hint">{option.note}</span>
                      </span>
                    </label>
                  ))}

                  {/*
                    无限制模式的正文是**仓库里固定的一份**（顺序 92），用户 2026-09-26
                    明确要求不可更改、不可阅读——所以这里不渲染正文、不显示字数、也不留
                    编辑入口，只说明配没配好。正文由 `useTurnRunner` 直接取同一个常量注入装配。
                  */}
                  <p className="hint">
                    无限制模式的提示词：
                    {unlimitedReady
                      ? '已随应用一起固定提供（正文不在此显示）。'
                      : '尚未配置（应用里那份正文还是空的）。'}
                  </p>

                  {unlimitedModeOf(conversation.modes) && !unlimitedReady ? (
                    <p className="hint">无限制模式已经打开，但提示词还是空的：现在它不会改变提示词。</p>
                  ) : null}

                  {/*
                    旧版「高级系统提示」还有内容：说明它仍在生效，并给一个显式的清空入口。
                    不静默丢弃，也不静默继续生效——两样都让人摸不着头脑。
                  */}
                  {legacyAdvancedPrompt === '' ? null : (
                    <>
                      <p className="hint">
                        这条对话还留着旧版「高级系统提示」（{legacyAdvancedPrompt.length} 字），仍在生效。
                      </p>
                      <button
                        type="button"
                        className="ghost mode-menu-button"
                        disabled={archived}
                        onClick={() => onChangeModes({ advancedSystemPrompt: '' })}
                      >
                        清空旧提示
                      </button>
                    </>
                  )}

                  {/*
                    便捷指令（用户 2026-09-21）：把 `#` 这种写法摆到用户手边，
                    点一下插到光标处，接着写就行——不用记格式，也不用去翻文档。
                  */}
                  <p className="hint">便捷指令</p>
                  {QUICK_COMMANDS.map((command) => (
                    <button
                      key={command.label}
                      type="button"
                      className="ghost quick-command"
                      disabled={archived}
                      title={command.note}
                      onClick={() => insertAtCursor(command.insert, command.caret)}
                    >
                      <code>{command.label}</code>
                      <span className="hint">{command.note}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <button
              type="button"
              className="composer-chip"
              disabled={archived}
              title="输入或切换当前场景"
              onClick={onOpenScene}
            >
              <IconScene />
              <span className="composer-chip-label">场景{scene === null ? '' : `：${shorten(scene.title, 10)}`}</span>
            </button>

            <span className="composer-location">
              {scene === null || scene.location.trim() === '' ? '地点未指定' : shorten(scene.location, 18)}
            </span>
          </>
        }
      />
    </section>
  );
}

/** memo：App 因数据变化重渲染时，只要传给它的 props 没变（回调都是稳定的），主对话整块跳过。 */
export const MainChat = memo(MainChatImpl);
