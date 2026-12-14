import { ASIDE_REWRITE, type Message, PUBLIC_REWRITE } from '@dramatis/core';
import { useEffect, useRef, useState } from 'react';
import { useBusy } from '../lib/busy-context';

export function ReplyTools({
  message,
  apply,
  manual,
}: {
  message: Message;
  apply: (value: string | number) => void;
  manual: boolean;
}) {
  const busy = useBusy();
  const dialog = useRef<HTMLDialogElement>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const index = message.alternatives?.before.length ?? 0;
  const total = index + 1 + (message.alternatives?.after.length ?? 0);
  const [guide, setGuide] = useState('');
  const generate = (value: string) => {
    if (busy || !value.trim()) return;
    dialog.current?.close();
    setGuide('');
    apply(value);
  };
  return (
    <div className="reply-tools">
      {total > 1 && (
        <div
          className="reply-switch"
          onTouchStart={(event) => {
            event.stopPropagation();
            const t = event.touches[0];
            origin.current = t && event.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
          }}
          onTouchEnd={(event) => {
            const t = event.changedTouches[0];
            const start = origin.current;
            origin.current = null;
            if (!start || !t || busy) return;
            const dx = t.clientX - start.x;
            if (Math.abs(dx) < 35 || Math.abs(dx) < 2 * Math.abs(t.clientY - start.y)) return;
            const next = index + (dx < 0 ? 1 : -1);
            if (next >= 0 && next < total) apply(next);
          }}
        >
          <button type="button" aria-label="上一版回复" disabled={busy || !index} onClick={() => apply(index - 1)}>
            ‹
          </button>
          <span aria-live="polite">
            {index + 1} / {total}
          </span>
          <button
            type="button"
            aria-label="下一版回复"
            disabled={busy || index === total - 1}
            onClick={() => apply(index + 1)}
          >
            ›
          </button>
        </div>
      )}
      {!manual && (
        <button type="button" disabled={busy} onClick={() => dialog.current?.showModal()}>
          定向重抽
        </button>
      )}
      <dialog ref={dialog} className="reply-sheet" aria-label="定向重抽">
        <header>
          <strong>换一种回应</strong>
          <button type="button" onClick={() => dialog.current?.close()}>
            取消
          </button>
        </header>
        <p>只影响这次生成，原回复会保留。</p>
        {['更符合人设', '更主动一些', '更自然一些', '增加动作描写', '推进剧情', ASIDE_REWRITE, PUBLIC_REWRITE].map(
          (v) => (
            <button type="button" disabled={busy} key={v} onClick={() => generate(v)}>
              {v}
            </button>
          ),
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            generate(guide);
          }}
        >
          <input
            value={guide}
            onChange={(e) => setGuide(e.target.value)}
            placeholder="自定义写作要求"
            aria-label="自定义写作要求"
            maxLength={300}
          />
          <button type="submit" disabled={busy || !guide.trim()}>
            生成
          </button>
        </form>
      </dialog>
    </div>
  );
}

export function Inspiration({
  request,
  insert,
  disabled,
}: {
  request: (signal: AbortSignal) => Promise<string[]>;
  insert: (s: string) => void;
  disabled: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const current = useRef<AbortController | null>(null);
  const [ideas, setIdeas] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  useEffect(() => () => current.current?.abort(), []);
  const load = async () => {
    if (current.current || disabled) return;
    const controller = new AbortController();
    current.current = controller;
    setError('');
    setLoading(true);
    try {
      const result = await request(controller.signal);
      if (!controller.signal.aborted) setIdeas(result);
    } catch {
      if (!controller.signal.aborted) setError('没有生成可用的建议，请检查模型设置或重试。');
    } finally {
      if (current.current === controller) {
        current.current = null;
        setLoading(false);
      }
    }
  };
  return (
    <>
      <button
        className="composer-chip"
        type="button"
        disabled={disabled}
        title="AI 回复灵感 · 使用当前模型"
        aria-label="AI 回复灵感"
        onClick={() => {
          dialog.current?.showModal();
          void load();
        }}
      >
        ✧
      </button>
      <dialog
        ref={dialog}
        className="reply-sheet"
        aria-label="回复灵感"
        onClose={() => {
          current.current?.abort();
          current.current = null;
          setLoading(false);
          setIdeas([]);
          setError('');
        }}
      >
        <header>
          <strong>回复灵感</strong>
          <button type="button" onClick={() => dialog.current?.close()}>
            {loading ? '停止' : '关闭'}
          </button>
        </header>
        <p role="status">{loading ? '正在构思三种回应…' : error || '选一句插入草稿，编辑后再发送。'}</p>
        {ideas.map((idea, i) => (
          <button
            type="button"
            disabled={disabled || loading}
            key={['回应', '试探', '行动'][i]}
            onClick={() => {
              dialog.current?.close();
              insert(idea);
            }}
          >
            <small>{['回应', '试探', '行动'][i]}</small>
            {idea}
          </button>
        ))}
        {!loading && (
          <button type="button" disabled={disabled} onClick={() => void load()}>
            {error ? '重试' : '换一组'}
          </button>
        )}
      </dialog>
    </>
  );
}
