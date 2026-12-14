import type { InstanceId } from '../model/ids.js';
import type { CharacterInstance } from '../model/instance.js';
import type { Message } from '../model/message.js';
import { hasSpeech } from '../render/segments.js';
import { type IntentMode, type IntentPlanEntry, pickPlannedSpeakers } from './intent-plan.js';
import type { ScheduleResult } from './scheduler.js';

export type TurnSpeakerSource = 'addressed' | 'planned' | 'rule' | 'follow-up';

/** 只认最近一轮真正开口的角色。动作、换场和整轮沉默不能把更早的发言人带进下一轮。 */
export function lastVoice(
  history: readonly Pick<Message, 'role' | 'content' | 'speakerInstanceId' | 'turnId'>[],
): InstanceId | null {
  const turn = history.at(-1)?.turnId;
  for (let i = history.length - 1; i >= 0; i--) {
    const item = history[i];
    if (!item || item.turnId !== turn) break;
    if (item.role === 'character' && hasSpeech(item.content)) return item.speakerInstanceId;
  }
  return null;
}

function followsLast(text: string, cast: readonly CharacterInstance[]): boolean {
  const line = text.trim();
  if (/你们|您们|各位|大家|诸位|所有人|谁来|@|[「“#]/u.test(line)) return false;
  if (cast.some((c) => c.displayName.trim() && line.includes(c.displayName.trim()))) return false;
  return (
    /^(?:那|所以|可是|可|但是)?[，, ]*(?:你|您)(?:刚才|刚刚|方才|是说|说的|还记得|为什么|怎么|能再说|接着说|继续说|的意思)/u.test(
      line,
    ) || /^(?:然后呢|后来呢|为什么|什么意思|怎么说|再说一遍|说下去|接着说|你呢|您呢)[呢啊呀吗？?。！!…]*$/u.test(line)
  );
}

export interface SelectedTurnSpeaker {
  instance: CharacterInstance;
  intent: string | null;
  mode: IntentMode;
  source: TurnSpeakerSource;
}

export type TurnSpeakerSelection =
  | { kind: 'ready'; speakers: SelectedTurnSpeaker[]; rejectedPlanEntries: number }
  | { kind: 'no-eligible-speaker'; speakers: []; rejectedPlanEntries: number }
  | { kind: 'too-many-addressed'; speakers: []; addressed: InstanceId[]; rejectedPlanEntries: number };

function uniqueNamedCast(cast: readonly CharacterInstance[]): CharacterInstance[] {
  return cast.filter(
    (instance) =>
      instance.presence === 'onstage' &&
      instance.deletedAt === null &&
      instance.displayName.trim() !== '' &&
      cast.filter((other) => other.displayName.trim() === instance.displayName.trim()).length === 1,
  );
}

const exclusiveAddress = /^(?:我)?(?:只问|只想问|只想听|只让|只请)\s*/u;

function escapeRegExp(value: string): string {
  return [...value].map((char) => ('\\^$.*+?()[]{}|'.includes(char) ? `\\${char}` : char)).join('');
}

/**
 * 只有明确称呼才拥有强制发言权。句中叙述里出现姓名只是提及；
 * 曾因此把句首被问的 A 的动作写到句中 B 名下，所以这里故意不沿用宽松 mentions。
 */
export function directAddressees(playerInput: string, eligibleCast: readonly CharacterInstance[]): InstanceId[] {
  return parseAddress(playerInput, eligibleCast).ids;
}

function parseAddress(playerInput: string, eligibleCast: readonly CharacterInstance[]) {
  const unique = uniqueNamedCast(eligibleCast).sort(
    (a, b) => b.displayName.trim().length - a.displayName.trim().length,
  );
  const hits: Array<{ id: InstanceId; index: number }> = [];
  const trimmed = playerInput.trimStart();
  const exclusive = exclusiveAddress.test(trimmed);
  const leading = exclusive ? trimmed.replace(exclusiveAddress, '').replace(/^@/u, '') : trimmed;
  const leadingOffset = playerInput.length - leading.length;
  let offset = 0;
  while (offset < leading.length) {
    const member = unique.find((item) => leading.startsWith(item.displayName.trim(), offset));
    if (!member) break;
    const end = offset + member.displayName.trim().length;
    const next = leading[end] ?? '';
    if (next !== '' && !/^[\s，,、：:！!？?]$/.test(next)) break;
    hits.push({ id: member.id, index: leadingOffset + offset });
    if (next !== '、') break;
    offset = end + 1;
    while (offset < leading.length && /\s/u.test(leading[offset] ?? '')) offset++;
  }
  if (hits.length && exclusive) return { ids: [...new Set(hits.map((hit) => hit.id))], exclusive };
  for (const member of unique) {
    const name = member.displayName.trim();
    const pattern = new RegExp(`@${escapeRegExp(name)}(?=$|[\\s，,。.!！?？、:：;；])`, 'gu');
    for (const match of playerInput.matchAll(pattern)) {
      hits.push({ id: member.id, index: match.index ?? 0 });
    }
  }
  hits.sort((a, b) => a.index - b.index);
  const seen = new Set<InstanceId>();
  const ids = hits
    .filter((hit) => {
      if (seen.has(hit.id)) return false;
      seen.add(hit.id);
      return true;
    })
    .map((hit) => hit.id);
  return { ids, exclusive: false };
}

/** 导演决定参与者，规则只在导演不可用时保底；上限永远不是需要凑满的配额。 */
export function selectTurnSpeakers(input: {
  playerInput: string;
  eligibleCast: readonly CharacterInstance[];
  schedule: ScheduleResult;
  plan: readonly IntentPlanEntry[] | null;
  maxSpeakers: 1 | 2 | 3;
  actionsOnly: boolean;
  previousSpeakerId?: InstanceId | null;
}): TurnSpeakerSelection {
  const eligible = input.eligibleCast.filter(
    (instance) => instance.presence === 'onstage' && instance.deletedAt === null,
  );
  if (eligible.length === 0) {
    return { kind: 'no-eligible-speaker', speakers: [], rejectedPlanEntries: 0 };
  }
  const { ids: addressed, exclusive } = parseAddress(input.playerInput, eligible);
  if (addressed.length > input.maxSpeakers) {
    return { kind: 'too-many-addressed', speakers: [], addressed, rejectedPlanEntries: 0 };
  }

  const picked = pickPlannedSpeakers(input.plan ?? [], eligible, input.maxSpeakers);
  const planned = new Map(
    picked.speakers.map((speaker, index) => [speaker.instance.id, { ...speaker, index }] as const),
  );
  const rejectedPlanEntries = picked.rejectedEntries;
  const speakers: SelectedTurnSpeaker[] = [];
  for (const id of addressed) {
    const instance = eligible.find((item) => item.id === id);
    if (!instance) continue;
    const suggestion = planned.get(id);
    const keepIntent = suggestion !== undefined && suggestion.mode !== 'hold_back';
    speakers.push({
      instance,
      intent: keepIntent ? suggestion.intent : null,
      mode: input.actionsOnly
        ? 'hold_back'
        : suggestion?.mode === 'hold_back'
          ? 'reply'
          : (suggestion?.mode ?? 'reply'),
      source: 'addressed',
    });
  }

  // 明确的单人追问优先于导演的轮换建议。绝不把另一人的计划移给他。
  if (!addressed.length && input.previousSpeakerId && !input.actionsOnly && followsLast(input.playerInput, eligible)) {
    const previous = eligible.find((c) => c.id === input.previousSpeakerId);
    if (previous) {
      const suggestion = planned.get(previous.id);
      return {
        kind: 'ready',
        rejectedPlanEntries,
        speakers: [
          {
            instance: previous,
            source: 'follow-up',
            mode: 'reply',
            intent: suggestion?.mode === 'reply' ? suggestion.intent : null,
          },
        ],
      };
    }
  }
  // 明确限定回答者时，导演的插话建议不能覆盖玩家的选择。
  if (exclusive) {
    return { kind: 'ready', speakers, rejectedPlanEntries };
  }
  const remaining = [...planned.values()]
    .filter((item) => !addressed.includes(item.instance.id))
    .sort((a, b) => Number(b.mode === 'cut_in') - Number(a.mode === 'cut_in') || a.index - b.index);
  for (const item of remaining) {
    if (speakers.length >= input.maxSpeakers) break;
    speakers.push({
      instance: item.instance,
      intent: item.intent,
      mode: input.actionsOnly ? 'hold_back' : item.mode,
      source: 'planned',
    });
  }

  if (speakers.length === 0) {
    const fallbackId =
      input.schedule.speakers.find((id) => eligible.some((item) => item.id === id)) ??
      [...input.schedule.scores]
        .filter((score) => eligible.some((item) => item.id === score.instanceId))
        .sort((a, b) => b.score - a.score)[0]?.instanceId ??
      eligible[0]?.id;
    const instance = eligible.find((item) => item.id === fallbackId);
    if (instance) {
      speakers.push({ instance, intent: null, mode: input.actionsOnly ? 'hold_back' : 'reply', source: 'rule' });
    }
  }
  return { kind: 'ready', speakers, rejectedPlanEntries };
}
