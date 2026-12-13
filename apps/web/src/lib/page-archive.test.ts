import { expect, it } from 'vitest';
import { pageCard } from './page-archive';

it('keeps public detail paths but discards navigation tokens and untrusted covers', () => {
  expect(
    pageCard('https://www.chub.ai/lorebooks/author/book?token=secret#part', 'Book', 'https://example.com/cover'),
  ).toEqual({
    url: 'https://chub.ai/lorebooks/author/book',
    site: 'Chub AI',
    kind: 'lorebooks',
    name: 'Book',
    author: 'author',
  });
  expect(pageCard('https://character-tavern.com/character/author/abc')?.site).toBe('Character Tavern');
  expect(pageCard('https://www.taverncard.com/en/cards/example')?.site).toBe('TavernCard');
});
it.each([
  'javascript:alert(1)',
  'https://chub.ai.evil.test/characters/a/b',
  'https://chub.ai/characters/a/%2Ffoo',
  'https://chub.ai/characters/a/..',
  'http://chub.ai/characters/a/b',
  'https://me:pass@chub.ai/characters/a/b',
  'https://character-tavern.com/login',
])('rejects non-public archive path %s', (url) => {
  expect(pageCard(url)).toBeNull();
});
