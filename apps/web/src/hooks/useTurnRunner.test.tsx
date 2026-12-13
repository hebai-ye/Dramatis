import type { CharacterInstance, Message, MessageId } from '@dramatis/core';
import { cardId, instanceId, messageId, newId, nowIso, roomId, sceneId } from '@dramatis/core';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type TurnRunnerApi, type TurnRunnerOptions, useTurnRunner } from './useTurnRunner';

const runtime = vi.hoisted(() => ({
  plan: '{"speakers":[{"key":"C1","name":"秦娘","intent":"先回答","mode":"reply"},{"key":"C2","name":"陈九","intent":"补充","mode":"reply"}]}',
  failFirst: false,
  hangDirector: false,
  manual: false,
  timeoutHandoff: false,
  reloads: 0,
  reloadFails: false,
  directorCalls: 0,
  limits: [] as number[],
  generationSpeakers: [] as string[],
  generationHistories: [] as string[][],
  intentModes: [] as Array<string | undefined>,
  observerIds: [] as string[],
  records: [] as Array<{ category: string; speaker?: { name: string } }>,
  handoffs: [] as string[],
  /** 重抽（顺序 97）：改写了哪些消息、删了哪些、撤销了哪些回合、重排了哪些分析。 */
  updates: [] as Array<{ id: string; patch: Record<string, unknown> }>,
  deletes: [] as string[],
  reverted: [] as string[],
  analyses: [] as string[],
  revertFails: false,
  /** 顺序 77：模拟「重排这一轮的分析」失败（事务外的那一步）。 */
  analysisFails: false,
  /** 顺序 77：模拟改写时那条回复已经在库里找不到了（改写返回空、事务不动）。 */
  rewriteReturnsNull: false,
}));

vi.mock('@dramatis/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@dramatis/core')>();
  return {
    ...actual,
    createOpenAICompatibleProvider: () => ({}),
    collectCompletionWithTools: async () => {
      runtime.directorCalls += 1;
      if (runtime.hangDirector) return new Promise<never>(() => {});
      return { text: runtime.plan, usage: null };
    },
    recallForPrompt: (_pool: unknown, query: { observerId: string }) => {
      runtime.observerIds.push(query.observerId);
      return { selected: [] };
    },
    runTurn: async function* (
      input: {
        instance: CharacterInstance;
        history: Message[];
        intent?: string;
        intentMode?: string;
      },
      _provider: unknown,
      options: { params: { maxTokens: number } },
    ) {
      runtime.limits.push(options.params.maxTokens);
      runtime.generationSpeakers.push(input.instance.displayName);
      runtime.generationHistories.push(input.history.map((message) => message.speakerName));
      runtime.intentModes.push(input.intentMode);
      if (runtime.manual) {
        yield {
          type: 'prompt',
          prompt: {
            messages: [
              {
                role: 'user',
                content: `请让${input.instance.displayName}回应；意图：${input.intent ?? '无'}；模式：${input.intentMode ?? '无'}`,
              },
            ],
          },
        };
        yield { type: 'done', text: '', usage: null };
        return;
      }
      if (runtime.failFirst && runtime.generationSpeakers.length === 1) throw new Error('模拟断网');
      const text = `「${input.instance.displayName}回应。」`;
      yield { type: 'text', text };
      yield { type: 'done', text, usage: null };
    },
  };
});

vi.mock('../lib/turn-bookkeeping', () => ({
  recordModelCall: async (_db: unknown, input: { category: string; speaker?: { name: string } }) => {
    runtime.records.push(input);
  },
  enqueueSceneSummary: async () => {},
  enqueueMemoryConsolidation: async () => {},
  enqueueTurnAnalysis: async (_db: unknown, _worker: unknown, input: { turnId: string }) => {
    if (runtime.analysisFails) throw new Error('模拟排队失败');
    runtime.analyses.push(input.turnId);
  },
}));

vi.mock('../lib/stream-store', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/stream-store')>();
  return {
    ...actual,
    waitForStreamHandoff: async (_scope: string, messageId: string) => {
      runtime.handoffs.push(messageId);
      if (runtime.timeoutHandoff) throw new Error('消息已保存但显示确认超时');
    },
  };
});

function actor(name: string, room: ReturnType<typeof roomId>): CharacterInstance {
  const now = nowIso();
  return {
    id: instanceId(newId()),
    roomId: room,
    cardId: cardId(newId()),
    displayName: name,
    presence: 'onstage',
    traits: { extroversion: 0, aggression: 0, empathy: 0, playfulness: 0, caution: 0 },
    affect: { valence: 0, arousal: 0, updatedAt: now, history: [] },
    relationships: [],
    traitsLocked: false,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}

function harness(
  withBackground = false,
  seed: (actors: { a: CharacterInstance; b: CharacterInstance }) => Message[] = () => [],
) {
  const room = roomId(newId());
  const a = actor('秦娘', room);
  const b = actor('陈九', room);
  const seeded = seed({ a, b });
  const saved: Message[] = [];
  const errors: Array<string | null> = [];
  const warnings: unknown[] = [];
  const busy: boolean[] = [];
  const bridges: unknown[] = [];
  const scene = {
    id: sceneId(newId()),
    roomId: room,
    conversationId: 'conversation-1',
    location: '酒馆',
    cast: [a.id, b.id],
    worldTime: '',
  };
  const options = {
    db: {
      queue: {
        clearTurn: async () => {},
        cancelByTurn: async () => {},
      },
    },
    session: {
      cards: [{ id: a.cardId }, { id: b.cardId }],
      memories: [],
      worldBooks: [],
      chapters: [],
      allChapters: [],
      scenes: [scene],
      appendMessages: async (batch: Message[], onPersisted?: () => void) => {
        saved.push(...batch);
        onPersisted?.();
      },
      updateMessage: async (id: string, patch: Record<string, unknown>) => {
        runtime.updates.push({ id, patch });
        return { ...(seeded.find((message) => message.id === id) ?? {}), ...patch, id } as Message;
      },
      /*
       * 顺序 77：hook 现在走 `rewriteTurn`——改写、清任务键、撤记忆在一个事务里。
       * 桩把它记回原来的两个数组，老断言不用改；`revertFails` 模拟「事务失败」，
       * 此时改写也得当成没发生（真实现会整批回滚）。
       */
      rewriteTurn: async (input: { messageId: string; patch: Record<string, unknown>; turnId: string }) => {
        if (runtime.revertFails) throw new Error('模拟回滚失败');
        if (runtime.rewriteReturnsNull) return null;
        runtime.updates.push({ id: input.messageId, patch: input.patch });
        runtime.reverted.push(input.turnId);
        return {
          ...(seeded.find((message) => message.id === input.messageId) ?? {}),
          ...input.patch,
          id: input.messageId,
        } as Message;
      },
      deleteMessage: async (id: string) => {
        runtime.deletes.push(id);
      },
      revertTurn: async (turnId: string) => {
        runtime.reverted.push(turnId);
        if (runtime.revertFails) throw new Error('模拟回滚失败');
      },
      markRecalled: async () => {},
      /* 改归属要用它找「换给谁」（顺序 77 补的桩）。 */
      instances: [a, b],
      reloadWorld: async () => {
        runtime.reloads += 1;
        if (runtime.reloadFails) throw new Error('模拟重载失败');
      },
    },
    providers: {
      active: {
        baseUrl: 'https://example.invalid',
        model: 'test-model',
        maxTokens: 8000,
        reserveForReply: 1000,
        temperature: 0,
        price: null,
      },
      background: withBackground
        ? {
            baseUrl: 'https://example.invalid',
            apiKey: 'director-key',
            model: 'director-model',
            temperature: 0,
            price: null,
          }
        : null,
      apiKey: runtime.manual ? '' : 'test-key',
    },
    usage: { reload: async () => {} },
    worker: { kick: () => {} },
    sync: { requestAutoSync: () => {} },
    world: { id: room, playerName: '旅人', playerPersona: '' },
    conversation: {
      kind: 'main',
      archivedAt: null,
      id: 'conversation-1',
      modes: { playerFirst: false, silent: false, intentFirst: true, maxSpeakers: 2 },
    },
    scene,
    messages: seeded,
    instances: [a, b],
    burned: false,
    budgetReason: null,
    busy: false,
    accountKey: 'fixture-runner',
    setBusy: (value: boolean) => {
      busy.push(value);
    },
    setError: (value: string | null) => {
      errors.push(value);
    },
    setWarnings: (value: unknown) => {
      warnings.push(value);
    },
    setBridge: (value: unknown) => {
      bridges.push(value);
    },
    setLastPrompt: () => {},
  } as unknown as TurnRunnerOptions;

  let api: TurnRunnerApi | null = null;
  function Capture() {
    api = useTurnRunner(options);
    return null;
  }
  renderToString(createElement(Capture));
  if (api === null) throw new Error('未取得回合控制器');
  return {
    api: api as TurnRunnerApi,
    saved,
    errors,
    warnings,
    busy,
    bridges,
    a,
    b,
    scene,
    options,
    seeded,
    updates: runtime.updates,
    deletes: runtime.deletes,
    reverted: runtime.reverted,
    analyses: runtime.analyses,
  };
}

beforeEach(() => {
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  runtime.plan =
    '{"speakers":[{"key":"C1","name":"秦娘","intent":"先回答","mode":"reply"},{"key":"C2","name":"陈九","intent":"补充","mode":"reply"}]}';
  runtime.failFirst = false;
  runtime.hangDirector = false;
  runtime.manual = false;
  runtime.timeoutHandoff = false;
  runtime.reloads = 0;
  runtime.reloadFails = false;
  runtime.directorCalls = 0;
  runtime.limits = [];
  runtime.generationSpeakers = [];
  runtime.generationHistories = [];
  runtime.intentModes = [];
  runtime.observerIds = [];
  runtime.records = [];
  runtime.handoffs = [];
  runtime.updates = [];
  runtime.deletes = [];
  runtime.reverted = [];
  runtime.analyses = [];
  runtime.revertFails = false;
  runtime.analysisFails = false;
  runtime.rewriteReturnsNull = false;
});

describe('一轮多人自动生成', () => {
  it('一次导演选两人，各自生成记账，第二人看见第一人但仅召回自己视角', async () => {
    const { api, saved, a, b } = harness();
    await api.handleSend('你们觉得呢？');
    expect(runtime.directorCalls).toBe(1);
    expect(runtime.generationSpeakers).toEqual(['秦娘', '陈九']);
    expect(runtime.observerIds).toEqual([a.id, b.id]);
    expect(runtime.generationHistories[1]).toContain('秦娘');
    expect(saved.map((message) => message.role)).toEqual(['player', 'character', 'character']);
    expect(new Set(saved.map((message) => message.turnId)).size).toBe(1);
    expect(runtime.handoffs).toEqual(
      saved.filter((message) => message.role === 'character').map((message) => message.id),
    );
    expect(
      runtime.records.filter((record) => record.category === 'generation').map((record) => record.speaker?.name),
    ).toEqual(['秦娘', '陈九']);
  });

  it('首位模型断网后仍落一条动作保底，错误指出角色并释放 busy', async () => {
    runtime.failFirst = true;
    const { api, saved, errors, busy } = harness();
    await api.handleSend('秦娘，你听见了吗？');
    expect(saved.map((message) => message.role)).toEqual(['player', 'character']);
    expect(saved[1]?.content).toContain('# 秦娘看向你');
    expect(errors.at(-1)).toContain('秦娘');
    expect(busy.at(-1)).toBe(false);
  });

  it('明确 @ 场外角色时发送前拒绝，不能让世界里其他 onstage 者代答', async () => {
    const { api, saved, errors, scene, a } = harness();
    scene.cast = [a.id];
    await api.handleSend('@陈九，你看见了吗？');
    expect(saved).toHaveLength(0);
    expect(errors.at(-1)).toContain('不在当前场景');
  });

  it('句首称呼场外但 onstage 的角色也在发送前拒绝', async () => {
    const { api, saved, errors, scene, a } = harness();
    scene.cast = [a.id];
    await api.handleSend('陈九，你看见了吗？');
    expect(saved).toHaveLength(0);
    expect(errors.at(-1)).toContain('不在当前场景');
  });

  it('导演超时即使供应商不响应取消也回规则保底一人', async () => {
    vi.useFakeTimers();
    runtime.hangDirector = true;
    try {
      const { api, saved, warnings } = harness();
      let completed = false;
      const send = api.handleSend('你们觉得呢？').then(() => {
        completed = true;
      });
      await vi.advanceTimersByTimeAsync(8_000);
      expect(completed).toBe(true);
      await send;
      expect(runtime.directorCalls).toBe(1);
      expect(saved.filter((message) => message.role === 'character')).toHaveLength(1);
      expect(warnings.flat().some((item) => (item as { code?: string }).code === 'intent.fallback')).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('网页版两人桥接先只准备第一份提示词，玩家输入尚不落盘', async () => {
    runtime.manual = true;
    const { api, saved, bridges, a, b } = harness();
    await api.handleSend('@秦娘 @陈九，你们怎么看？');
    expect(saved).toHaveLength(0);
    expect(runtime.generationSpeakers).toEqual(['秦娘']);
    expect(bridges.at(-1)).toMatchObject({
      stage: 'reply',
      pendingTurn: {
        playerText: '@秦娘 @陈九，你们怎么看？',
        speakerIds: [a.id, b.id],
        nextIndex: 0,
      },
    });
    const pendingTurn = (bridges.at(-1) as { pendingTurn: import('../components/WebBridgePanel').PendingBridgeTurn })
      .pendingTurn;
    const prompt = await api.prepareBridgeReply({
      pendingTurn: { ...pendingTurn, nextIndex: 1 },
      history: [
        line({
          id: PLAYER_LINE_ID,
          turnId: pendingTurn.turnId,
          createdAt: nowIso(),
          role: 'player',
          speakerName: '旅人',
          content: pendingTurn.playerText,
        }),
        line({
          id: QIN_LINE_ID,
          turnId: pendingTurn.turnId,
          createdAt: nowIso(),
          role: 'character',
          speakerName: '秦娘',
          speakerInstanceId: pendingTurn.speakerIds[0],
          content: '「先听我说。」',
        }),
      ],
    });
    expect(runtime.generationSpeakers).toEqual(['秦娘', '陈九']);
    expect(runtime.observerIds).toEqual([a.id, b.id]);
    expect(runtime.generationHistories[1]).toContain('秦娘');
    expect(prompt).toContain('陈九');
  });

  it('网页版第二人保留导演的 hold_back 意图与纯动作提示词', async () => {
    runtime.manual = true;
    runtime.plan =
      '{"speakers":[{"key":"C1","name":"秦娘","intent":"先回答","mode":"reply"},{"key":"C2","name":"陈九","intent":"欲言又止","mode":"hold_back"}]}';
    const { api, bridges } = harness(true);
    await api.handleSend('你们觉得呢？');
    const pendingTurn = (bridges.at(-1) as { pendingTurn: import('../components/WebBridgePanel').PendingBridgeTurn })
      .pendingTurn;
    expect(pendingTurn.speakerPlans?.[1]).toEqual({ intent: '欲言又止', mode: 'hold_back' });
    const prompt = await api.prepareBridgeReply({
      pendingTurn: { ...pendingTurn, nextIndex: 1 },
      history: [
        line({
          id: PLAYER_LINE_ID,
          turnId: pendingTurn.turnId,
          createdAt: nowIso(),
          role: 'player',
          speakerName: '旅人',
          content: pendingTurn.playerText,
        }),
        line({
          id: QIN_LINE_ID,
          turnId: pendingTurn.turnId,
          createdAt: nowIso(),
          role: 'character',
          speakerName: '秦娘',
          speakerInstanceId: pendingTurn.speakerIds[0],
          content: '「先听我说。」',
        }),
      ],
    });
    expect(runtime.intentModes).toEqual(['reply', 'hold_back']);
    expect(prompt).toContain('欲言又止');
    expect(prompt).toContain('模式：hold_back');
  });

  it('首位消息交接超时后保留首位、停止第二位并重载列表', async () => {
    runtime.timeoutHandoff = true;
    runtime.reloadFails = true;
    const { api, saved, errors, busy } = harness();
    await expect(api.handleSend('你们觉得呢？')).resolves.toEqual({ status: 'accepted' });
    expect(saved.map((message) => message.role)).toEqual(['player', 'character']);
    expect(runtime.generationSpeakers).toEqual(['秦娘']);
    expect(runtime.reloads).toBe(1);
    expect(errors.at(-1)).toContain('显示确认超时');
    expect(errors.at(-1)).toContain('重载失败');
    expect(busy.at(-1)).toBe(false);
  });

  it('导演选择 hold_back 时即使模型违令说话也只落动作', async () => {
    runtime.plan = '{"speakers":[{"key":"C1","name":"秦娘","intent":"","mode":"hold_back"}]}';
    const { api, saved } = harness();
    await api.handleSend('# 我推开门');
    const reply = saved.find((message) => message.role === 'character');
    expect(reply?.content).toContain('# 秦娘看向你');
    expect(reply?.content).not.toContain('回应');
  });

  it('无导演的静默模式保底仍向生成器声明 hold_back', async () => {
    runtime.plan = '{"speakers":[]}';
    const { api, options } = harness();
    (options.conversation as { modes: { silent: boolean } }).modes.silent = true;
    await api.handleSend('你们怎么看？');
    expect(runtime.intentModes).toEqual(['hold_back']);
  });
});

/** 造一条历史消息：重抽的测试要自己定 turnId、说话人与先后顺序（顺序 97）。 */
function line(input: {
  id: MessageId;
  role: 'player' | 'character';
  turnId: string;
  speakerName: string;
  speakerInstanceId?: string;
  content: string;
  createdAt: string;
}): Message {
  return {
    id: input.id,
    roomId: roomId(newId()),
    conversationId: 'conversation-1',
    sceneId: null,
    turnId: input.turnId,
    localSeq: 0,
    deviceId: 'device-1',
    role: input.role,
    speakerInstanceId: input.speakerInstanceId ?? null,
    speakerName: input.speakerName,
    audience: [],
    content: input.content,
    createdAt: input.createdAt,
    updatedAt: input.createdAt,
    deletedAt: null,
  } as unknown as Message;
}

/** 一轮两人的现成对话：玩家 → 秦娘 → 陈九。 */
const PLAYER_LINE_ID = messageId(newId());
const QIN_LINE_ID = messageId(newId());
const CHEN_LINE_ID = messageId(newId());

function twoSpeakerTurn(actors: { a: CharacterInstance; b: CharacterInstance }): Message[] {
  return [
    line({
      id: PLAYER_LINE_ID,
      role: 'player',
      turnId: 'T1',
      speakerName: '旅人',
      content: '你们觉得呢？',
      createdAt: '2026-09-30T10:00:00.000Z',
    }),
    line({
      id: QIN_LINE_ID,
      role: 'character',
      turnId: 'T1',
      speakerName: '秦娘',
      speakerInstanceId: actors.a.id,
      content: '「先听我说。」',
      createdAt: '2026-09-30T10:00:01.000Z',
    }),
    line({
      id: CHEN_LINE_ID,
      role: 'character',
      turnId: 'T1',
      speakerName: '陈九',
      speakerInstanceId: actors.b.id,
      content: '「我也说一句。」',
      createdAt: '2026-09-30T10:00:02.000Z',
    }),
  ];
}

describe('重抽只重生成被点的那一位（顺序 97）', () => {
  it('一轮两人的第二条被重抽：第一条原样留着，这位仍看得见先开口的人', async () => {
    const { api, updates, deletes, reverted, analyses, errors } = harness(false, twoSpeakerTurn);

    await api.handleRegenerate(CHEN_LINE_ID);

    // 只改被点的那一条：不删、不补，同轮秦娘那条一个字没动
    expect(updates.map((item) => item.id)).toEqual([CHEN_LINE_ID]);
    expect(deletes).toEqual([]);
    expect(updates[0]?.patch.content).toContain('陈九回应');
    expect(updates[0]?.patch.speakerInstanceId).toBeUndefined();
    // 生成时看得到同轮先开口的秦娘与玩家那句（与发送路径同一份历史）
    expect(runtime.generationSpeakers).toEqual(['陈九']);
    expect(runtime.generationHistories.at(-1)).toEqual(['旅人', '秦娘']);
    // 这一轮的后台写入照旧全部重算
    expect(reverted).toEqual(['T1']);
    expect(analyses).toEqual(['T1']);
    expect(errors.at(-1)).toBeNull();
  });

  it('第一位被重抽时看不到同轮后面的人（发送当时他还没开口）', async () => {
    const { api } = harness(false, twoSpeakerTurn);
    await api.handleRegenerate(QIN_LINE_ID);
    expect(runtime.generationSpeakers).toEqual(['秦娘']);
    expect(runtime.generationHistories.at(-1)).toEqual([]);
  });

  it('顺序 77：改写与后台回滚在同一个事务里——它失败就整批不落地，报的是重抽失败', async () => {
    runtime.revertFails = true;
    const { api, updates, reverted, analyses, warnings, errors } = harness(false, twoSpeakerTurn);

    await api.handleRegenerate(CHEN_LINE_ID);

    // 要么全成、要么全不成：回复没换、这一轮也没撤
    expect(updates).toEqual([]);
    expect(reverted).toEqual([]);
    expect(analyses).toEqual([]);
    expect(errors.at(-1)).toContain('模拟回滚失败');
    expect(warnings).toEqual([]);
  });

  it('顺序 77：只有「重排分析」失败时报警告（回复已换新，不说整次重抽失败）', async () => {
    runtime.analysisFails = true;
    const { api, updates, reverted, warnings, errors } = harness(false, twoSpeakerTurn);

    await api.handleRegenerate(CHEN_LINE_ID);

    expect(updates.map((item) => item.id)).toEqual([CHEN_LINE_ID]);
    expect(reverted).toEqual(['T1']);
    expect(errors.at(-1)).toBeNull();
    const notices = warnings.flat() as Array<{ code?: string; message?: string }>;
    expect(notices.some((notice) => notice.code === 'regenerate.rollback')).toBe(true);
    expect(notices.at(-1)?.message).toContain('重新排队');
    expect(notices.at(-1)?.message).toContain('再点一次重抽');
  });
});

describe('改归属：与重抽同一个事务（顺序 77）', () => {
  it('一次落地：改写归属 + 撤这一轮的后台写入，然后重排分析', async () => {
    const { api, updates, reverted, analyses, errors, a } = harness(false, twoSpeakerTurn);

    await api.handleReassignMessage(CHEN_LINE_ID, a.id);

    expect(updates.map((item) => item.id)).toEqual([CHEN_LINE_ID]);
    expect(updates[0]?.patch.speakerInstanceId).toBe(a.id);
    expect(updates[0]?.patch).toHaveProperty('intent', undefined);
    expect(updates[0]?.patch).toHaveProperty('intentSource', undefined);
    expect(reverted).toEqual(['T1']);
    expect(analyses).toEqual(['T1']);
    expect(errors.at(-1)).toBeNull();
  });

  it('事务失败时一条都不落地，并给出可读的错误（不再让异常冒出去）', async () => {
    runtime.revertFails = true;
    const { api, updates, reverted, errors, a } = harness(false, twoSpeakerTurn);

    await api.handleReassignMessage(CHEN_LINE_ID, a.id);

    expect(updates).toEqual([]);
    expect(reverted).toEqual([]);
    expect(errors.at(-1)).toContain('改归属没有落盘');
    expect(errors.at(-1)).toContain('模拟回滚失败');
  });

  it('回复已经不在库里（改写返回空）时给出可读提示，不动任何东西', async () => {
    runtime.rewriteReturnsNull = true;
    const { api, updates, reverted, errors, a } = harness(false, twoSpeakerTurn);

    await api.handleReassignMessage(CHEN_LINE_ID, a.id);

    expect(updates).toEqual([]);
    expect(reverted).toEqual([]);
    expect(errors.at(-1)).toContain('已经不在库里');
  });

  it('要改的那条根本不在当前列表里时什么都不做，也不报错', async () => {
    const { api, updates, reverted, errors, a } = harness(false, twoSpeakerTurn);
    const missing = messageId(newId());

    await api.handleReassignMessage(missing, a.id);

    expect(updates).toEqual([]);
    expect(reverted).toEqual([]);
    expect(errors).toEqual([]);
  });
});

describe('发送接受与生成完成分离', () => {
  it('无可回应角色返回拒绝且不落玩家消息', async () => {
    const f = harness();
    f.options.instances.length = 0;
    const outcome = await f.api.handleSend('keep');
    expect(outcome).toMatchObject({ status: 'rejected' });
    expect(f.saved).toHaveLength(0);
  });
  it('玩家落盘后先回传接受，不等待导演请求结束', async () => {
    runtime.hangDirector = true;
    const f = harness(true);
    const accepted = vi.fn();
    void (f.api.handleSend as unknown as (text: string, done: (outcome: unknown) => void) => Promise<unknown>)(
      'hello',
      accepted,
    );
    for (let i = 0; i < 40; i++) await Promise.resolve();
    expect(accepted).toHaveBeenCalledWith({ status: 'accepted' });
    expect(f.saved.some((message) => message.role === 'player')).toBe(true);
    f.api.stop();
  });
});

describe('回复版本', () => {
  it('定向重抽保留旧版，写作要求不作为角色意图保存', async () => {
    const { api, updates } = harness(false, twoSpeakerTurn);
    await api.handleRegenerate(CHEN_LINE_ID, '推进剧情');
    expect(updates[0]?.patch.alternatives).toMatchObject({ before: [{ content: '「我也说一句。」' }], after: [] });
    expect(updates[0]?.patch.intent).not.toBe('推进剧情');
  });
  it('切回已有版本不请求生成，撤回旧分析后只重排一次', async () => {
    const { api, updates, reverted, analyses } = harness(false, (actors) => {
      const lines = twoSpeakerTurn(actors);
      const last = lines.at(-1);
      if (last)
        last.alternatives = { before: [{ content: '另一句', intent: '试探', intentSource: 'declared' }], after: [] };
      return lines;
    });
    await api.handleRegenerate(CHEN_LINE_ID, 0);
    expect(runtime.generationSpeakers).toEqual([]);
    expect(updates[0]?.patch).toMatchObject({
      content: '另一句',
      intent: '试探',
      alternatives: { before: [], after: [{ content: '「我也说一句。」' }] },
    });
    expect(reverted).toEqual(['T1']);
    expect(analyses).toEqual(['T1']);
  });
});

it.each([
  [20, 5000],
  [21, 7000],
  [100, 7000],
  [101, 10000],
  [200, 10000],
] as const)('第 %i 轮多人发送，每人独立传递 %i token 上限', async (round, limit) => {
  const { api, options } = harness(false, (actors) =>
    Array.from({ length: round - 1 }, (_, i) =>
      twoSpeakerTurn(actors).map((msg) => ({ ...msg, id: messageId(newId()), turnId: `t${i}` })),
    ).flat(),
  );
  if (options.providers.active) options.providers.active.maxTokens = 65536;
  await api.handleSend('你们怎么看？');
  expect(runtime.limits).toEqual([limit, limit]);
});
it('重抽早期的一轮不会把未来发言算进历史或额度', async () => {
  const { api } = harness(false, (actors) => [
    ...twoSpeakerTurn(actors),
    ...Array.from({ length: 21 }, (_, i) =>
      line({
        id: messageId(newId()),
        role: 'player',
        speakerName: '以后的玩家',
        content: '后来的事',
        turnId: `future${i}`,
        createdAt: nowIso(),
      }),
    ),
  ]);
  await api.handleRegenerate(CHEN_LINE_ID);
  expect(runtime.generationHistories[0]).toEqual(['旅人', '秦娘']);
  expect(runtime.limits).toEqual([5000]);
});
