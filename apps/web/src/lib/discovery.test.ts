import { afterEach, expect, it, vi } from 'vitest';
import { downloadChub, fromFile, fromNode, original, searchChub } from './discovery';

const signal = new AbortController().signal;
const book = { name: '山门', entries: [{ keys: ['月'], content: '夜色', enabled: false, position: 'after_char' }] };
const node = {
  id: 42,
  name: '旅人',
  fullPath: 'author/guest',
  is_public: true,
  related_lorebooks: [-1, 8, 8],
  definition: { description: '信使', embedded_lorebook: book },
};
afterEach(() => {
  vi.unstubAllGlobals();
});
it('sends only an explicit public search and excludes hidden results', async () => {
  const fetch = vi.fn().mockResolvedValue(
    Response.json({
      data: { nodes: [node, { ...node, is_public: false }, { ...node, is_unlisted: true }], count: 20 },
    }),
  );
  vi.stubGlobal('fetch', fetch);
  const result = await searchChub('characters', '山 & 月', 1, signal);
  expect(result.hits).toHaveLength(1);
  expect(result.more).toBe(true);
  if (!result.hits[0]) throw new Error('missing card');
  expect(original(result.hits[0])).toBe('https://chub.ai/characters/author/guest');
  const [url, init] = fetch.mock.calls[0] ?? [];
  expect(new URL(url).searchParams.get('search')).toBe('山 & 月');
  expect(new URL(url).searchParams.get('nsfw')).toBe('false');
  expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal });
});
it('separates embedded lore, preserves disabled entries and ignores sentinel ids', () => {
  const picks = fromNode('characters', 42, node);
  expect(picks).toHaveLength(2);
  expect(picks[0]?.related).toEqual([8]);
  expect(picks[1]?.item).toMatchObject({
    name: '山门',
    entries: [{ disabled: true, position: 'after_char', keys: ['月'] }],
  });
});
it('understands Chub lorebook result paths and detail definitions', async () => {
  const lore = { ...node, fullPath: 'lorebooks/author/moon' };
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ data: { nodes: [lore] } }))
      .mockResolvedValueOnce(Response.json({ node: lore })),
  );
  const { hits } = await searchChub('lorebooks', 'moon', 1, signal);
  if (!hits[0]) throw new Error('missing book');
  expect(original(hits[0])).toBe('https://chub.ai/lorebooks/author/moon');
  expect((await downloadChub('lorebooks', 42, signal))[0]?.item.name).toBe('山门');
});
it('does not create empty or mismatched cards on rejected downloads', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Blocked', { status: 403 })));
  await expect(downloadChub('characters', 42, signal)).rejects.toThrow('403');
  expect(() => fromNode('characters', 43, node)).toThrow();
  expect(() => fromNode('characters', 42, { ...node, definition: null })).toThrow();
});
it('reads exported files without sending any request', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const file = (data: unknown) => new File([JSON.stringify(data)], 'sample.json');
  expect(
    await fromFile(file({ spec: 'chara_card_v3', data: { name: '旅人', description: '信使', character_book: book } })),
  ).toHaveLength(2);
  expect((await fromFile(file({ entries: { '27': { content: '雨', keys: ['山'] } } })))[0]?.item).toMatchObject({
    entries: [{ id: '27' }],
  });
  await expect(fromFile(file({ name: 'not a card' }))).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});

it('分类排行保留原站位置，满页 count 是本页数量时还能继续翻页', async () => {
  const nodes = Array.from({ length: 12 }, (_, i) => ({
    ...node,
    id: i + 1,
    fullPath: 'lorebooks/a/b',
    n_favorites: 4,
    nMessages: -1,
    is_public: i > 0,
  }));
  const fetch = vi.fn().mockResolvedValue(Response.json({ data: { nodes, count: 12 } }));
  vi.stubGlobal('fetch', fetch);
  const result = await searchChub('lorebooks', '', 2, signal, { sort: 'trending', topic: 'Slice of Life' });
  const url = new URL(fetch.mock.calls[0]?.[0]);
  expect(url.searchParams.get('topics')).toBe('Slice of Life');
  expect(url.searchParams.get('namespace')).toBe('lorebooks');
  expect(url.searchParams.get('sort')).toBe('trending');
  expect(result.more).toBe(true);
  expect(result.hits[0]).toMatchObject({ position: 14, favorites: 4 });
  expect(result.hits[0]?.messages).toBeUndefined();
});

it('未确认不发送成人请求，拦截普通目录混入的分级条目和直接读取', async () => {
  const fetch = vi.fn().mockImplementation(() =>
    Response.json({
      data: {
        nodes: [
          node,
          { ...node, id: 43, topics: ['NSFW'] },
          { ...node, id: 44, nsfw_image: true },
          { ...node, id: 45, labels: ['NSFL'] },
        ],
      },
    }),
  );
  vi.stubGlobal('fetch', fetch);
  const board = { sort: 'trending', topic: '', adultOnly: true } as const;
  await expect(searchChub('characters', '', 1, signal, board)).rejects.toThrow('年龄');
  expect(fetch).not.toHaveBeenCalled();
  expect((await searchChub('characters', '', 1, signal)).hits.map((h) => h.id)).toEqual([42]);
  expect(() => fromNode('characters', 42, { ...node, nsfw: true })).toThrow('年龄');
  const result = await searchChub('characters', '', 1, signal, board, true);
  expect(result.hits.map((h) => h.id)).toEqual([43, 44]);
  const params = new URL(fetch.mock.calls[1]?.[0]).searchParams;
  expect(params.get('nsfw')).toBe('true');
  expect(params.get('nsfl')).toBe('false');
  expect(params.get('topics')).toBe('NSFW');
});
