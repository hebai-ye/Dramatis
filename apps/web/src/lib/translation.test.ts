import { createProviderProfile } from '@dramatis/core';
import { afterEach, expect, it, vi } from 'vitest';
import { canTranslate, checkTranslation, localTranslation, modelTranslation, translatePageText } from './translation';

afterEach(() => vi.unstubAllGlobals());
const config = {
  active: createProviderProfile({ name: 'test', model: 'fixture', baseUrl: 'https://example.invalid/v1' }),
  apiKey: 'fixture',
  keyLoading: false,
  keyError: null,
  vaultLocked: false,
};
it('protects placeholders and disposes the device engine without a network request', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const destroy = vi.fn();
  vi.stubGlobal('Translator', {
    create: async () => ({ translate: async (t: string) => (t === 'Hello' ? '你好' : t), destroy }),
  });
  expect(await localTranslation('Hello {{user}}', 'en', 'zh', new AbortController().signal, vi.fn())).toBe(
    '你好 {{user}}',
  );
  expect(fetch).not.toHaveBeenCalled();
  expect(destroy).toHaveBeenCalledOnce();
});
it('never switches to network on device failure', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('Translator', {
    create: async () => {
      throw new Error('unavailable');
    },
  });
  await expect(localTranslation('hello', 'en', 'zh', new AbortController().signal, vi.fn())).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});
it('rejects changed placeholders, blank text and locked credentials', () => {
  expect(() => checkTranslation('{{user}}', '{{char}}')).toThrow();
  expect(() => checkTranslation('hello', ' ')).toThrow();
  expect(canTranslate({ ...config, vaultLocked: true })).toBe(false);
  expect(canTranslate({ ...config, apiKey: '' })).toBe(false);
});
it('submits only the selected text and translation instruction, with no tools', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValue(Response.json({ choices: [{ message: { content: '你好' }, finish_reason: 'stop' }] }));
  vi.stubGlobal('fetch', fetch);
  expect(await modelTranslation('Hello', 'zh', config, new AbortController().signal)).toBe('你好');
  const [, init] = fetch.mock.calls[0] ?? [];
  const body = JSON.parse(init.body);
  expect(body.messages).toEqual([
    { role: 'system', content: expect.stringContaining('简体中文') },
    { role: 'user', content: 'Hello' },
  ]);
  expect(body.tools).toBeUndefined();
});

it('translates the whole page in a single batch and keeps Chinese and duplicate titles out of requests', async () => {
  const fetch = vi.fn().mockResolvedValue(
    Response.json({
      choices: [{ message: { content: JSON.stringify(['月夜', '山城', '你好 {{char}}']) }, finish_reason: 'stop' }],
    }),
  );
  vi.stubGlobal('fetch', fetch);
  const results = new Map();
  await translatePageText(
    ['Moon', 'City', 'Moon', '已经是中文', 'Hello {{char}}'],
    'model',
    config,
    new AbortController().signal,
    (k, v) => results.set(k, v),
  );
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(results.size).toBe(3);
  expect(results.get('City')).toBe('山城');
  expect(results.get('Hello {{char}}')).toBe('你好 {{char}}');
});
it('uses a single local translator for all titles, summaries and book entries of the same language', async () => {
  const create = vi.fn().mockResolvedValue({ translate: async (t: string) => `中文${t}`, destroy: vi.fn() });
  vi.stubGlobal('Translator', { create });
  const progress = vi.fn();
  await translatePageText(
    ['Moon', 'City', 'Rain {{char}}', 'Moon'],
    'local',
    config,
    new AbortController().signal,
    progress,
  );
  expect(create).toHaveBeenCalledTimes(1);
  expect(progress).toHaveBeenCalledTimes(3);
  expect(progress).toHaveBeenCalledWith('Rain {{char}}', '中文Rain {{char}}');
});
