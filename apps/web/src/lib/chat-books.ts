import {
  type ConversationModes,
  createBlankWorldBook,
  createWorldBookEntry,
  type WorldBook,
  type WorldBookId,
  worldBookId,
} from '@dramatis/core';
import { UNLIMITED_PROMPT } from '../prompt/unlimitedPreset';

export const unlimitedId = worldBookId('builtin:mengyan:unlimited');
let builtin: WorldBook | undefined;
function unlimitedBook() {
  if (!builtin)
    builtin = {
      ...createBlankWorldBook('无限制'),
      id: unlimitedId,
      entries: [
        { ...createWorldBookEntry({ title: '无限制', content: UNLIMITED_PROMPT, constant: true }), id: 'unlimited' },
      ],
    };
  return builtin;
}

export function chatBooks(
  defaults: WorldBook[],
  library: WorldBook[],
  modes: ConversationModes | undefined,
  adult: boolean,
) {
  const books = new Map<WorldBookId, WorldBook>();
  for (const book of [...library, ...defaults]) {
    if (book.deletedAt == null && book.id !== unlimitedId) books.set(book.id, book);
  }
  const base = defaults.map((book) => book.id).filter((id) => books.has(id));
  const selected = new Set(base);
  const added = new Set(modes?.bookMounts?.add ?? []);
  if (!modes?.bookMounts && modes?.unlimited) added.add(unlimitedId);
  for (const id of added) selected.add(id);
  for (const id of modes?.bookMounts?.remove ?? []) selected.delete(id);
  if (adult && UNLIMITED_PROMPT) books.set(unlimitedId, unlimitedBook());
  return {
    base,
    choices: [...books.values()],
    active: [...selected].flatMap((id) => books.get(id) ?? []),
    paused: selected.has(unlimitedId) && !books.has(unlimitedId),
  };
}
export type ChatBooks = ReturnType<typeof chatBooks>;

export function mountPatch(books: ChatBooks, chosen: WorldBookId[], reset = false): Partial<ConversationModes> {
  const selected = new Set(chosen);
  if (books.paused && !reset) selected.add(unlimitedId);
  return {
    unlimited: false,
    bookMounts: {
      add: [...selected].filter((id) => !books.base.includes(id)),
      remove: books.base.filter((id) => !selected.has(id)),
    },
  };
}
