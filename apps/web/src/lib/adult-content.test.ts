import { afterEach, expect, it, vi } from 'vitest';
import { adultArchive, adultEnabled, setAdultEnabled } from './adult-content';

afterEach(() => vi.unstubAllGlobals());
it('按账号独立保存开关，不保存年龄等个人信息', () => {
  const data = new Map<string, string>();
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key),
    setItem: (key: string, v: string) => data.set(key, v),
    removeItem: (key: string) => data.delete(key),
  });
  expect(adultEnabled('a')).toBe(false);
  setAdultEnabled('a', true);
  expect(adultEnabled('a')).toBe(true);
  expect(adultEnabled('b')).toBe(false);
  expect([...data.values()]).toEqual(['confirmed']);
  setAdultEnabled('a', false);
  expect(adultEnabled('a')).toBe(false);
  expect(data.size).toBe(0);
});
it('本机存储不可用时保持关闭并将写入失败反馈给界面', () => {
  const deny = () => {
    throw new Error('存储不可用');
  };
  vi.stubGlobal('localStorage', { getItem: deny, setItem: deny });
  expect(adultEnabled('a')).toBe(false);
  expect(() => setAdultEnabled('a', true)).toThrow('存储不可用');
});
it('识别已标记的档案和旧版收藏', () => {
  expect(adultArchive({ name: '旧版', tags: ['NSFW'] })).toBe(true);
  expect(adultArchive({ name: '[18+] 示例' })).toBe(true);
  expect(adultArchive({ name: '示例', adult: true })).toBe(true);
  expect(adultArchive({ name: 'SFW 示例' })).toBe(false);
});
