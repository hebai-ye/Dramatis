import { createBlankWorldBook, defaultConversationModes, matchWorldBookEntries } from '@dramatis/core';
import { expect, it } from 'vitest';
import { chatBooks, mountPatch, unlimitedId } from './chat-books';

it('多书单独挂载、移除和恢复，不改世界，默认书单后续新增继续生效', () => {
  const a = createBlankWorldBook('A'),
    b = createBlankWorldBook('B'),
    c = createBlankWorldBook('C');
  const modes = defaultConversationModes();
  const books = chatBooks([a], [a, b], modes, false);
  const changed = { ...modes, ...mountPatch(books, [b.id, b.id]) };
  expect(chatBooks([a, c], [a, b, c], changed, false).active).toEqual([c, b]);
  expect(chatBooks([a], [a, b], modes, false).active).toEqual([a]);
  expect(chatBooks([a], [a, b], { ...changed, ...mountPatch(books, books.base, true) }, false).active).toEqual([a]);
});
it('旧开关仅在年龄确认后迁为一条常驻世界书；可与其他书并用并独立卸载', () => {
  const a = createBlankWorldBook('A');
  const modes = { ...defaultConversationModes(), unlimited: true };
  const paused = chatBooks([a], [a], modes, false);
  expect(paused.active).toEqual([a]);
  const restored = chatBooks([a], [a], { ...modes, ...mountPatch(paused, [a.id]) }, true);
  expect(restored.active.map((b) => b.id)).toEqual([a.id, unlimitedId]);
  expect(
    restored.active.flatMap((book) => matchWorldBookEntries(book, { scanLines: [] })).map((m) => m.bookId),
  ).toEqual([unlimitedId]);
  const removed = mountPatch(restored, [a.id]);
  expect(removed.unlimited).toBe(false);
  expect(chatBooks([a], [a], { ...modes, ...removed }, true).active).toEqual([a]);
});
