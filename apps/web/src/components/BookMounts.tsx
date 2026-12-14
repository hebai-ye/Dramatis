import type { ConversationModes, WorldBookId } from '@dramatis/core';
import { useRef, useState } from 'react';
import { type ChatBooks, mountPatch, unlimitedId } from '../lib/chat-books';

export function BookMounts({
  books,
  disabled,
  save,
}: {
  books: ChatBooks;
  disabled: boolean;
  save: (patch: Partial<ConversationModes>) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<WorldBookId[]>([]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reset, setReset] = useState(false);
  const visible = books.choices.filter((book) => book.name.toLowerCase().includes(query.trim().toLowerCase()));
  async function apply() {
    if (busy || disabled) return;
    setBusy(true);
    try {
      await save(mountPatch(books, selected, reset));
      dialog.current?.close();
    } catch {
      setError('书单保存失败，请重试。');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className="composer-chip"
        aria-label="管理本对话世界书"
        disabled={disabled}
        onClick={() => {
          setQuery('');
          setReset(false);
          setError('');
          setSelected(books.active.map((book) => book.id));
          dialog.current?.showModal();
        }}
      >
        世界书
        <span className="mount-count">
          <span> · </span>
          {books.active.length}
        </span>
      </button>
      <dialog
        className="book-mounts"
        ref={dialog}
        aria-label="本对话的世界书"
        onKeyDown={(e) => e.stopPropagation()}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <h2>本对话的世界书</h2>
        <p className="hint">可多选，下一次生成生效。取消勾选只从本对话移除，原书和其他对话不变。</p>
        <input
          type="search"
          aria-label="查找世界书"
          placeholder="按书名查找"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="mount-list">
          {visible.map((book) => (
            <label key={book.id}>
              <input
                type="checkbox"
                disabled={busy}
                checked={selected.includes(book.id)}
                onChange={(e) =>
                  setSelected(e.target.checked ? [...selected, book.id] : selected.filter((id) => id !== book.id))
                }
              />
              <span>
                {book.name || '未命名世界书'}
                <small>
                  {book.id === unlimitedId
                    ? '内置 · 18+ · 常驻'
                    : (books.base.includes(book.id) ? '世界默认' : '素材库') +
                      ' · ' +
                      String(book.entries.length) +
                      ' 条'}
                </small>
              </span>
            </label>
          ))}
          {!visible.length && <p className="hint">{query ? '没有匹配的世界书。' : '可在素材库中新建或导入世界书。'}</p>}
        </div>
        {!books.choices.some((b) => b.id === unlimitedId) && (
          <p className="hint">
            {books.paused && !reset ? '「无限制」已暂停。' : ''}内置成人世界书需在设置中确认年龄并开启成人内容。
          </p>
        )}
        <div className="save-bar">
          <button
            type="button"
            className="ghost"
            disabled={busy}
            onClick={() => {
              setSelected(books.base);
              setReset(true);
              setQuery('');
            }}
          >
            恢复世界默认
          </button>
          <button type="button" className="ghost" disabled={busy} onClick={() => dialog.current?.close()}>
            取消
          </button>
          <button type="button" disabled={busy || disabled} onClick={() => void apply()}>
            应用 · {selected.length}
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
      </dialog>
    </>
  );
}
