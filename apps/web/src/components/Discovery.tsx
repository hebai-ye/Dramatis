import type { CardId, WorldBookId } from '@dramatis/core';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { adultArchive, useAdultEnabled } from '../lib/adult-content';
import type { DramatisDb } from '../lib/db';
import { activeDbName } from '../lib/db';
import {
  type Catalog,
  type ChubBoard,
  chubOrders,
  defaultBoard,
  downloadChub,
  downloadPage,
  fromFile,
  type Hit,
  original,
  type Picked,
  searchChub,
} from '../lib/discovery';
import { type PageCard, pageCard, readShelf, type Site, sites as sources } from '../lib/page-archive';
import { rankCharacters } from '../lib/recommend';
import type { SessionApi } from '../lib/session';
import { tavernIndex } from '../lib/tavern-index';
import type { TranslatorConfig } from '../lib/translation';
import { useDialogActions } from './DialogShell';
import { PageShelf } from './PageShelf';
import { ReaderTranslation, Translated, TranslatorPanel } from './TranslatorPanel';
import { Trial } from './Trial';

type CatalogPage = {
  board?: ChubBoard;
  single?: boolean;
  hits: Hit[];
  page: number;
  more: boolean;
  query: string;
  kind: Catalog;
};
const topics: Record<string, string> = {
  Fantasy: '奇幻',
  'Slice of Life': '日常',
  Romance: '恋爱',
  'Sci-Fi': '科幻',
  Adventure: '冒险',
  Horror: '恐怖',
  Mystery: '悬疑',
  RPG: '角色扮演',
  'World Building': '世界构建',
};
type Visit = { result: CatalogPage | null; scroll: number; stars?: boolean };
type BrowserTab = {
  id: number;
  view: Visit;
  past: Visit[];
  future: Visit[];
  query: string;
  include: string;
  exclude: string;
  compact: boolean;
  recommend: boolean;
};
const emptyTab = (id: number): BrowserTab => ({
  id,
  view: { result: null, scroll: 0 },
  past: [],
  future: [],
  query: '',
  include: '',
  exclude: '',
  compact: false,
  recommend: false,
});
function tabName(page: CatalogPage | null) {
  if (page?.single) return page.query;
  if (!page) return '网页档案';
  const { sort, topic } = page.board ?? defaultBoard;
  return [
    page.query || (page.kind === 'characters' ? '角色卡' : '世界书'),
    Object.hasOwn(topics, topic) ? topics[topic] : topic,
    page.board?.adultOnly ? '18+' : '',
    sort === 'default' ? '' : chubOrders[sort],
    page.page,
  ]
    .filter(Boolean)
    .join(' · ');
}
export interface Selection {
  cardIds: CardId[];
  bookIds: WorldBookId[];
}
type Collection = Selection & { name: string; id: string };
const collectionKey = 'mengyan.materialCollections.v1';
interface Props {
  session: SessionApi;
  db: DramatisDb | null;
  providers: TranslatorConfig;
  account: string;
  disabled: boolean;
  finish: (selection: Selection | null) => void;
}

export default function Discovery(props: Props) {
  const allowAdult = useAdultEnabled(props.account);
  // A revoked preference in another window must also clear history, previews and pending requests.
  return <BrowserSession key={props.account + String(allowAdult)} {...props} allowAdult={allowAdult} />;
}
function BrowserSession({
  db,
  session,
  account,
  disabled,
  finish,
  providers,
  allowAdult,
}: Props & { allowAdult: boolean }) {
  const [collectionName, setCollectionName] = useState('');
  const [collections, setCollections] = useState<Collection[]>([]);
  useEffect(() => {
    let live = true;
    void db?.repository
      .getMeta<Collection[]>(collectionKey)
      .then((list) => {
        if (live) setCollections(list ?? []);
      })
      .catch(() => {
        if (live) setError('读取本机合集失败');
      });
    return () => {
      live = false;
    };
  }, [db]);
  const storageKey = `dramatis.webShelf.v1.${account}`;
  const [archive, setShelf] = useState(() => readShelf(storageKey));
  const shelf = useMemo(
    () => (allowAdult ? archive : archive.filter((card) => !adultArchive(card))),
    [archive, allowAdult],
  );
  const [drafts, setDrafts] = useState<Record<number, boolean>>({});
  const draft = Object.values(drafts).some(Boolean);
  const [tabs, setTabs] = useState<BrowserTab[]>(() => [emptyTab(1)]);
  const [tabId, setTabId] = useState(1);
  const lastSiteKey = `mengyan.browser.site.${account}`;
  const [source, setSource] = useState<Site>(() => {
    try {
      const last = localStorage.getItem(lastSiteKey);
      if (last === 'Character Tavern' || last === 'TavernCard') return last;
    } catch {
      /* Storage is optional. */
    }
    return 'Chub AI';
  });
  const [mountedFrame, setMountedFrame] = useState(source === 'Character Tavern');
  const [trending, setTrending] = useState(false);
  const [tools, setTools] = useState(false);
  const [filter, setFilter] = useState('');
  const [opening, setOpening] = useState(true);
  const [openingError, setOpeningError] = useState(false);
  const positions = useRef<Partial<Record<Site, number>>>({});
  const [archiveSite, setArchiveSite] = useState<Site>('Chub AI');

  const nextId = useRef(2);
  const [recommend, setRecommend] = useState(false);
  const [readerOrder, setReaderOrder] = useState<Hit[] | null>(null);
  const store = (cards: PageCard[]) => {
    const hidden = allowAdult ? [] : readShelf(storageKey).filter(adultArchive);
    const merged = [...hidden, ...cards.filter((d) => !hidden.some((h) => h.url === d.url))];
    localStorage.setItem(storageKey, JSON.stringify(merged));
    setShelf(merged);
  };
  const root = useRef<HTMLDivElement>(null);
  const chosen = useRef<HTMLDetailsElement>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CatalogPage | null>(null);
  const board = results?.board ?? defaultBoard;
  const tab = results?.kind ?? 'tavern';
  const [past, setPast] = useState<Visit[]>([]);
  const [future, setFuture] = useState<Visit[]>([]);
  const [include, setInclude] = useState('');
  const [exclude, setExclude] = useState('');
  const [compact, setCompact] = useState(false);
  const [onlyStars, setOnlyStars] = useState(false);
  const scroller = () => root.current?.closest<HTMLElement>('.modal-body');
  const snapshot = (): Visit => ({ result: results, stars: onlyStars, scroll: scroller()?.scrollTop ?? 0 });
  const pendingScroll = useRef<number | null>(null);
  const [visitId, setVisitId] = useState(0);
  useLayoutEffect(() => {
    if (!visitId) return;
    const strip = root.current?.querySelector<HTMLElement>('.tab-scroll');
    const current = strip?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (strip && current) {
      const delta = current.getBoundingClientRect().left - strip.getBoundingClientRect().left;
      if (delta < 0 || delta + current.offsetWidth > strip.clientWidth)
        strip.scrollLeft += delta + (current.offsetWidth - strip.clientWidth) / 2;
    }
    const node = root.current?.closest<HTMLElement>('.modal-body');
    if (node && pendingScroll.current !== null) node.scrollTop = pendingScroll.current;
    pendingScroll.current = null;
  }, [visitId]);
  function visit(next: Visit, direction: 'back' | 'forward' | 'new' = 'new') {
    const current = snapshot();
    setPast(direction === 'back' ? past.slice(0, -1) : [...past, current].slice(-20));
    setFuture(direction === 'back' ? [...future, current] : direction === 'forward' ? future.slice(0, -1) : []);
    setResults(next.result);
    setQuery(next.result?.query ?? '');
    setOnlyStars(!!next.stars);
    setError('');
    setStatus('');
    pendingScroll.current = next.scroll;
    setVisitId((i) => i + 1);
  }
  function changeTab(target: BrowserTab, action: 'switch' | 'new' | 'close') {
    if (locked) return;
    const current: BrowserTab = {
      id: tabId,
      view: snapshot(),
      past,
      future,
      query,
      include,
      exclude,
      compact,
      recommend,
    };
    const list = tabs.map((t) => (t.id === tabId ? current : t));
    setTabs(action === 'new' ? [...list, target] : action === 'close' ? list.filter((t) => t.id !== tabId) : list);
    setTabId(target.id);
    setResults(target.view.result);
    setOnlyStars(!!target.view.stars);
    setPast(target.past);
    setFuture(target.future);
    setQuery(target.query);
    setInclude(target.include);
    setExclude(target.exclude);
    setCompact(target.compact);
    setRecommend(target.recommend);
    setError('');
    setStatus('');
    pendingScroll.current = target.view.scroll;
    setVisitId((v) => v + 1);
  }
  function showChosen() {
    if (!chosen.current) return;
    chosen.current.open = true;
    const box = scroller();
    if (box)
      box.scrollTop +=
        chosen.current.getBoundingClientRect().top -
        box.getBoundingClientRect().top -
        (root.current?.querySelector('.page-translator')?.clientHeight ?? 0) -
        12;
    chosen.current.querySelector('summary')?.focus({ preventScroll: true });
  }
  const reader = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState<number | null>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const splitTags = (raw: string) =>
    raw
      .split(/[,，、]/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  const wanted = splitTags(include);
  const blocked = splitTags(exclude);
  const filtered =
    results?.hits.filter((h) => {
      if (onlyStars && !shelf.some((d) => d.url === pageCard(original(h))?.url)) return false;
      const tags = h.tags?.map((tag) => tag.toLowerCase()) ?? [];
      return (!wanted.length || wanted.some((t) => tags.includes(t))) && !blocked.some((t) => tags.includes(t));
    }) ?? [];
  const ranked = recommend && tab === 'characters' ? rankCharacters(filtered, shelf, session.library.cards) : null;
  const byId = new Map(filtered.map((h) => [h.id, h]));
  const shown = ranked ? ranked.flatMap((r) => byId.get(r.id) ?? []) : filtered;
  const order = readerOrder ?? shown;
  const active = index === null ? undefined : order[index];
  function inspect(i: number) {
    if (!order[i]) return;
    if (!readerOrder) setReaderOrder(shown);
    setIndex(i);
    setStatus('');
    setError('');
    if (!reader.current?.open) reader.current?.showModal();
    if (reader.current) reader.current.scrollTop = 0;
  }
  function bookmark(link: PageCard, hit: Hit) {
    try {
      store([{ ...link, ...(hit.adult ? { adult: true } : {}), tags: (hit.tags ?? []).slice(0, 50) }, ...shelf]);
      setError('');
      setStatus('已收藏网址。使用素材请加入清单后保存。');
    } catch {
      setError('设备空间不足，收藏失败。');
    }
  }
  const [local, setLocal] = useState<Picked[]>([]);
  const [items, setItems] = useState<Picked[]>([]);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const task = useRef<AbortController | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const saved = useRef(new Set<string>());
  const { setGuard } = useDialogActions();
  const locked = disabled || !!busy;
  useEffect(() => () => task.current?.abort(), []);
  useEffect(() => {
    setGuard(
      busy
        ? { kind: 'busy', message: '请等待本次操作完成。' }
        : items.length || draft
          ? { kind: 'dirty', message: '关闭会丢弃尚未收藏的网页和未保存的素材。' }
          : null,
    );
    return () => setGuard(null);
  }, [setGuard, busy, items.length, draft]);

  async function run(label: string, fn: (signal: AbortSignal) => Promise<void>) {
    if (task.current || disabled) return;
    const controller = new AbortController();
    task.current = controller;
    setBusy(label);
    setError('');
    setStatus('');
    const timer = window.setTimeout(() => controller.abort(), 16000);
    try {
      await fn(controller.signal);
    } catch (e) {
      setError(
        controller.signal.aborted
          ? '连接超时，请重试或从原站下载。'
          : e instanceof TypeError
            ? '无法连接 Chub，可能受网络或跨域限制。可从原站下载后添加文件。'
            : e instanceof Error
              ? e.message
              : String(e),
      );
    } finally {
      clearTimeout(timer);
      task.current = null;
      setBusy('');
    }
  }
  function search(
    page: number,
    kind: Catalog | 'tavern' = tab,
    term = query.trim(),
    nextBoard = kind === tab ? board : defaultBoard,
  ) {
    if (kind === 'tavern') return;

    void run('正在搜索…', async (signal) => {
      const result = await searchChub(kind, term, page, signal, nextBoard, allowAdult);
      if (!signal.aborted) {
        if (
          nextBoard.adultOnly !== board.adultOnly ||
          nextBoard.sort !== board.sort ||
          nextBoard.topic !== board.topic ||
          kind !== tab
        )
          setRecommend(false);
        visit({ result: { ...result, page, query: term, kind, board: nextBoard }, scroll: 0 });
      }
    });
  }
  function add(incoming: Picked[]) {
    const fresh = [...new Map(incoming.map((p) => [p.key, p])).values()].filter(
      (p) => !items.some((i) => i.key === p.key),
    );
    setItems([...items, ...fresh]);
    setStatus(fresh.length ? `已加入清单：${fresh.map((p) => p.item.name).join('、')}` : '已在清单中。');
  }
  function fetchPick(kind: Catalog, id: number) {
    void run('读取公开定义…', async (signal) => add(await downloadChub(kind, id, signal, allowAdult)));
  }
  function chooseFiles(files: File[]) {
    if (!files.length) return;
    void run('解析文件…', async () => {
      const batch: Picked[] = [],
        errors: string[] = [];
      for (const f of files) {
        try {
          batch.push(...(await fromFile(f)));
        } catch (e) {
          errors.push(`${f.name} · ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      if (batch.length) {
        setLocal([...new Map([...local, ...batch].map((p) => [p.key, p])).values()]);
        setStatus('文件已读取，请选择需要的素材。');
      }
      setError(errors.join('；'));
    });
  }
  function save(start: boolean) {
    void run('保存到素材库…', async (signal) => {
      const selection: Selection = { cardIds: [], bookIds: [] };
      for (const { item, key } of items) {
        if (account !== activeDbName() || signal.aborted) throw new Error('保存已中断，已保存的素材保留在原账户。');
        if ('entries' in item) selection.bookIds.push(item.id);
        else selection.cardIds.push(item.id);
        if (key.startsWith('library:') || saved.current.has(item.id)) continue;
        try {
          if ('entries' in item) await session.saveWorldBook(item);
          else await session.saveCard(item);
          saved.current.add(item.id);
        } catch {
          throw new Error(`保存「${item.name}」失败。已保存的素材仍在库中，可重试。`);
        }
      }
      if (signal.aborted || account !== activeDbName()) throw new Error('保存目标已变化，请检查素材库。');
      if (db && collectionName.trim()) {
        const all = (await db.repository.getMeta<Collection[]>(collectionKey)) ?? [];
        await db.repository.setMeta(collectionKey, [
          { ...selection, id: crypto.randomUUID(), name: collectionName.trim() },
          ...all,
        ]);
      }
      finish(start ? selection : null);
    });
  }
  const cards = items.filter((i) => !('entries' in i.item)).length;
  useEffect(() => {
    if (source !== 'Chub AI' || !opening) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 12000);
    let disposed = false;
    searchChub('characters', '', 1, controller.signal, defaultBoard, allowAdult)
      .then((page) => {
        if (!disposed) setResults({ ...page, kind: 'characters', query: '', board: defaultBoard, page: 1 });
      })
      .catch(() => {
        if (!disposed) setOpeningError(true);
      })
      .finally(() => {
        window.clearTimeout(timer);
        if (!disposed) setOpening(false);
      });
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [source, opening, allowAdult]);
  function switchSource(next: Site) {
    if (locked) return;
    if (source === next && (next !== 'Chub AI' || results || opening)) return;
    if (source !== next) positions.current[source] = scroller()?.scrollTop ?? 0;
    if (next === 'Character Tavern') setMountedFrame(true);
    setSource(next);
    try {
      localStorage.setItem(lastSiteKey, next);
    } catch {
      /* Session only. */
    }
    if (next === 'Chub AI' && !results && !opening) {
      setOpeningError(false);
      setOpening(true);
    }
    pendingScroll.current = positions.current[next] ?? 0;
    setVisitId((v) => v + 1);
  }
  function showArchive() {
    setArchiveSite(source);
    setSource('Chub AI');
    setOpening(false);
    setOpeningError(false);
    if (source !== 'Chub AI') positions.current[source] = scroller()?.scrollTop ?? 0;
    visit({ result: null, scroll: 0 });
  }
  return (
    <div className="discovery" ref={root}>
      <nav className="source-dock" aria-label="酒馆网站">
        {(Object.keys(sources) as Site[]).map((name) => (
          <button
            className="ghost"
            type="button"
            key={name}
            aria-pressed={source === name && (name !== 'Chub AI' || !!results || opening || openingError)}
            disabled={locked}
            onClick={() => switchSource(name)}
          >
            {name}
          </button>
        ))}
      </nav>
      {mountedFrame && (
        <div className="embedded-tavern" hidden={source !== 'Character Tavern'}>
          <div className="shelf-actions">
            <button type="button" className="ghost" onClick={() => setTrending((x) => !x)}>
              {trending ? '分类目录' : '原站热门榜'}
            </button>
            <button type="button" className="ghost" onClick={showArchive}>
              收藏与导入
            </button>
            <a
              href={trending ? 'https://character-tavern.com/' : sources['Character Tavern']}
              target="_blank"
              rel="noreferrer"
            >
              打开原站 ↗
            </a>
          </div>
          <details className="translate-guide">
            <summary>如何将整页译为中文？</summary>
            <p>
              梦演无法直接翻译这个跨站内嵌页。点「打开原站」，再从手机浏览器的页面菜单选择「翻译」，目标语言选中文。可用选项取决于浏览器。
            </p>
          </details>
          <iframe
            title="Character Tavern 原站"
            src={trending ? 'https://character-tavern.com/' : sources['Character Tavern']}
            referrerPolicy="no-referrer"
            sandbox="allow-forms allow-scripts allow-same-origin allow-downloads allow-popups"
          />
        </div>
      )}
      {source === 'TavernCard' && (
        <section>
          <h2>TavernCard</h2>
          <TranslatorPanel config={providers}>
            <div className="shelf-actions">
              <input
                type="search"
                aria-label="筛选 TavernCard"
                placeholder="按角色名筛选"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
              <button type="button" className="ghost" onClick={showArchive}>
                收藏与导入
              </button>
            </div>
            <p className="hint">探索页索引 · 2026-12-14 · 原站限制内嵌。可在此收藏，详情在新窗口打开。</p>
            <div className="tc-index">
              {tavernIndex
                .filter((x) => x.name.toLowerCase().includes(filter.trim().toLowerCase()))
                .map((x) => {
                  const card = pageCard(x.url, x.name);
                  if (!card) return null;
                  const included = shelf.some((d) => d.url === x.url);
                  return (
                    <article key={x.url}>
                      <strong>
                        <Translated text={x.name} />
                      </strong>
                      <a href={x.url} target="_blank" rel="noreferrer">
                        角色详情 ↗
                      </a>
                      <button
                        type="button"
                        className="ghost"
                        disabled={included}
                        onClick={() => {
                          try {
                            store([card, ...shelf]);
                          } catch {
                            setError('收藏失败，请检查存储空间。');
                          }
                        }}
                      >
                        {included ? '已收藏' : '收藏网址'}
                      </button>
                    </article>
                  );
                })}
            </div>
            {error && <p role="alert">{error}</p>}
          </TranslatorPanel>
        </section>
      )}
      {source === 'Chub AI' && (opening || openingError) && (
        <div className="shelf-actions">
          <span role="status">
            {opening ? '正在载入 Chub AI 角色目录…' : '暂时无法读取 Chub AI 目录。加载成功后可点「整页译为中文」。'}
          </span>
          {openingError && (
            <button type="button" onClick={() => switchSource('Chub AI')}>
              重试
            </button>
          )}
          <button type="button" className="ghost" onClick={showArchive}>
            收藏与导入
          </button>
        </div>
      )}
      <div
        hidden={source !== 'Chub AI' || opening || openingError}
        className={tools || !results ? 'browser-tools' : 'browser-simple'}
      >
        <button
          type="button"
          className="ghost"
          hidden={!results}
          aria-expanded={tools}
          onClick={() => setTools(!tools)}
        >
          {tools ? '收起工具' : '更多浏览工具'}
        </button>
        <TranslatorPanel
          config={providers}
          toolbar={
            <>
              <div className="tab-strip">
                <div className="tab-scroll">
                  {tabs.map((t) => (
                    <button
                      type="button"
                      className="ghost"
                      key={t.id}
                      aria-pressed={t.id === tabId}
                      disabled={locked}
                      onClick={() => {
                        if (t.id !== tabId) changeTab(t, 'switch');
                      }}
                    >
                      {t.id} ·{' '}
                      {(t.id === tabId ? results : t.view.result)
                        ? tabName(t.id === tabId ? results : t.view.result)
                        : '网页档案'}
                      {drafts[t.id] ? ' •' : ''}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="ghost"
                  aria-label="新建浏览标签页"
                  disabled={locked}
                  onClick={() => changeTab(emptyTab(nextId.current++), 'new')}
                >
                  ＋
                </button>
                {tabs.length > 1 && (
                  <button
                    type="button"
                    className="ghost"
                    aria-label="关闭当前标签页"
                    title={drafts[tabId] ? '请先收藏或清空待收藏网址' : '关闭当前标签页'}
                    disabled={locked || drafts[tabId]}
                    onClick={() => {
                      const i = tabs.findIndex((t) => t.id === tabId);
                      const target = tabs[i - 1] ?? tabs[i + 1];
                      if (target) changeTab(target, 'close');
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
              <nav className="web-nav" aria-label="网页浏览">
                <button
                  className="ghost"
                  type="button"
                  disabled={locked || !past.length}
                  aria-label="后退"
                  onClick={() => {
                    const v = past.at(-1);
                    if (v) visit(v, 'back');
                  }}
                >
                  ‹
                </button>
                <button
                  className="ghost"
                  type="button"
                  disabled={locked || !future.length}
                  aria-label="前进"
                  onClick={() => {
                    const v = future.at(-1);
                    if (v) visit(v, 'forward');
                  }}
                >
                  ›
                </button>
                <button
                  className="ghost"
                  type="button"
                  onClick={() => scroller()?.scrollTo({ top: 0 })}
                  title="回到顶部"
                >
                  {results ? `${results.kind === 'characters' ? '角色卡' : '世界书'} · ${results.page}` : '网页档案'} ↑
                </button>
                <button className="ghost" type="button" disabled={!items.length} onClick={showChosen}>
                  清单 {items.length}
                </button>
              </nav>
              {(busy || error || status) && (
                <div className="web-notice" role={error ? 'alert' : 'status'}>
                  {busy || error || status}
                  {!busy && (
                    <button
                      type="button"
                      className="ghost"
                      aria-label="关闭浏览提示"
                      onClick={() => {
                        setError('');
                        setStatus('');
                      }}
                    >
                      ×
                    </button>
                  )}
                </div>
              )}
            </>
          }
        >
          {collections.length > 0 && (
            <details>
              <summary>本机合集 · {collections.length}</summary>
              {collections.map((c) => {
                const available = [
                  ...session.library.cards.filter((x) => c.cardIds.includes(x.id)),
                  ...session.library.worldBooks.filter((x) => c.bookIds.includes(x.id)),
                ];
                return (
                  <div className="shelf-actions" key={c.id}>
                    <button
                      type="button"
                      disabled={locked || !available.length}
                      onClick={() => {
                        add(
                          available.map((item) => ({
                            item,
                            key: `library:${item.id}`,
                            source: c.name,
                            warnings: [],
                            related: [],
                          })),
                        );
                        requestAnimationFrame(showChosen);
                      }}
                    >
                      {c.name} · 加入清单 {available.length}/{c.cardIds.length + c.bookIds.length}
                    </button>
                    <button
                      type="button"
                      className="ghost"
                      disabled={locked}
                      onClick={() =>
                        void run('移除合集…', async () => {
                          if (!db) return;
                          const all = (await db.repository.getMeta<Collection[]>(collectionKey)) ?? [];
                          const next = all.filter((x) => x.id !== c.id);
                          await db.repository.setMeta(collectionKey, next);
                          setCollections(next);
                        })
                      }
                    >
                      移除合集，保留素材
                    </button>
                  </div>
                );
              })}
            </details>
          )}
          {tabs.map((t) => (
            <div key={t.id} hidden={tab !== 'tavern' || t.id !== tabId}>
              <PageShelf
                site={archiveSite}
                allowAdult={allowAdult}
                saved={shelf}
                store={store}
                unsaved={(value) => setDrafts((prev) => ({ ...prev, [t.id]: value }))}
                locked={locked}
                load={(d) =>
                  void run('读取公开定义…', async (signal) => add(await downloadPage(d, signal, allowAdult)))
                }
                browse={(kind, sort = 'default', adultOnly = false) =>
                  search(1, kind, '', { sort, topic: '', adultOnly })
                }
              />
            </div>
          ))}
          {tab !== 'tavern' ? (
            <>
              <div className="shelf-actions">
                <button
                  type="button"
                  className="ghost"
                  disabled={locked}
                  onClick={() => {
                    showArchive();
                  }}
                >
                  ‹ 网页档案
                </button>
                <strong>Chub AI · {tab === 'characters' ? '角色卡' : '世界书'}</strong>
                <button
                  className="ghost"
                  type="button"
                  disabled={locked}
                  onClick={() => {
                    search(1, tab === 'characters' ? 'lorebooks' : 'characters', '', board);
                  }}
                >
                  {tab === 'characters' ? '看世界书' : '看角色卡'}
                </button>
              </div>
              <form
                className="catalog-search"
                onSubmit={(e) => {
                  e.preventDefault();
                  search(1);
                }}
              >
                <input
                  type="search"
                  aria-label="搜索 Chub"
                  maxLength={100}
                  placeholder={tab === 'characters' ? '角色名、作者或关键词' : '世界书名称或关键词'}
                  value={query}
                  disabled={locked}
                  onChange={(e) => {
                    setQuery(e.target.value);
                  }}
                />
                <button disabled={locked} type="submit">
                  {query.trim() ? '搜索' : '浏览'}
                </button>
              </form>
              <p className="hint">
                搜索词会发送给 Chub AI，不传对话或 Key。{allowAdult ? '已允许成人内容 · 18+。' : '仅请求普通分级结果。'}{' '}
                <a
                  target="_blank"
                  rel="noreferrer"
                  href={tab === 'characters' ? 'https://chub.ai/characters' : 'https://chub.ai/lorebooks'}
                >
                  原站 ↗
                </a>
              </p>
            </>
          ) : null}
          <input
            hidden
            type="file"
            multiple
            accept=".png,.json"
            ref={file}
            onChange={(e) => {
              chooseFiles(Array.from(e.target.files ?? []));
              e.target.value = '';
            }}
          />
          <button type="button" className="ghost file-import" disabled={locked} onClick={() => file.current?.click()}>
            ＋ 添加下载的 PNG / JSON 文件
          </button>
          {local.length ? (
            <section>
              <div className="shelf-actions">
                <strong>本次文件 · {local.length}</strong>
                <button type="button" disabled={locked} onClick={() => add(local)}>
                  全选文件
                </button>
              </div>
              <div className="gallery">
                {local.map((p) => {
                  const checked = items.some((i) => i.key === p.key);
                  return (
                    <article className="web-card" key={p.key}>
                      <label>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={locked || saved.current.has(p.item.id)}
                          onChange={() => (checked ? setItems(items.filter((i) => i.key !== p.key)) : add([p]))}
                        />
                        <span className="hint">{'entries' in p.item ? '世界书' : '角色卡'}</span>
                        <strong>
                          <Translated text={p.item.name} />
                        </strong>
                        <small>{p.source}</small>
                      </label>
                      <details>
                        <summary>查看内容</summary>

                        <p>
                          {'entries' in p.item ? (
                            p.item.entries.map((e) => <Translated key={e.id} text={`${e.content}\n`} />)
                          ) : (
                            <Translated text={p.item.description} />
                          )}
                        </p>
                      </details>
                    </article>
                  );
                })}
              </div>
            </section>
          ) : null}
          {items.length ? (
            <details ref={chosen} className="chosen" open={!results}>
              <summary>已选清单 · {items.length}　查看与保存</summary>
              <h3>
                待导入 · {cards} 张角色卡 · {items.length - cards} 本世界书
              </h3>
              {items.map(({ key, item, related, warnings, source }) => (
                <div key={key} className="pick">
                  <details>
                    <summary>
                      {'entries' in item ? `世界书 · ${item.entries.length} 条` : '角色卡'}　
                      <Translated text={item.name} />
                    </summary>
                    <p className="hint">{source}</p>
                    {'entries' in item ? (
                      item.entries.map((e, i) => (
                        <details key={e.id}>
                          <summary>
                            {e.disabled ? '已停用 · ' : ''}
                            <Translated text={e.title || e.keys.join('、') || `条目 ${i + 1}`} />
                          </summary>

                          <p>
                            <Translated text={e.content} />
                          </p>
                        </details>
                      ))
                    ) : (
                      <>
                        <p>
                          <Translated text={item.description} />
                        </p>
                        <p>
                          <Translated text={item.personality} />
                        </p>
                      </>
                    )}
                    {warnings.length ? (
                      <details>
                        <summary>兼容提示 · {warnings.length}</summary>
                        {warnings.map((w, i) => (
                          <p key={String(i) + w} className="hint">
                            {w}
                          </p>
                        ))}
                      </details>
                    ) : null}
                  </details>
                  {!('entries' in item) && (
                    <Trial
                      db={db}
                      card={item}
                      config={providers}
                      locked={locked}
                      books={items.flatMap((p) => ('entries' in p.item ? [p.item] : []))}
                    />
                  )}
                  {related.map((id) => (
                    <button
                      key={id}
                      type="button"
                      className="ghost"
                      disabled={locked || items.some((p) => p.key === `lorebooks:${id}`)}
                      onClick={() => fetchPick('lorebooks', id)}
                    >
                      ＋ 关联世界书 #{id}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="ghost"
                    disabled={locked || saved.current.has(item.id)}
                    onClick={() => setItems(items.filter((i) => i.key !== key))}
                  >
                    {saved.current.has(item.id) ? '已保存' : '移除'}
                  </button>
                </div>
              ))}
              <label>
                同时创建本机合集（选填）
                <input
                  value={collectionName}
                  maxLength={48}
                  disabled={locked}
                  placeholder="例如：稍后试演"
                  onChange={(e) => setCollectionName(e.target.value)}
                />
              </label>
              <p className="hint">展开核对内容。保存后可在新世界确认角色和启用的世界书，不改变当前世界。</p>
              <div className="catalog-actions">
                <button type="button" className="ghost" disabled={locked} onClick={() => save(false)}>
                  仅存入素材库
                </button>
                <button type="button" disabled={locked} onClick={() => save(true)}>
                  保存并配置新世界
                </button>
              </div>
            </details>
          ) : null}
          {results ? (
            <section>
              {results.single ? (
                <h3>独立阅读 · {results.kind === 'characters' ? '角色卡' : '世界书'}</h3>
              ) : (
                <>
                  <div className="board-tools">
                    {allowAdult && (
                      <button
                        type="button"
                        className="ghost"
                        disabled={locked}
                        aria-pressed={!!board.adultOnly}
                        onClick={() =>
                          search(1, results.kind, results.query, { ...board, adultOnly: !board.adultOnly })
                        }
                      >
                        成人专区 · 18+
                      </button>
                    )}
                    <fieldset className="board-tabs" aria-label="Chub 原站排行">
                      {(Object.keys(chubOrders) as ChubBoard['sort'][]).map((sort) => (
                        <button
                          key={sort}
                          className="ghost"
                          type="button"
                          disabled={locked}
                          aria-pressed={board.sort === sort}
                          onClick={() => {
                            if (board.sort === sort) setRecommend(false);
                            else search(1, results.kind, results.query, { ...board, sort });
                          }}
                        >
                          {chubOrders[sort]}
                        </button>
                      ))}
                    </fieldset>
                    <select
                      aria-label="原站分类排行"
                      disabled={locked}
                      value={board.topic}
                      onChange={(e) => search(1, results.kind, results.query, { ...board, topic: e.target.value })}
                    >
                      <option value="">全部分类</option>
                      {Array.from(
                        new Set([...Object.keys(topics), board.topic, ...results.hits.flatMap((h) => h.tags ?? [])]),
                      )
                        .filter((t) => t && t.length <= 80 && !/[,，]/.test(t))
                        .map((t) => (
                          <option value={t} key={t}>
                            {Object.hasOwn(topics, t) ? topics[t] : t}
                          </option>
                        ))}
                    </select>
                  </div>
                  <h3>
                    {results.query || '全部公开素材'} · 第 {results.page} 页
                  </h3>
                  <small className="hint">
                    Chub AI 原站排序 · 分类在原站筛选，标签筛选只影响当前页。{ranked ? '当前按个人偏好重排。' : ''}
                  </small>
                  {tab === 'characters' && (
                    <div className="recommend-bar">
                      <button
                        type="button"
                        className="ghost"
                        aria-pressed={recommend}
                        onClick={() => setRecommend(!recommend)}
                      >
                        {recommend ? '恢复原站顺序' : '按我的偏好排序'}
                      </button>
                      {ranked && (
                        <small>
                          {ranked.some((r) => r.score)
                            ? '按收藏作者、收藏标签和角色库标签重排本页。'
                            : '暂无匹配，保留原顺序。收藏喜欢的角色后再试。'}
                        </small>
                      )}
                    </div>
                  )}
                  <details className="tag-filter">
                    <summary>
                      标签筛选
                      {wanted.length || blocked.length ? ` · 包含 ${wanted.length} / 排除 ${blocked.length}` : ''}
                    </summary>
                    <p className="hint">
                      按原始标签精确匹配，多个标签用逗号分隔。包含任一即可，排除优先。筛选在本次浏览中跨页保留。
                    </p>
                    <input
                      type="text"
                      aria-label="包含标签"
                      placeholder="包含任一标签"
                      value={include}
                      maxLength={500}
                      onChange={(e) => setInclude(e.target.value)}
                    />
                    <input
                      type="text"
                      aria-label="排除标签"
                      placeholder="排除这些标签"
                      value={exclude}
                      maxLength={500}
                      onChange={(e) => setExclude(e.target.value)}
                    />
                    {[...new Set(results.hits.flatMap((h) => h.tags ?? []))]
                      .filter((tag) => !/[,，、]/.test(tag))
                      .slice(0, 30)
                      .map((tag) => {
                        const key = tag.toLowerCase();
                        const state = blocked.includes(key) ? '排除' : wanted.includes(key) ? '包含' : '';
                        return (
                          <button
                            key={tag}
                            type="button"
                            className="ghost"
                            data-state={state}
                            onClick={() => {
                              const inc = wanted.filter((x) => x !== key),
                                exc = blocked.filter((x) => x !== key);
                              if (!state) inc.push(key);
                              if (state === '包含') exc.push(key);
                              setInclude(inc.join(', '));
                              setExclude(exc.join(', '));
                            }}
                          >
                            {state && `${state} · `}
                            <Translated text={tag} />
                          </button>
                        );
                      })}
                    <p className="hint">点按标签依次切换包含、排除、取消。</p>
                  </details>
                  {(wanted.length > 0 || blocked.length > 0 || onlyStars) && (
                    <button
                      className="ghost"
                      type="button"
                      onClick={() => {
                        setInclude('');
                        setExclude('');
                        setOnlyStars(false);
                      }}
                    >
                      清除筛选 · 显示 {shown.length} / {results.hits.length}
                    </button>
                  )}
                  {!results.hits.length ? <p>本页没有匹配的公开素材。</p> : null}
                  <div className="shelf-actions">
                    <button
                      type="button"
                      className="ghost"
                      aria-pressed={onlyStars}
                      onClick={() => setOnlyStars(!onlyStars)}
                    >
                      {onlyStars ? '显示本页全部' : '仅看本页收藏'} · {shown.length}
                    </button>
                    <button type="button" className="ghost" onClick={() => setCompact(!compact)}>
                      {compact ? '卡片视图' : '列表视图'}
                    </button>
                  </div>
                  {results.hits.length > 0 && !shown.length && (
                    <p className="hint">本页没有符合筛选的素材，可清除筛选或翻页。</p>
                  )}
                </>
              )}
              <div
                className={results.single ? 'gallery standalone-card' : compact ? 'gallery compact-gallery' : 'gallery'}
              >
                {shown.map((h, i) => {
                  const link = pageCard(original(h), h.name, h.cover);
                  const bookmarked = shelf.some((d) => d.url === link?.url);
                  const selected = items.some((i) => i.key === `${h.kind}:${h.id}`);
                  return (
                    <div className="catalog-result" key={h.kind + h.id}>
                      {h.adult && <small className="rank-mark">成人内容 · 18+</small>}
                      {!results.single && board.sort !== 'default' && !ranked && (
                        <small className="rank-mark">
                          #{h.position} · {chubOrders[board.sort]}
                        </small>
                      )}
                      <button type="button" className="hit-head" onClick={() => inspect(i)}>
                        {link?.cover ? (
                          <img
                            key={link.cover}
                            className="catalog-cover"
                            alt=""
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            src={link.cover}
                            onError={(e) => {
                              e.currentTarget.hidden = true;
                            }}
                          />
                        ) : null}
                        <strong>
                          <Translated text={h.name} />
                        </strong>
                      </button>
                      {(h.favorites !== undefined || h.messages !== undefined) && (
                        <small className="hint">
                          {[
                            h.favorites !== undefined ? `${h.favorites.toLocaleString('zh-CN')} 收藏` : '',
                            h.messages !== undefined ? `${h.messages.toLocaleString('zh-CN')} 条消息` : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </small>
                      )}
                      {ranked?.[i]?.reason && <small className="why-match">匹配 · {ranked[i]?.reason}</small>}
                      {h.tags?.length ? (
                        <small>
                          {h.tags.slice(0, 3).map((tag, i) => (
                            <span key={tag}>
                              {i > 0 ? ' · ' : ''}
                              <Translated text={tag} />
                            </span>
                          ))}
                        </small>
                      ) : null}
                      <button
                        className="ghost preview-hit"
                        type="button"
                        aria-label={`预览 ${h.name}`}
                        onClick={() => inspect(i)}
                      >
                        <Translated text={h.summary || '查看详情'} />
                      </button>
                      <div className="catalog-actions">
                        <a href={original(h)} target="_blank" rel="noreferrer">
                          {h.path.split('/').at(-2)} · 原站 ↗
                        </a>
                        {link ? (
                          <button
                            type="button"
                            className="ghost"
                            disabled={locked || bookmarked}
                            onClick={() => bookmark(link, h)}
                          >
                            {bookmarked ? '已收藏' : '收藏网页'}
                          </button>
                        ) : null}
                        <button type="button" disabled={locked || selected} onClick={() => fetchPick(h.kind, h.id)}>
                          {selected ? '已选择' : '加入清单'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="catalog-actions">
                <button
                  type="button"
                  className="ghost"
                  disabled={locked || results.page === 1}
                  hidden={results.single}
                  onClick={() => search(results.page - 1, results.kind, results.query)}
                >
                  上一页
                </button>
                <button
                  type="button"
                  className="ghost"
                  disabled={locked || !results.more}
                  hidden={results.single}
                  onClick={() => search(results.page + 1, results.kind, results.query)}
                >
                  下一页
                </button>
              </div>
            </section>
          ) : null}
          <dialog
            ref={reader}
            className="web-reader"
            aria-label="素材预览"
            onClose={() => {
              setIndex(null);
              setReaderOrder(null);
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (index === null) return;
              if (e.key === 'ArrowLeft') inspect(index - 1);
              if (e.key === 'ArrowRight') inspect(index + 1);
            }}
            onTouchStart={(e) => {
              const p = e.touches[0];
              touch.current = p && e.touches.length === 1 ? { x: p.clientX, y: p.clientY } : null;
            }}
            onTouchEnd={(e) => {
              const p = e.changedTouches[0],
                start = touch.current;
              touch.current = null;
              if (!p || !start || index === null) return;
              const dx = p.clientX - start.x;
              if (Math.abs(dx) > 55 && Math.abs(dx) > 2 * Math.abs(p.clientY - start.y))
                inspect(index + (dx < 0 ? 1 : -1));
            }}
          >
            {active &&
              index !== null &&
              (() => {
                const link = pageCard(original(active), active.name, active.cover);
                const bookmarked = shelf.some((d) => d.url === link?.url);
                const selected = items.some((x) => x.key === `${active.kind}:${active.id}`);
                return (
                  <>
                    <header>
                      <button className="ghost" type="button" onClick={() => reader.current?.close()}>
                        返回列表
                      </button>
                      <button
                        className="ghost"
                        type="button"
                        aria-label="上一个素材"
                        disabled={!index}
                        onClick={() => inspect(index - 1)}
                      >
                        ‹
                      </button>
                      <span aria-live="polite">
                        {index + 1} / {order.length}
                      </span>
                      <button
                        className="ghost"
                        type="button"
                        aria-label="下一个素材"
                        disabled={index === order.length - 1}
                        onClick={() => inspect(index + 1)}
                      >
                        ›
                      </button>
                    </header>
                    <article>
                      {link?.cover && (
                        <img
                          key={link.cover}
                          alt=""
                          src={link.cover}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            e.currentTarget.hidden = true;
                          }}
                        />
                      )}
                      <small>
                        {active.adult ? '18+ · ' : ''}
                        {active.kind === 'characters' ? '角色卡' : '世界书'} · {active.path.split('/').at(-2)}
                      </small>
                      <h2>
                        <Translated text={active.name} />
                      </h2>
                      <ReaderTranslation />
                      {active.tags?.map((tag) => (
                        <button
                          type="button"
                          key={tag}
                          disabled={locked}
                          className="ghost"
                          onClick={() => {
                            reader.current?.close();
                            search(1, active.kind, tag);
                          }}
                        >
                          <Translated text={tag} />
                        </button>
                      ))}
                      <p>
                        <Translated text={active.summary || '原站未提供简介'} />
                      </p>
                      {!results?.single && (
                        <button
                          type="button"
                          disabled={locked}
                          className="ghost"
                          onClick={() => {
                            reader.current?.close();
                            const next = emptyTab(nextId.current++);
                            next.view.result = {
                              single: true,
                              board,
                              kind: active.kind,
                              page: 1,
                              hits: [active],
                              more: false,
                              query: active.name,
                            };
                            changeTab(next, 'new');
                          }}
                        >
                          在新标签页阅读
                        </button>
                      )}
                      <a href={original(active)} target="_blank" rel="noreferrer">
                        原站详情 ↗
                      </a>
                    </article>
                    <footer>
                      {(busy || status || error) && <small role="status">{busy || error || status}</small>}
                      {link && (
                        <button
                          type="button"
                          className="ghost"
                          disabled={locked || bookmarked}
                          onClick={() => bookmark(link, active)}
                        >
                          {bookmarked ? '已收藏' : '收藏网页'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => {
                          if (selected) {
                            reader.current?.close();
                            requestAnimationFrame(showChosen);
                          } else fetchPick(active.kind, active.id);
                        }}
                      >
                        {selected ? '查看清单' : '加入清单'}
                      </button>
                    </footer>
                  </>
                );
              })()}
          </dialog>
        </TranslatorPanel>
      </div>
    </div>
  );
}
