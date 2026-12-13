import { buildWorldArchive, importWorldArchive, type Message, type RoomId, speakerLimitOf } from '@dramatis/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { DramatisDb } from '../lib/db';
import type { SessionApi } from '../lib/session';
import { LazyPanel } from './LazyPanel';

const loadLibrary = () => import('./StoryLibrary');

type Props = {
  insert: (text: string) => void;
  draft: string;
  jump: (id: Message['id']) => void;
  locate: (turn: string) => void;
  openWorld: (id: RoomId) => void;
  navigate: (action: () => Promise<void>) => Promise<boolean>;
  session: SessionApi;
  db: DramatisDb;
  disabled: boolean;
  manual: boolean;
  observe: (text: string) => Promise<{ status: string }>;
  stop: () => void;
};
export function StoryTools(props: Props) {
  const { session, db, disabled, manual } = props;
  const { world, scene, conversation, messages, instances, memories, chapters } = session;
  const dialog = useRef<HTMLDialogElement>(null);
  const [visited, setVisited] = useState(false);
  const [immersive, setImmersive] = useState(false);
  useEffect(() => {
    if (!immersive) return;
    const root = dialog.current?.closest('.chat-surface');
    root?.classList.add('story-immersive');
    const exit = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !dialog.current?.open) setImmersive(false);
    };
    document.addEventListener('keydown', exit);
    return () => {
      root?.classList.remove('story-immersive');
      document.removeEventListener('keydown', exit);
    };
  }, [immersive]);
  const [name, setName] = useState('');
  const [event, setEvent] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const running = useRef(false);
  const current = useRef(props);
  current.current = props;
  useEffect(() => {
    const cancel = () => {
      if (running.current) {
        running.current = false;
        current.current.stop();
      }
    };
    const interrupt = (e: Event) => {
      if (e.target instanceof HTMLTextAreaElement && e.target.closest('.chat-surface .composer')) cancel();
    };
    document.addEventListener('input', interrupt);
    return () => {
      document.removeEventListener('input', interrupt);
      cancel();
    };
  }, []);
  const favorites = useMemo(
    () => messages.flatMap((m) => (m.favoriteReplies ?? []).map((text) => ({ m, text }))),
    [messages],
  );
  const recent = useMemo(
    () =>
      memories
        .filter(
          (m) => m.conversationId === conversation?.id && m.observerId === null && !m.deletedAt && !m.supersededBy,
        )
        .slice(-3),
    [memories, conversation?.id],
  );
  const recap = useMemo(() => {
    const summary = chapters.at(-1)?.summary;
    if (summary) return summary;
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m?.role === 'character' || m?.role === 'narration') return m.content;
    }
    return undefined;
  }, [chapters, messages]);
  if (!world || !conversation || !scene) return null;
  const last = messages.at(-1);
  const related = session.worlds.filter((x) => x.id === world.branchParentId || x.branchParentId === world.id);

  async function star(m: Message, text: string) {
    setSaving(true);
    setError('');
    try {
      const list = m.favoriteReplies ?? [];
      if (
        !(await session.updateMessage(m.id, {
          favoriteReplies: list.includes(text) ? list.filter((x) => x !== text) : [...list, text],
        }))
      )
        throw Error();
    } catch {
      setError('未能保存收藏，请重试。');
    } finally {
      setSaving(false);
    }
  }
  async function fork() {
    if (!world || !conversation || saving || disabled) return;
    setSaving(true);
    setError('');
    try {
      await props.navigate(async () => {
        const snapshot = await db.repository.loadRoom(world.id);
        if (!snapshot || snapshot.room.activeConversationId !== conversation.id)
          throw Error('当前对话已变化，请重新打开。');
        const archive = buildWorldArchive({
          ...snapshot,
          room: { ...snapshot.room, branchParentId: world.id, title: name.trim() || `${world.title} · 分支` },
          persona: snapshot.personas.find((x) => x.id === snapshot.room.personaId) ?? null,
        });
        const result = await importWorldArchive(archive, db.repository);
        dialog.current?.close();
        await session.openWorld(result.roomId);
        await session.refreshAll();
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : '创建分支失败');
    } finally {
      setSaving(false);
    }
  }
  async function watch(count: number) {
    if (disabled || manual || running.current) return;
    dialog.current?.close();
    running.current = true;
    setRemaining(count);
    try {
      for (let i = 0; i < count && running.current; i++) {
        const p = current.current;
        if (p.disabled || p.manual) break;
        const result = await p.observe(i === 0 && event.trim() ? event.trim() : '在场角色继续互动，玩家暂时旁观。');
        if (result.status !== 'accepted' || !running.current) break;
        setEvent('');
        if (i + 1 < count) {
          await new Promise((resolve) => setTimeout(resolve, 750));
          if (
            !running.current ||
            current.current.session.messages.at(-1)?.role !== 'character' ||
            current.current.session.messages.at(-1)?.id === p.session.messages.at(-1)?.id
          )
            break;
          setRemaining(count - i - 1);
        }
      }
    } catch {
      setError('旁观已中止，请检查模型或存储。');
      dialog.current?.showModal();
    } finally {
      running.current = false;
      setRemaining(0);
    }
  }
  return (
    <>
      <button
        type="button"
        className="composer-chip"
        aria-label={remaining ? '停止旁观' : '故事工具'}
        disabled={!remaining && disabled}
        onClick={() => {
          if (remaining) {
            running.current = false;
            props.stop();
          } else if (immersive) {
            setImmersive(false);
          } else {
            setError('');
            setVisited(true);
            dialog.current?.showModal();
          }
        }}
      >
        {remaining ? `停 ${remaining}` : immersive ? '退出' : '故事'}
      </button>
      <dialog
        className="reply-sheet story-sheet"
        ref={dialog}
        aria-label="故事工具"
        onCancel={(e) => {
          if (saving) e.preventDefault();
        }}
      >
        <header>
          <strong>故事 · {scene.location || scene.title}</strong>
          <button type="button" disabled={saving} onClick={() => dialog.current?.close()}>
            完成
          </button>
        </header>
        {error && <p role="alert">{error}</p>}
        <button
          type="button"
          onClick={() => {
            dialog.current?.close();
            setImmersive(true);
          }}
        >
          沉浸阅读
        </button>
        {visited && (
          <LazyPanel
            load={loadLibrary}
            label="对话工具"
            panelProps={{
              session,
              db,
              draft: props.draft,
              insert: (text: string) => {
                dialog.current?.close();
                props.insert(text);
              },
              jump: (id: Message['id']) => {
                dialog.current?.close();
                props.jump(id);
              },
            }}
          />
        )}
        <details open>
          <summary>旁观与导演</summary>
          <input
            value={event}
            maxLength={300}
            onChange={(e) => setEvent(e.target.value)}
            placeholder="可选事件，例如门外传来敲门声"
            aria-label="剧情事件"
          />
          <p>
            {manual
              ? '需要可用的模型密钥和剩余预算。'
              : `每轮最多 ${speakerLimitOf(conversation.modes)} 位角色，另有导演和后台调用。事件仅在首轮写入旁白。`}
          </p>
          <div>
            {[1, 3, 5].map((n) => (
              <button key={n} type="button" disabled={disabled || saving || manual} onClick={() => void watch(n)}>
                旁观 {n} 轮
              </button>
            ))}
          </div>
        </details>
        <details>
          <summary>在场与回顾</summary>
          {instances
            .filter((x) => scene.cast.includes(x.id))
            .map((x) => (
              <div key={x.id}>
                <strong>{x.displayName}</strong>
              </div>
            ))}
          <h4>{chapters.length ? '最近章节' : '最近进展'}</h4>
          <p>{recap ?? '尚无剧情'}</p>
          {recent.map((m) => (
            <p key={m.id}>
              {m.summary}
              {m.sourceTurnIds[0] && (
                <button
                  type="button"
                  onClick={() => {
                    const turn = m.sourceTurnIds[0];
                    if (turn) {
                      dialog.current?.close();
                      props.locate(turn);
                    }
                  }}
                >
                  查看原句
                </button>
              )}
            </p>
          ))}
        </details>
        <details>
          <summary>收藏回复 · {favorites.length}</summary>
          {last?.role === 'character' && (
            <button type="button" disabled={saving} onClick={() => void star(last, last.content)}>
              {last.favoriteReplies?.includes(last.content) ? '取消收藏当前版' : '收藏当前版'}
            </button>
          )}
          {favorites.map(({ m, text }) => (
            <div key={m.id + text}>
              <strong>{m.speakerName}</strong>
              <p>{text}</p>
              <button
                type="button"
                onClick={() => {
                  dialog.current?.close();
                  props.jump(m.id);
                }}
              >
                {text === m.content ? '跳到原句' : '查看当前版本'}
              </button>
              <button type="button" disabled={saving} onClick={() => void star(m, text)}>
                移除
              </button>
            </div>
          ))}
        </details>
        <details>
          <summary>从当前进度分支</summary>
          {related.map((line) => (
            <button
              type="button"
              key={line.id}
              disabled={saving || disabled}
              onClick={() => {
                dialog.current?.close();
                props.openWorld(line.id);
              }}
            >
              {line.id === world.branchParentId ? '返回原线' : '进入分支'} · {line.title}
            </button>
          ))}
          <p>
            复制整个世界的已保存内容，包括其他对话、角色卡和世界书。未完成的后台任务和历史账单不复制。原线仍在世界列表中。
          </p>
          <input
            aria-label="分支名称"
            placeholder={`${world.title} · 分支`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
          />
          <button type="button" disabled={disabled || saving} onClick={() => void fork()}>
            {saving ? '正在保存…' : '创建并进入分支'}
          </button>
        </details>
      </dialog>
    </>
  );
}
