import type { Hit } from './discovery';
import type { PageCard } from './page-archive';

export function rankCharacters(hits: Hit[], shelf: PageCard[], library: { tags: string[] }[]) {
  const authors = new Set<string>();
  const tags = new Set<string>();
  const add = (list: string[]) => {
    for (const tag of list) if (tag.trim()) tags.add(tag.trim().toLowerCase());
  };
  for (const card of library) add(card.tags);
  for (const saved of shelf) {
    if (saved.kind !== 'characters') continue;
    if (saved.site === 'Chub AI' && saved.author) authors.add(saved.author.toLowerCase());
    add(saved.tags ?? []);
  }
  const scores = hits.map((h) => {
    const author = h.path.split('/').at(-2)?.toLowerCase();
    const known = !!author && authors.has(author);
    const matches = (h.tags ?? []).filter((tag) => tags.has(tag.trim().toLowerCase()));
    const reasons = [...(known ? ['收藏过该作者'] : []), ...matches.slice(0, 3)];
    return { id: h.id, score: (known ? 3 : 0) + Math.min(5, matches.length), reason: reasons.join(' · ') };
  });
  return scores.sort((a, b) => b.score - a.score);
}

const categories: [string, RegExp][] = [
  ['日常', /日常|生活|邻居|室友|slice of life|roommate|everyday/i],
  ['奇幻', /奇幻|魔法|异世界|精灵|fantasy|magic|isekai|dragon/i],
  ['恋爱', /恋爱|浪漫|青梅竹马|romance|romantic|childhood friend/i],
  ['科幻', /科幻|星际|赛博|sci[ -]?fi|cyberpunk|spaceship/i],
  ['冒险', /冒险|探险|地下城|adventure|dungeon|rpg/i],
  ['悬疑', /悬疑|侦探|推理|mystery|detective/i],
  ['恐怖', /恐怖|惊悚|horror|thriller/i],
  ['世界构建', /世界观|世界构建|地理|world[ -]?building|geography/i],
];

export function archiveTopics(card: PageCard) {
  const text = [card.name, ...(card.tags ?? [])].join(' ').replace(/[_-]/g, ' ');
  const labels = categories.filter(([, pattern]) => pattern.test(text)).map(([label]) => label);
  return labels.length ? labels : ['未分类'];
}

// One vote per saved work per topic or author. Don't let a saved work vote for itself.
export function archiveBoard(cards: PageCard[], saved: PageCard[], topic: string, rank: boolean) {
  const votes = new Map<string, number>();
  const known = new Set(saved.map((d) => d.url));
  const author = (d: PageCard) => JSON.stringify([d.site, d.author.toLowerCase()]);
  for (const d of saved) {
    for (const key of [...archiveTopics(d).filter((t) => t !== '未分类'), ...(d.author ? [author(d)] : [])]) {
      votes.set(key, (votes.get(key) ?? 0) + 1);
    }
  }
  const counts = new Map<string, number>();
  const rows = cards
    .map((card) => {
      const labels = archiveTopics(card);
      for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);
      const self = known.has(card.url) ? 1 : 0;
      const affinity = (key: string) => Math.max(0, (votes.get(key) ?? 0) - self);
      const sameAuthor = card.author ? affinity(author(card)) : 0;
      const sameTopic = Math.max(0, ...labels.map(affinity));
      return { card, labels, score: 2 * sameAuthor + sameTopic, sameAuthor, sameTopic };
    })
    .filter((r) => !topic || r.labels.includes(topic));
  if (rank) rows.sort((a, b) => b.score - a.score);
  return { rows, counts: [...counts].sort((a, b) => b[1] - a[1]) };
}
