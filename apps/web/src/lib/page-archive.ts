export type Site = 'Chub AI' | 'Character Tavern' | 'TavernCard';
export interface PageCard {
  url: string;
  name: string;
  author: string;
  site: Site;
  kind: 'characters' | 'lorebooks';
  cover?: string;
  tags?: string[];
  adult?: boolean;
}
export const sites: Record<Site, string> = {
  'Chub AI': 'https://chub.ai/characters',
  'Character Tavern': 'https://character-tavern.com/search/cards',
  TavernCard: 'https://www.taverncard.com/',
};
export function pageCard(input: string, title = '', image = ''): PageCard | null {
  try {
    const u = new URL(input);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
    const host = u.hostname.replace(/^www\./, '');
    const path = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    if (path.some((p) => /[/?#\\]/.test(p) || Array.from(p).some((c) => c.charCodeAt(0) < 32) || p.length > 240))
      return null;
    let site: Site;
    if (
      ['chub.ai', 'venus.chub.ai', 'characterhub.org'].includes(host) &&
      path.length === 3 &&
      ['characters', 'lorebooks'].includes(path[0] ?? '')
    )
      site = 'Chub AI';
    else if (host === 'character-tavern.com' && path.length === 3 && path[0] === 'character') site = 'Character Tavern';
    else if (
      host === 'taverncard.com' &&
      path.length >= 2 &&
      (path.length <= 3 ||
        (path.length === 4 &&
          /^[a-z]{2}$/i.test(path[0] ?? '') &&
          path[1] === 'character' &&
          /^[a-f0-9-]{36}$/i.test(path[2] ?? ''))) &&
      ['card', 'cards', 'character', 'characters'].includes(path.length === 4 ? (path[1] ?? '') : (path.at(-2) ?? ''))
    )
      site = 'TavernCard';
    else return null;
    const url = `${new URL(sites[site]).origin}/${path.map(encodeURIComponent).join('/')}`;
    const name = (title.trim() || path.at(-1)?.replace(/[-_]/g, ' ') || '未命名').slice(0, 100);
    const card: PageCard = {
      url,
      name,
      site,
      author: site === 'TavernCard' ? '' : (path[1] ?? ''),
      kind: path[0] === 'lorebooks' ? 'lorebooks' : 'characters',
    };
    if (image) {
      try {
        const cover = new URL(image);
        if (
          cover.protocol === 'https:' &&
          !cover.username &&
          !cover.password &&
          !cover.port &&
          ['avatars.charhub.io', 'ct-cards.storage.character-tavern.com', 'img.taverncard.com'].includes(cover.hostname)
        )
          card.cover = cover.origin + cover.pathname;
      } catch {
        /* 离线网页中的本机相对图片不回传。 */
      }
    }
    return card;
  } catch {
    return null;
  }
}

// HTML is inert. Never insert downloaded nodes into the app or fetch their assets.
export function readPage(html: string, plain: string, site: Site): PageCard[] {
  const seen = new Map<string, PageCard>();
  const accept = (card: PageCard | null) => {
    if (card && !seen.has(card.url) && seen.size < 300) seen.set(card.url, card);
  };
  if (html) {
    const template = document.createElement('template');
    template.innerHTML = html;
    const root = template.content;
    const canonical =
      root.querySelector('link[rel="canonical"]')?.getAttribute('href') ||
      root.querySelector('meta[property="og:url"]')?.getAttribute('content') ||
      '';
    const base = canonical || sites[site];
    accept(
      pageCard(
        canonical,
        root.querySelector('h1')?.textContent || '',
        root.querySelector('meta[property="og:image"]')?.getAttribute('content') || '',
      ),
    );
    for (const a of root.querySelectorAll('a[href]')) {
      const href = a.getAttribute('href')?.trim();
      if (!href || href.startsWith('#') || href.startsWith('?')) continue;
      const img = a.querySelector('img');
      const title =
        a.querySelector('h2,h3,[data-title]')?.textContent ||
        img?.getAttribute('alt') ||
        a.getAttribute('title') ||
        a.textContent ||
        '';
      try {
        accept(
          pageCard(
            new URL(href, base).href,
            title.replace(/\s+/g, ' '),
            img?.getAttribute('src') || a.getAttribute('data-cover') || '',
          ),
        );
      } catch {
        /* 非链接 */
      }
    }
  }
  for (const link of plain.match(/https:\/\/[^\s<>"']+/g) ?? []) accept(pageCard(link));
  return [...seen.values()];
}

export function readShelf(key: string): PageCard[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (!Array.isArray(saved)) return [];
    return saved.flatMap((value) => {
      const card = pageCard(value?.url, value?.name, value?.cover);
      if (card && value?.adult === true) card.adult = true;
      if (card && Array.isArray(value?.tags))
        card.tags = value.tags.filter((tag: unknown) => typeof tag === 'string' && tag.length <= 100).slice(0, 50);
      return card ? [card] : [];
    });
  } catch {
    return [];
  }
}
