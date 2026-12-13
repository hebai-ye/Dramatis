import { type CharacterInstance, createBlankCard, createInstanceFor, roomId } from '@dramatis/core';
import type { ReactElement, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CastDetail } from './CastDetail';

// Handler-tree checks with real component logic and controlled hook lifetimes; not browser/DOM acceptance.
const host = vi.hoisted(() => {
  let values: unknown[] = [],
    cursor = 0,
    effectCursor = 0;
  let effects: { deps?: readonly unknown[]; cleanup?: () => void }[] = [];
  let pending: (() => void)[] = [];
  const writes: unknown[] = [];
  return {
    writes,
    begin() {
      cursor = 0;
      effectCursor = 0;
    },
    flush() {
      const runs = pending;
      pending = [];
      for (const run of runs) run();
    },
    reset() {
      this.unmount();
      writes.length = 0;
    },
    unmount() {
      for (const effect of effects) effect.cleanup?.();
      values = [];
      effects = [];
      pending = [];
    },
    state(initial: unknown) {
      const index = cursor++;
      if (!(index in values)) values[index] = typeof initial === 'function' ? initial() : initial;
      return [
        values[index],
        (next: unknown) => {
          values[index] = typeof next === 'function' ? next(values[index]) : next;
          writes.push(values[index]);
        },
      ];
    },
    ref(initial: unknown) {
      return this.state(() => ({ current: initial }))[0];
    },
    effect(run: () => (() => void) | undefined, deps?: readonly unknown[]) {
      const index = effectCursor++,
        previous = effects[index];
      if (
        previous &&
        deps &&
        previous.deps &&
        deps.length === previous.deps.length &&
        deps.every((value, i) => Object.is(value, previous.deps?.[i]))
      )
        return;
      pending.push(() => {
        previous?.cleanup?.();
        effects[index] = { deps, cleanup: run() };
      });
    },
  };
});
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useState: host.state.bind(host),
  useRef: host.ref.bind(host),
  useEffect: host.effect.bind(host),
  useLayoutEffect: host.effect.bind(host),
  useCallback: (callback: unknown) => callback,
  useMemo: (callback: () => unknown) => callback(),
}));
beforeEach(() => {
  host.reset();
  vi.stubGlobal('window', { clearTimeout, setTimeout });
});
afterEach(() => {
  host.unmount();
  vi.unstubAllGlobals();
});

function nodes(tree: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree || typeof tree !== 'object' || !('props' in tree)) return [];
  const element = tree as ReactElement<Record<string, unknown>>;
  return [element, ...nodes(element.props.children as ReactNode)];
}
function text(tree: ReactNode): string {
  if (Array.isArray(tree)) return tree.map(text).join('');
  if (tree === null || tree === undefined || typeof tree === 'boolean') return '';
  if (typeof tree !== 'object') return String(tree);
  return text((tree as ReactElement<{ children: ReactNode }>).props.children);
}
function fixture() {
  const card = createBlankCard({ name: 'Synthetic' });
  const base = createInstanceFor(card, roomId('cast-feedback-world'));
  const instance: CharacterInstance = {
    ...base,
    affect: {
      ...base.affect,
      valence: 0.3,
      history: [
        {
          id: 'change-a',
          at: '2026-01-01T00:00:00.000Z',
          turnId: 'turn-a',
          beforeValence: 0,
          afterValence: 0.3,
          beforeArousal: 0,
          afterArousal: 0,
          deltaValence: 0.3,
          deltaArousal: 0,
          reason: 'Synthetic effect',
          sourceMemoryIds: [],
          reversionOf: null,
        },
      ],
    },
  };
  const props = {
    instance,
    card,
    memories: [],
    disabled: false,
    onClose: () => {},
    onRename: () => {},
    onSetPresence: () => {},
    onRemove: () => {},
  };
  const render = () => {
    host.begin();
    const tree = CastDetail(props);
    host.flush();
    return tree;
  };
  return { props, render };
}

describe('角色详情', () => {
  it('旧记录不再展示评分、滑杆、推演历史与撤销入口', () => {
    const tree = fixture().render();
    expect(text(tree)).not.toMatch(/好感|情绪|激动|撤销这条影响|Synthetic effect/);
    expect(nodes(tree).some((item) => item.props.type === 'range')).toBe(false);
  });
  it('保留在场设置、角色卡与个人记忆', () => {
    const tree = fixture().render();
    expect(text(tree)).toContain('在场状态');
    expect(text(tree)).toContain('角色卡');
    expect(text(tree)).toContain('他记得的事');
    expect(nodes(tree).some((item) => item.type === 'select')).toBe(true);
  });
});
