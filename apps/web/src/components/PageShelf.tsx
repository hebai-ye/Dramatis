import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { adultArchive } from '../lib/adult-content';
import type { ChubOrder } from '../lib/discovery';
import { type PageCard, readPage, type Site, sites } from '../lib/page-archive';
import { archiveBoard } from '../lib/recommend';
import { Translated } from './TranslatorPanel';

interface Props {
  allowAdult: boolean;
  onSite: (value: Site) => void;
  saved: PageCard[];
  store: (cards: PageCard[]) => void;
  unsaved: (present: boolean) => void;
  locked: boolean;
  load: (card: PageCard) => void;
  browse: (kind: PageCard['kind'], sort?: ChubOrder, adultOnly?: boolean) => void;
}
export function PageShelf({ allowAdult, onSite, saved, store, unsaved, locked, load, browse }: Props) {
  const [site, setSite] = useState<Site>('Chub AI');
  const [topic, setTopic] = useState('');
  const [rank, setRank] = useState(false);
  const [home, setHome] = useState(false);
  const frameUrl = home ? 'https://character-tavern.com/' : sites['Character Tavern'];
  const [wide, setWide] = useState(false);
  const [revision, setRevision] = useState(0);
  const [savedOnly, setSavedOnly] = useState(false);
  const [frame, setFrame] = useState(false);
  const siteView = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const view = siteView.current;
    if (!frame || !view) return;
    if (wide) view.showModal();
    else view.show();
    return () => view.close();
  }, [frame, wide]);
  const [draft, setDraft] = useState<PageCard[]>([]);
  const [marked, setMarked] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [input, setInput] = useState('');
  const [message, setMessage] = useState('');
  const [covers, setCovers] = useState(false);
  const html = useRef<HTMLInputElement>(null);
  const importPage = (markup: string, text: string) => {
    if (markup.length + text.length > 12 * 1024 * 1024) {
      setMessage('网页过大，请只复制需要的卡片。');
      return;
    }
    const incoming = readPage(markup, text, site);
    const cards = allowAdult ? incoming : incoming.filter((card) => !adultArchive(card));
    if (incoming.length && !cards.length) {
      setMessage('该网页含成人标记。请先在设置中确认年龄并开启成人内容。');
      return;
    }
    if (!cards.length) {
      setMessage('没有识别到公开角色或世界书链接。请复制详情页地址，或选择保存的 HTML。');
      return;
    }
    setMarked([]);
    const next = [...new Map([...draft, ...cards].map((c) => [c.url, c])).values()].filter(
      (c) => !saved.some((d) => d.url === c.url),
    );
    setDraft(next);
    setSavedOnly(false);
    unsaved(next.length > 0);
    setQuery('');
    setFilter('all');
    setInput('');
    setFrame(false);
    setWide(false);
    setMessage(next.length ? '勾选后存入网页档案。' : '这些链接已收藏。');
  };
  const toggle = (url: string) => setMarked(marked.includes(url) ? marked.filter((u) => u !== url) : [...marked, url]);
  const update = (next: PageCard[]) => {
    try {
      store([...new Map(next.map((d) => [d.url, d])).values()]);
      unsaved(draft.some((d) => !next.some((s) => s.url === d.url)));
      setMarked(marked.filter((url) => draft.some((d) => d.url === url) && !next.some((s) => s.url === url)));
      setDraft(draft.filter((d) => !next.some((s) => s.url === d.url)));
      setMessage('');
    } catch {
      setMessage('设备空间不足，未保存，请移除一些收藏后重试。');
    }
  };
  useEffect(() => {
    if (!draft.length) return;
    const known = new Set(saved.map((d) => d.url));
    const left = draft.filter((d) => !known.has(d.url));
    if (left.length < draft.length) {
      setDraft(left);
      setMarked(marked.filter((url) => !known.has(url)));
      unsaved(left.length > 0);
    }
  }, [draft, saved, marked, unsaved]);
  const selected = draft.filter((d) => marked.includes(d.url));
  const { rows, counts } = useMemo(() => {
    const matches = [...(savedOnly ? [] : draft), ...saved].filter(
      (d) =>
        (filter === 'all' || filter === d.kind || (filter === 'adult' && adultArchive(d))) &&
        [d.name, d.author, d.site].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
    );
    return archiveBoard(matches, saved, topic, rank);
  }, [draft, saved, savedOnly, filter, query, topic, rank]);
  const visible = rows.map((r) => r.card);
  const hasScores = rows.some((r) => r.score > 0);
  return (
    <div className="web-shelf">
      <fieldset className="sources" aria-label="酒馆网站" disabled={locked}>
        {Object.keys(sites).map((s) => (
          <button
            key={s}
            className="ghost"
            type="button"
            aria-pressed={s === site}
            onClick={() => {
              onSite(s as Site);
              setSite(s as Site);
              setFrame(false);
              setWide(false);
              setMessage('');
            }}
          >
            {s}
          </button>
        ))}
      </fieldset>
      <div className="shelf-actions">
        {site === 'Chub AI' ? (
          <>
            <button type="button" disabled={locked} onClick={() => browse('characters')}>
              浏览角色卡
            </button>
            <button type="button" disabled={locked} className="ghost" onClick={() => browse('lorebooks')}>
              浏览世界书
            </button>
            <button type="button" className="ghost" disabled={locked} onClick={() => browse('characters', 'trending')}>
              角色热门榜
            </button>
            <button type="button" className="ghost" disabled={locked} onClick={() => browse('lorebooks', 'trending')}>
              世界书热门榜
            </button>
            {allowAdult ? (
              <>
                <button
                  className="ghost"
                  type="button"
                  disabled={locked}
                  onClick={() => browse('characters', 'trending', true)}
                >
                  成人角色卡 · 18+
                </button>
                <button
                  className="ghost"
                  type="button"
                  disabled={locked}
                  onClick={() => browse('lorebooks', 'trending', true)}
                >
                  成人世界书 · 18+
                </button>
              </>
            ) : (
              <small className="hint">成人内容已关闭，可在设置中确认年龄后开启。</small>
            )}
          </>
        ) : null}
        {site === 'Character Tavern' ? (
          <button
            type="button"
            onClick={() => {
              setHome(false);
              setFrame(!frame);
              setWide(!frame);
            }}
          >
            {frame ? '收起原站' : '内嵌浏览'}
          </button>
        ) : null}
        {site === 'Character Tavern' && (
          <button
            type="button"
            className="ghost"
            onClick={() => {
              setHome(true);
              setFrame(true);
              setWide(true);
            }}
          >
            原站热门榜
          </button>
        )}
        <a href={sites[site]} target="_blank" rel="noreferrer">
          原站新窗口 ↗
        </a>
        {site === 'Chub AI' ? (
          <a href="https://chub.ai/lorebooks" target="_blank" rel="noreferrer">
            世界书原站 ↗
          </a>
        ) : null}
      </div>
      {frame ? (
        <dialog
          ref={siteView}
          aria-label="Character Tavern 浏览器"
          className={wide ? 'site-view expanded' : 'site-view'}
          onKeyDown={(event) => {
            if (wide) event.stopPropagation();
          }}
          onCancel={(event) => {
            event.preventDefault();
            setWide(false);
          }}
        >
          <div className="shelf-actions">
            <button className="ghost" type="button" onClick={() => setWide(!wide)}>
              {wide ? '退出大屏' : '大屏浏览'}
            </button>
            <button className="ghost" type="button" onClick={() => setRevision((v) => v + 1)}>
              重新加载
            </button>
            <button type="button" className="ghost" onClick={() => setHome(!home)}>
              {home ? '分类目录' : '原站热门榜'}
            </button>
            <a href={frameUrl} target="_blank" rel="noreferrer">
              无法显示？打开原站 ↗
            </a>
          </div>
          <iframe
            key={revision}
            title="Character Tavern 原站"
            src={frameUrl}
            referrerPolicy="no-referrer"
            sandbox="allow-forms allow-scripts allow-same-origin allow-downloads allow-popups"
          />
          <p className="hint">
            {home ? '原站可切换 Trending（趋势）、Newest（最新）和 All-Time Top（历史热门）。' : '内嵌网页由原站控制。'}
            要整页翻译，请在新窗口打开，并点击梦演阅读扩展的「整页译为中文」。
          </p>
        </dialog>
      ) : null}
      <div className="archive-input">
        <input
          type="text"
          placeholder="粘贴卡片链接或复制的网页选区"
          aria-label="粘贴网页"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onPaste={(e) => {
            const markup = e.clipboardData.getData('text/html');
            const text = e.clipboardData.getData('text/plain');
            if (markup || text.includes('https://')) {
              e.preventDefault();
              importPage(markup, text);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            importPage(
              e.dataTransfer.getData('text/html'),
              e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain'),
            );
          }}
        />
        {input ? (
          <button type="button" onClick={() => importPage('', input)}>
            读取
          </button>
        ) : null}
        <input
          ref={html}
          type="file"
          hidden
          accept=".html,.htm,text/html"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            if (f.size > 12 * 1024 * 1024) {
              setMessage('请选择小于 12 MB 的网页。');
              return;
            }
            try {
              importPage(await f.text(), '');
            } catch {
              setMessage('网页读取失败。');
            }
          }}
        />
        <button type="button" className="ghost" onClick={() => html.current?.click()}>
          打开 HTML
        </button>
      </div>
      <div className="shelf-actions">
        <h3>网页档案 · {saved.length}</h3>
        {draft.length > 0 && (
          <button
            className="ghost"
            type="button"
            onClick={() => {
              setDraft([]);
              setMarked([]);
              unsaved(false);
              setMessage('已清空待收藏网址。');
            }}
          >
            清空待收藏
          </button>
        )}
        {draft.length ? (
          <button type="button" disabled={!selected.length} onClick={() => update([...selected, ...saved])}>
            收藏所选 · {selected.length}
          </button>
        ) : null}
        {marked.length > selected.length ? (
          <button type="button" className="ghost" onClick={() => update(saved.filter((d) => !marked.includes(d.url)))}>
            取消所选收藏
          </button>
        ) : null}
      </div>
      {message ? <p role="status">{message}</p> : null}
      {saved.length + draft.length ? (
        <>
          <div className="archive-input">
            <input
              type="search"
              placeholder="筛选名称、作者或站点"
              aria-label="筛选档案"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select aria-label="素材类别" value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="all">全部</option>
              {allowAdult && <option value="adult">成人内容 · 18+</option>}
              <option value="characters">角色卡</option>
              <option value="lorebooks">世界书</option>
            </select>
          </div>
          <div className="shelf-actions">
            <button type="button" className="ghost" aria-pressed={savedOnly} onClick={() => setSavedOnly(!savedOnly)}>
              {savedOnly ? '显示全部' : '仅看已收藏'} · {visible.length}
            </button>
            {draft.length && !savedOnly ? (
              <button
                className="ghost"
                type="button"
                onClick={() =>
                  setMarked([...new Set([...marked, ...visible.filter((d) => draft.includes(d)).map((d) => d.url)])])
                }
              >
                全选可见的新卡
              </button>
            ) : null}
            {marked.length ? (
              <button className="ghost" type="button" onClick={() => setMarked([])}>
                清空选择
              </button>
            ) : null}
            {visible.some((d) => d.cover) ? (
              <button className="ghost" type="button" onClick={() => setCovers(!covers)}>
                {covers ? '隐藏封面' : '从原站加载封面'}
              </button>
            ) : null}
          </div>
          <div className="board-tools">
            <select aria-label="档案分类排行" value={topic} onChange={(e) => setTopic(e.target.value)}>
              <option value="">全部题材 · 按数量排列</option>
              {topic && !counts.some(([t]) => t === topic) && <option value={topic}>{topic} · 0</option>}
              {counts.map(([t, n]) => (
                <option key={t} value={t}>
                  {t} · {n}
                </option>
              ))}
            </select>
            <button className="ghost" type="button" aria-pressed={rank} onClick={() => setRank(!rank)}>
              梦演偏好榜
            </button>
          </div>
          <small className="hint">
            根据标题和标签推测题材，可同时属于多个分类。
            {rank && !hasScores
              ? '暂无偏好匹配，保留原顺序。'
              : rank
                ? '仅统计本机其他收藏，同站同作者每份计 2 分，最匹配的题材每份计 1 分。同分保留原顺序。'
                : ''}
          </small>
          {!visible.length && (
            <button
              className="ghost"
              type="button"
              onClick={() => {
                setQuery('');
                setTopic('');
                setFilter('all');
                setSavedOnly(false);
              }}
            >
              没有匹配项，清除筛选
            </button>
          )}
          <div className="gallery">
            {rows.map(({ card: d, labels, score }, index) => (
              <article key={d.url} className="web-card" data-kind={d.kind}>
                <small className="rank-mark">
                  {rank && hasScores ? `#${index + 1} · ${score} 分 · ` : ''}
                  {labels.join(' · ')}
                </small>
                <label>
                  <input type="checkbox" checked={marked.includes(d.url)} onChange={() => toggle(d.url)} />
                  {covers && d.cover ? <img alt="" loading="lazy" referrerPolicy="no-referrer" src={d.cover} /> : null}
                  <span className="hint">
                    {adultArchive(d) ? '18+ · ' : ''}
                    {d.kind === 'characters' ? '角色卡' : '世界书'} · {draft.includes(d) ? '待收藏' : '已收藏'}
                  </span>
                  <strong>
                    <Translated text={d.name} />
                  </strong>
                  <small>
                    {d.site} {d.author}
                  </small>
                </label>
                <div className="shelf-actions">
                  <a href={d.url} target="_blank" rel="noreferrer">
                    原页 ↗
                  </a>

                  {draft.includes(d) && (
                    <button type="button" className="ghost" onClick={() => update([d, ...saved])}>
                      收藏网址
                    </button>
                  )}
                  {d.site === 'Chub AI' ? (
                    <button type="button" className="ghost" disabled={locked} onClick={() => load(d)}>
                      读取定义
                    </button>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        </>
      ) : null}
      <p className="hint">收藏只保存网址与标题。要使用角色或世界书，请读取公开定义，或添加原站下载的文件。</p>
    </div>
  );
}
