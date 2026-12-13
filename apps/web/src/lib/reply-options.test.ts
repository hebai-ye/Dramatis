import { expect, it } from 'vitest';
import { parseIdeas } from './reply-options';

it('接受三条草稿及代码块，拒绝残缺或空白建议', () => {
  expect(parseIdeas('```json\n[" 好 ","为什么","#离开"]\n```')).toEqual(['好', '为什么', '#离开']);
  for (const bad of ['[]', '["a","b"," "]', '["a","b",1]', '半句']) expect(() => parseIdeas(bad)).toThrow();
});
