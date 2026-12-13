import { type Card, importCardFromJson, importCardFromPng, parseWorldBook, type WorldBook } from '@dramatis/core';
import { looksLikePng } from '../hooks/useImport';
import { adultArchive, adultLabel } from './adult-content';

export type Catalog = 'characters' | 'lorebooks';
export const chubOrders = {
  default: '原站顺序',
  trending: '热门趋势',
  n_favorites: '收藏榜',
  download_count: '下载榜',
  created_at: '最新发布',
} as const;
export type ChubOrder = keyof typeof chubOrders;
export interface ChubBoard {
  sort: ChubOrder;
  topic: string;
  adultOnly?: boolean;
}
export const defaultBoard: ChubBoard = { sort: 'default', topic: '' };

export interface Hit {
  kind: Catalog;
  id: number;
  name: string;
  path: string;
  summary: string;
  adult?: boolean;
  favorites?: number;
  messages?: number;
  position?: number;
  tags?: string[];
  cover?: string;
}
export interface Picked {
  key: string;
  item: Card | WorldBook;
  warnings: string[];
  related: number[];
  source: string;
}

export const pageSize = 12;
const sizeLimit = 8 * 1024 * 1024;
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const validId = (id: unknown): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id > 0;

export function original(hit: Hit) {
  const parts = hit.path.split('/');
  if (parts[0] === hit.kind) parts.shift();
  if (parts.length !== 2 || parts.some((part) => !part || part === '.' || part === '..'))
    return `https://chub.ai/${hit.kind}`;
  return `https://chub.ai/${hit.kind}/${parts.map(encodeURIComponent).join('/')}`;
}

async function get(path: string, signal: AbortSignal) {
  const response = await fetch(`https://api.chub.ai/${path}`, {
    signal,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    cache: 'no-store',
  });
  if (!response.ok || !response.body)
    throw new Error(`Chub 暂时无法提供此内容（${response.status}）。可前往原站下载公开文件。`);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let result = '',
    size = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.byteLength;
    if (size > sizeLimit) {
      await reader.cancel();
      throw new Error('返回数据超过 8 MB，请从原站下载。');
    }
    result += decoder.decode(chunk.value, { stream: true });
  }
  try {
    return object(JSON.parse(result + decoder.decode()));
  } catch {
    throw new Error('Chub 未返回可读取的数据，请从原站下载。');
  }
}

function rating(n: Record<string, unknown>) {
  const tags = [n.topics, n.labels, object(n.definition).tags].flat().map(text);
  const adult =
    n.nsfw === true || n.is_nsfw === true || n.nsfw_image === true || adultLabel(text(n.name)) || tags.some(adultLabel);
  const excluded =
    n.nsfl === true ||
    n.is_nsfl === true ||
    tags.some((t) => /^nsfl$/i.test(t)) ||
    (adult && tags.some((t) => /^(minor|underage|loli|shota|未成年|儿童)$/iu.test(t)));
  return { adult, excluded };
}

export async function searchChub(
  kind: Catalog,
  query: string,
  page: number,
  signal: AbortSignal,
  board: ChubBoard = defaultBoard,
  allowAdult = false,
) {
  if (!allowAdult && (board.adultOnly || adultLabel(board.topic) || adultLabel(query)))
    throw new Error('请先在设置中确认年龄并开启成人内容。');
  const params = new URLSearchParams({
    search: query.trim(),
    first: String(pageSize),
    page: String(page),
    nsfw: String(allowAdult),
    nsfl: 'false',
    namespace: kind,
  });
  if (board.sort !== 'default') params.set('sort', board.sort);
  if (board.topic) params.set('topics', board.topic);
  else if (board.adultOnly) params.set('topics', 'NSFW');
  const data = object((await get(`search?${params}`, signal)).data);
  if (!Array.isArray(data.nodes)) throw new Error('Chub 目录格式已变化，请前往原站。');
  const hits: Hit[] = [];
  for (const [index, raw] of data.nodes.slice(0, pageSize).entries()) {
    const n = object(raw);
    if (!validId(n.id) || !text(n.name) || n.is_public === false || n.is_unlisted === true) continue;
    const { adult, excluded } = rating(n);
    if (excluded || (adult && !allowAdult) || (board.adultOnly && !adult)) continue;
    const path = text(n.fullPath);
    if (!path || path.startsWith('lorebooks/') !== (kind === 'lorebooks')) continue;
    hits.push({
      kind,
      id: n.id,
      ...(adult ? { adult: true } : {}),
      position: (page - 1) * pageSize + index + 1,
      ...(validId(n.n_favorites) || n.n_favorites === 0 ? { favorites: n.n_favorites } : {}),
      ...(validId(n.nMessages) || n.nMessages === 0 ? { messages: n.nMessages } : {}),
      name: text(n.name),
      path,
      cover: text(n.avatar_url),
      tags: Array.isArray(n.topics) ? [...new Set(n.topics.map(text).filter(Boolean))] : [],
      summary: [text(n.tagline), text(n.description)].filter(Boolean).join('\n'),
    });
  }
  return {
    hits,
    more: data.nodes.length >= pageSize || (typeof data.count === 'number' && page * pageSize < data.count),
  };
}

function bookPick(raw: unknown, name: string, key: string, source: string): Picked {
  const root = object(raw);
  const rows = Array.isArray(root.entries)
    ? root.entries
    : Object.entries(object(root.entries)).map(([uid, value]) => ({ uid, ...object(value) }));
  if (!rows.length || !rows.some((row) => text(object(row).content)))
    throw new Error('世界书缺少有效条目，未加入清单。');
  const normalized = rows
    .filter((row) => typeof object(row).content === 'string')
    .map((row, index) => {
      const entry = object(row);
      const position = entry.position === 'after_char' ? 1 : entry.position === 'before_char' ? 0 : entry.position;
      return {
        ...entry,
        uid: entry.uid ?? entry.id ?? index,
        position,
        comment: entry.comment ?? entry.name,
        order: entry.order ?? entry.insertion_order,
        disable: entry.disable === true || entry.enabled === false,
        caseSensitive: entry.caseSensitive ?? entry.case_sensitive,
      };
    });
  const { book, warnings } = parseWorldBook({ ...root, entries: normalized }, text(root.name) || name);
  const notices = warnings.map((w) => w.message);
  if (normalized.length !== rows.length) notices.push(`已跳过${rows.length - normalized.length}条无正文的记录。`);
  if (key.startsWith('lorebooks:')) book.extensions.chubSource = source;
  return { key, item: book, warnings: notices, related: [], source };
}

function cardPicks(
  result: ReturnType<typeof importCardFromJson>,
  key: string,
  source: string,
  related: number[] = [],
): Picked[] {
  const { card, warnings } = result;
  if (warnings.some((w) => w.code === 'missing-name')) throw new Error('文件缺少角色名称。请使用角色卡 PNG 或 JSON。');
  const picked: Picked = { key, item: card, source, related, warnings: warnings.map((w) => w.message) };
  if (card.embeddedWorldBook !== null) {
    try {
      return [picked, bookPick(card.embeddedWorldBook, `${card.name} · 内嵌世界书`, `${key}:embedded`, source)];
    } catch {
      picked.warnings.push('内嵌世界书没有可用条目，只保留卡内原文。');
    }
  }
  return [picked];
}

export function fromNode(kind: Catalog, id: number, raw: unknown, allowAdult = false): Picked[] {
  const n = object(raw),
    def = object(n.definition);
  if (n.id !== id || !validId(id) || !text(n.name) || n.is_public === false || n.is_unlisted === true)
    throw new Error('未取得匹配的公开素材。');
  const { adult, excluded } = rating(n);
  if (excluded) throw new Error('该素材不支持导入。');
  if (adult && !allowAdult) throw new Error('请先在设置中确认年龄并开启成人内容。');
  const source = original({ kind, id, name: text(n.name), path: text(n.fullPath), summary: '' });
  const key = `${kind}:${id}`;
  if (kind === 'lorebooks') return [bookPick(def.embedded_lorebook ?? def, text(n.name), key, source)];
  if (!text(def.description) && !text(def.personality) && !text(def.tavern_personality))
    throw new Error('作者未公开完整角色定义，请查看原站。');
  const related = [n.related_lorebooks, object(object(def.extensions).chub).related_lorebooks].flat().filter(validId);
  const data = {
    ...def,
    first_mes: text(def.first_mes) || text(def.first_message),
    name: n.name,
    creator: text(n.fullPath).split('/').at(-2),
    personality: text(def.personality) || text(def.tavern_personality),
    character_book: def.embedded_lorebook ?? def.character_book,
    tags: n.topics,
    extensions: { ...object(def.extensions), chubSource: source, chubDefinition: def },
  };
  return cardPicks(
    importCardFromJson(JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data }), source),
    key,
    source,
    [...new Set(related)],
  );
}

export async function downloadChub(kind: Catalog, id: number, signal: AbortSignal, allowAdult = false) {
  if (!validId(id)) throw new Error('素材编号无效。');
  const data = await get(`api/${kind}/${id}?full=true`, signal);
  return fromNode(kind, id, data.node, allowAdult);
}

export async function fromFile(file: File): Promise<Picked[]> {
  if (file.size > 32 * 1024 * 1024) throw new Error('单个文件不能超过 32 MB。');
  const key = `file:${file.name}:${file.size}:${file.lastModified}`;
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (looksLikePng(bytes)) return cardPicks(await importCardFromPng(bytes, file.name), key, file.name);
  const json = new TextDecoder().decode(bytes);
  const raw = object(JSON.parse(json));
  if ('entries' in raw) return [bookPick(raw, file.name.replace(/\.json$/i, ''), key, file.name)];
  if (
    !(
      'description' in raw ||
      'personality' in raw ||
      'first_mes' in raw ||
      'description' in object(raw.data) ||
      'personality' in object(raw.data) ||
      'first_mes' in object(raw.data)
    )
  )
    throw new Error('请选择角色卡或世界书文件。');
  return cardPicks(importCardFromJson(json, file.name), key, file.name);
}

export async function downloadPage(page: import('./page-archive').PageCard, signal: AbortSignal, allowAdult = false) {
  if (adultArchive(page) && !allowAdult) throw new Error('请先在设置中确认年龄并开启成人内容。');
  const path = new URL(page.url).pathname;
  if (page.site !== 'Chub AI' || !path.startsWith(`/${page.kind}/`)) throw new Error('请从原站添加导出文件。');
  const result = await get(`api${path}?full=true`, signal);
  const node = object(result.node);
  if (
    !validId(node.id) ||
    original({ kind: page.kind, id: node.id, path: text(node.fullPath), name: '', summary: '' }) !== page.url
  )
    throw new Error('原站未返回对应的公开定义。');
  return fromNode(page.kind, node.id, node, allowAdult);
}
