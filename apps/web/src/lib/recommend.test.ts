import { expect, it } from 'vitest';
import type { Hit } from './discovery';
import { archiveBoard, rankCharacters } from './recommend';

const make = (id: number, tags: string[]): Hit => ({
  id,
  tags,
  kind: 'characters',
  path: `author${id}/card`,
  name: '测试',
  summary: '',
});
const cards = [make(1, []), make(2, ['Magic']), make(3, ['rain', 'magic']), make(4, ['RAIN']), make(5, [])];
it('没有偏好时保持原站顺序', () => {
  expect(rankCharacters(cards, [], []).map((x) => x.id)).toEqual([1, 2, 3, 4, 5]);
});
it('区分角色与世界书收藏，标签忽略大小写，同分保持原顺序', () => {
  const ranked = rankCharacters(
    cards,
    [
      {
        site: 'Chub AI',
        kind: 'characters',
        name: '收藏',
        author: 'AUTHOR5',
        tags: ['magic'],
        url: 'https://chub.ai/characters/author5/test',
      },
      {
        site: 'Chub AI',
        kind: 'lorebooks',
        name: '世界书',
        author: 'author1',
        url: 'https://chub.ai/lorebooks/author1/test',
      },
    ],
    [{ tags: ['Rain'] }],
  );
  expect(ranked.map((x) => x.id)).toEqual([5, 3, 2, 4, 1]);
  expect(ranked[0]?.reason).toContain('收藏过该作者');
  expect(ranked[1]?.reason).toContain('rain');
  expect(cards[0]?.id).toBe(1);
});

it('档案按题材计数，只用本机其他收藏加分，同名跨站作者不混淆', () => {
  const a = { site: 'Chub AI', kind: 'lorebooks', url: 'a', name: '魔法学校', author: 'Ada' } as const;
  const b = { ...a, url: 'b', name: 'Space', tags: ['Fantasy', 'Sci-Fi'] };
  const c = { ...a, url: 'c', site: 'Character Tavern', name: 'Magic' } as const;
  const result = archiveBoard([a, c, b], [a], '奇幻', true);
  expect(result.counts).toEqual([
    ['奇幻', 3],
    ['科幻', 1],
  ]);
  expect(result.rows.map((r) => [r.card.url, r.score])).toEqual([
    ['b', 3],
    ['c', 1],
    ['a', 0],
  ]);
  expect(archiveBoard([a, c, b], [], '科幻', true).rows.map((r) => r.card.url)).toEqual(['b']);
});
