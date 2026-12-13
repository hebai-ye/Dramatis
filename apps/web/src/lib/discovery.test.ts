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
