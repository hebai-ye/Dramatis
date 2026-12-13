import type { Message } from '@dramatis/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { DramatisDb } from '../lib/db';
import type { SessionApi } from '../lib/session';

const key = 'mengyan.phrases.v1';
const suggestions = ['# 陷入沉思，等对方继续说下去。', '「你刚才说的，是什么意思？」', '# 点了点头，环顾四周。'];
function actor(m: Message) {
  return m.role === 'character' ? (m.speakerInstanceId ?? m.speakerName) : m.role;
}
function label(m: Message) {
  return m.role === 'player' ? '我' : m.role === 'narration' ? '旁白' : m.speakerName;
}

type Props = {
  session: SessionApi;
  db: DramatisDb;
  insert: (text: string) => void;
  draft: string;
  jump: (id: Message['id']) => void;
};
export default function StoryLibrary({ session, db, insert, draft, jump }: Props) {
  const [writing, setWriting] = useState(false);
  const threads = useRef<HTMLDetailsElement>(null);
  const [source, setSource] = useState<Message['id'] | null>(null);
  const [title, setTitle] = useState('');
  const [plotError, setPlotError] = useState('');
  const [saving, setSaving] = useState(false);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [speaker, setSpeaker] = useState('');
  const [here, setHere] = useState(false);
  const [limit, setLimit] = useState(20);
  const [phrases, setPhrases] = useState<string[] | null>(null);
  const [note, setNote] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const { messages, scene } = session;
  const { names, hits } = useMemo(() => {
    const names = new Map<string, string>();
    const hits: { m: Message; start: number; length: number }[] = [];
    const term = query.trim();
    if (searching) {
      const regex = term ? new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu') : null;
      for (let i = messages.length - 1; i >= 0; i--) {
        const m = messages[i];
        if (!m || !['character', 'player', 'narration'].includes(m.role)) continue;
        const id = actor(m);
        if (!names.has(id)) names.set(id, label(m));
        if ((speaker && speaker !== id) || (here && m.sceneId !== scene?.id)) continue;
        const match = regex?.exec(m.content);
        if (!regex || match) hits.push({ m, start: match?.index ?? 0, length: match?.[0].length ?? 0 });
      }
    }
    return { names, hits };
  }, [searching, messages, query, speaker, here, scene?.id]);
  useEffect(() => {
    let live = true;
    void db.repository
      .getMeta<string[]>(key)
      .then((data) => {
        if (live) setPhrases(data ?? []);
      })
      .catch(() => {
        if (live) setError('无法读取常用短语');
      });
    return () => {
      live = false;
    };
  }, [db]);
  async function change(text: string, remove = false) {
    if (!text || pending || !phrases) return;
    setPending(true);
    setError('');
    try {
      const saved = (await db.repository.getMeta<string[]>(key)) ?? [];
      const next = saved.filter((x) => x !== text);
      if (!remove) next.unshift(text);
      await db.repository.setMeta(key, next);
      setPhrases(next);
      if (!remove) setNote('');
    } catch {
      setError('短语保存失败，请检查本机存储。');
    } finally {
      setPending(false);
    }
  }
  const { tracked, ideas } = useMemo(() => {
    const tracked: Message[] = [];
    const ideas: Message[] = [];
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (!m || !['player', 'character', 'narration'].includes(m.role)) continue;
      if (m.plotThread) tracked.push(m);
      else if (
        ideas.length < 5 &&
        /约定|答应|保证|承诺|秘密|线索|谜团|下次|明天|总有一天|promise|secret|tomorrow/iu.test(m.content)
      )
        ideas.push(m);
    }
    return { tracked, ideas };
  }, [messages]);
  const selected = source ? messages.find((m) => m.id === source) : undefined;
  function begin(m: Message) {
    setSource(m.id);
    setTitle(m.plotThread?.title ?? m.content.trim().slice(0, 80));
    setPlotError('');
    const panel = threads.current;
    if (panel) {
      panel.open = true;
      requestAnimationFrame(() => {
        panel.scrollIntoView({ block: 'start' });
        panel.querySelector('input')?.focus({ preventScroll: true });
      });
    }
  }
  async function write(m: Message, plotThread: Message['plotThread']) {
    if (saving) return;
    setSaving(true);
    setPlotError('');
    try {
      if (!(await session.updateMessage(m.id, { plotThread }))) throw Error();
      setSource(null);
      setTitle('');
    } catch {
      setPlotError('保存失败，请确认原消息仍在当前对话中。');
    } finally {
      setSaving(false);
    }
  }
  const unresolved = tracked.filter((m) => !m.plotThread?.resolved);
  function row(m: Message) {
    const item = m.plotThread;
    if (!item) return null;
    return (
      <section className="thread-item" key={m.id}>
        <strong>{item.title}</strong>
        <p>
          {label(m)} · {item.source}
          {!m.content.startsWith(item.source) && '（原句已变化）'}
        </p>
        <button type="button" onClick={() => jump(m.id)}>
          定位消息
        </button>
        <button type="button" disabled={saving} onClick={() => begin(m)}>
          编辑
        </button>
        <button type="button" disabled={saving} onClick={() => void write(m, { ...item, resolved: !item.resolved })}>
          {item.resolved ? '重新追踪' : '标记回收'}
        </button>
      </section>
    );
  }
  return (
    <>
      <details className="story-library" ref={threads}>
        <summary>剧情伏笔 · {unresolved.length} 待回收</summary>
        <p>从候选或「查找对话」选取原句。标注随消息存档，删除原消息也会删除标注。</p>
        {plotError && <p role="alert">{plotError}</p>}
        {selected && (
          <section className="thread-item">
            <p>
              {label(selected)} · {selected.content.slice(0, 120)}
            </p>
            <input
              aria-label="伏笔标题"
              value={title}
              maxLength={120}
              disabled={saving}
              onChange={(e) => setTitle(e.target.value)}
            />
            <button
              type="button"
              disabled={saving || !title.trim()}
              onClick={() =>
                void write(selected, {
                  title: title.trim(),
                  source: selected.plotThread?.source ?? selected.content.slice(0, 120),
                  resolved: selected.plotThread?.resolved ?? false,
                })
              }
            >
              保存伏笔
            </button>
            <button type="button" disabled={saving} onClick={() => setSource(null)}>
              取消
            </button>
            {selected.plotThread && (
              <button type="button" disabled={saving} onClick={() => void write(selected, undefined)}>
                移除标注
              </button>
            )}
          </section>
        )}
        {unresolved.map(row)}
        {tracked.length > unresolved.length && (
          <details>
            <summary>已回收 · {tracked.length - unresolved.length}</summary>
            {tracked.filter((m) => m.plotThread?.resolved).map(row)}
          </details>
        )}
        {!!ideas.length && (
          <>
            <p>可能的伏笔 · 根据近期消息关键词建议</p>
            {ideas.map((m) => (
              <button type="button" key={m.id} className="story-hit" disabled={saving} onClick={() => begin(m)}>
                {label(m)} · {m.content.slice(0, 80)}
              </button>
            ))}
          </>
        )}
      </details>

      <details className="story-library" onToggle={(e) => setSearching(e.currentTarget.open)}>
        <summary>查找对话</summary>
        <input
          aria-label="查找对话正文"
          type="search"
          placeholder="搜索台词、动作或旁白"
          maxLength={160}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(20);
          }}
        />
        <section className="story-filter">
          <select
            aria-label="筛选发言人"
            value={speaker}
            onChange={(e) => {
              setSpeaker(e.target.value);
              setLimit(20);
            }}
          >
            <option value="">所有发言人</option>
            {[...names].map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <label>
            <input
              type="checkbox"
              checked={here}
              onChange={(e) => {
                setHere(e.target.checked);
                setLimit(20);
              }}
            />
            仅当前场景
          </label>
        </section>
        <p role="status">{hits.length ? `${hits.length} 条 · 从新到旧，点按定位` : '没有找到匹配的消息'}</p>
        {hits.slice(0, limit).map(({ m, start, length }) => (
          <section key={m.id} className="hit-row">
            <button type="button" className="story-hit" onClick={() => jump(m.id)}>
              <small>
                {label(m)} · {new Date(m.createdAt).toLocaleString('zh-CN')}
              </small>
              {start > 28 ? '…' : ''}
              {m.content.slice(Math.max(0, start - 28), start)}
              {length > 0 && <mark>{m.content.slice(start, start + length)}</mark>}
              {m.content.slice(start + length, start + length + 60)}
              {start + length + 60 < m.content.length ? '…' : ''}
            </button>
            <button type="button" disabled={saving} onClick={() => begin(m)}>
              {m.plotThread ? '编辑伏笔' : '记伏笔'}
            </button>
          </section>
        ))}
        {hits.length > limit && (
          <button type="button" onClick={() => setLimit(limit + 20)}>
            更多结果
          </button>
        )}
      </details>
      <details className="story-library" onToggle={(e) => setWriting(e.currentTarget.open)}>
        <summary>常用短语</summary>
        <p>保存在本机当前账户。点按插入草稿，发送前可以修改。</p>
        {writing && (
          <textarea
            rows={2}
            maxLength={1500}
            aria-label="新短语"
            placeholder="写一句常用台词或动作"
            value={note}
            disabled={pending}
            onChange={(e) => setNote(e.target.value)}
          />
        )}
        <button type="button" disabled={!draft.trim() || pending || draft.length > 1500} onClick={() => setNote(draft)}>
          从草稿填入
        </button>
        <button type="button" disabled={pending || !phrases || !note.trim()} onClick={() => void change(note.trim())}>
          保存短语
        </button>
        {error && <p role="alert">{error}</p>}
        {phrases?.map((text) => (
          <section className="phrase-row" key={text}>
            <button type="button" onClick={() => insert(text)}>
              {text}
            </button>
            <button type="button" disabled={pending} onClick={() => void change(text, true)}>
              移除
            </button>
          </section>
        ))}
        <p>推荐用语</p>
        {suggestions.map((text) => (
          <button className="story-hit" type="button" key={text} onClick={() => insert(text)}>
            {text}
          </button>
        ))}
      </details>
    </>
  );
}
