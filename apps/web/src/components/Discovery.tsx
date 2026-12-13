import type { CardId, WorldBookId } from '@dramatis/core';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { DramatisDb } from '../lib/db';
import { activeDbName } from '../lib/db';
import {
  type Catalog,
  downloadChub,
  downloadPage,
  fromFile,
  type Hit,
  original,
  type Picked,
  searchChub,
} from '../lib/discovery';
import { type PageCard, pageCard, readShelf } from '../lib/page-archive';
import type { SessionApi } from '../lib/session';
import type { TranslatorConfig } from '../lib/translation';
import { useDialogActions } from './DialogShell';
import { PageShelf } from './PageShelf';
import { ReaderTranslation, Translated, TranslatorPanel } from './TranslatorPanel';
import { Trial } from './Trial';

type CatalogPage = { hits: Hit[]; page: number; more: boolean; query: string; kind: Catalog };
type Visit = { result: CatalogPage | null; scroll: number; stars?: boolean };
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

export default function Discovery({ db, session, account, disabled, finish, providers }: Props) {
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
  const [shelf, setShelf] = useState(() => readShelf(storageKey));
  const [draft, setDraft] = useState(false);
  const store = (cards: PageCard[]) => {
    localStorage.setItem(storageKey, JSON.stringify(cards));
    setShelf(cards);
  };
  const root = useRef<HTMLDivElement>(null);
  const chosen = useRef<HTMLDetailsElement>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CatalogPage | null>(null);
  const tab = results?.kind ?? 'tavern';
  const [past, setPast] = useState<Visit[]>([]);
  const [future, setFuture] = useState<Visit[]>([]);
  const [compact, setCompact] = useState(false);
  const [onlyStars, setOnlyStars] = useState(false);
  const scroller = () => root.current?.closest<HTMLElement>('.modal-body');
  const snapshot = (): Visit => ({ result: results, stars: onlyStars, scroll: scroller()?.scrollTop ?? 0 });
  const pendingScroll = useRef<number | null>(null);
  const [visitId, setVisitId] = useState(0);
  useLayoutEffect(() => {
    if (!visitId) return;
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
  const shown =
    results?.hits.filter((h) => !onlyStars || shelf.some((d) => d.url === pageCard(original(h))?.url)) ?? [];
  const active = index === null ? undefined : shown[index];
  function inspect(i: number) {
    if (!shown[i]) return;
    setIndex(i);
    setStatus('');
    setError('');
    if (!reader.current?.open) reader.current?.showModal();
    if (reader.current) reader.current.scrollTop = 0;
  }
  function bookmark(link: PageCard) {
    try {
      store([link, ...shelf]);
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
  function search(page: number, kind: Catalog | 'tavern' = tab, term = query.trim()) {
    if (kind === 'tavern') return;

    void run('正在搜索…', async (signal) => {
      const result = await searchChub(kind, term, page, signal);
      if (!signal.aborted) visit({ result: { ...result, page, query: term, kind }, scroll: 0 });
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
    void run('读取公开定义…', async (signal) => add(await downloadChub(kind, id, signal)));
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
  return (
    <div className="discovery" ref={root}>
      <TranslatorPanel
        config={providers}
        toolbar={
          <>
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
              <button className="ghost" type="button" onClick={() => scroller()?.scrollTo({ top: 0 })} title="回到顶部">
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
        <div hidden={tab !== 'tavern'}>
          <PageShelf
            saved={shelf}
            store={store}
            unsaved={setDraft}
            locked={locked}
            load={(d) => void run('读取公开定义…', async (signal) => add(await downloadPage(d, signal)))}
            browse={(kind) => search(1, kind, '')}
          />
        </div>
        {tab !== 'tavern' ? (
          <>
            <div className="shelf-actions">
              <button
                type="button"
                className="ghost"
                disabled={locked}
                onClick={() => {
                  visit({ result: null, scroll: 0 });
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
                  search(1, tab === 'characters' ? 'lorebooks' : 'characters', '');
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
              搜索词会发送给 Chub AI，不传对话或 Key。仅请求普通分级结果。{' '}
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
        <button type="button" className="ghost" disabled={locked} onClick={() => file.current?.click()}>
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
            <h3>
              {results.query || '全部公开素材'} · 第 {results.page} 页
            </h3>
            {!results.hits.length ? <p>本页没有匹配的公开素材。</p> : null}
            <div className="shelf-actions">
              <button type="button" className="ghost" aria-pressed={onlyStars} onClick={() => setOnlyStars(!onlyStars)}>
                {onlyStars ? '显示本页全部' : '仅看本页收藏'} · {shown.length}
              </button>
              <button type="button" className="ghost" onClick={() => setCompact(!compact)}>
                {compact ? '卡片视图' : '列表视图'}
              </button>
            </div>
            {onlyStars && !shown.length && <p className="hint">本页暂无收藏，切回全部可继续浏览。</p>}
            <div className={compact ? 'gallery compact-gallery' : 'gallery'}>
              {shown.map((h, i) => {
                const link = pageCard(original(h), h.name, h.cover);
                const bookmarked = shelf.some((d) => d.url === link?.url);
                const selected = items.some((i) => i.key === `${h.kind}:${h.id}`);
                return (
                  <div className="catalog-result" key={h.kind + h.id}>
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
                    {h.tags?.length ? (
                      <small>
                        {h.tags.map((tag, i) => (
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
                          onClick={() => bookmark(link)}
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
                onClick={() => search(results.page - 1, results.kind, results.query)}
              >
                上一页
              </button>
              <button
                type="button"
                className="ghost"
                disabled={locked || !results.more}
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
          onClose={() => setIndex(null)}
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
                      {index + 1} / {shown.length}
                    </span>
                    <button
                      className="ghost"
                      type="button"
                      aria-label="下一个素材"
                      disabled={index === shown.length - 1}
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
                        onClick={() => bookmark(link)}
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
  );
}
