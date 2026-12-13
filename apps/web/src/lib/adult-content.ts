import { useSyncExternalStore } from 'react';

const changed = 'mengyan-adult-content-changed';
const key = (account: string) => `mengyan.adult.v1.${account}`;
function subscribe(listener: () => void) {
  window.addEventListener('storage', listener);
  window.addEventListener(changed, listener);
  window.addEventListener('pageshow', listener);
  return () => {
    window.removeEventListener('storage', listener);
    window.removeEventListener(changed, listener);
    window.removeEventListener('pageshow', listener);
  };
}
export function adultEnabled(account: string) {
  try {
    return !!account && localStorage.getItem(key(account)) === 'confirmed';
  } catch {
    return false;
  }
}
export function useAdultEnabled(account: string) {
  return useSyncExternalStore(
    subscribe,
    () => adultEnabled(account),
    () => false,
  );
}
export function setAdultEnabled(account: string, allow: boolean) {
  if (!account) throw new Error('缺少当前账号');
  if (allow) localStorage.setItem(key(account), 'confirmed');
  else localStorage.removeItem(key(account));
  window.dispatchEvent(new Event(changed));
}

export function adultLabel(value: string) {
  return /(?:^|[^a-z0-9])(?:nsfw|18\s*\+|r[- ]?18|adult(?: only)?|explicit|porn(?:ographic)?)(?:$|[^a-z0-9])|成人内容|色情|仅限成人|成人向/iu.test(
    value,
  );
}
export function adultArchive(card: { adult?: boolean; name: string; tags?: string[] }) {
  return card.adult === true || adultLabel(card.name) || !!card.tags?.some(adultLabel);
}
