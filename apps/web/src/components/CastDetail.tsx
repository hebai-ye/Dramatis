import type { Card, CharacterInstance, InstanceId, MemoryEvent, Presence } from '@dramatis/core';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PRESENCE_OPTIONS } from '../lib/labels';
import { avatarOf, portraitOf } from '../lib/portraits';
import { useDraftField } from '../lib/useDraftField';
import { Avatar } from './MessageBody';
import { Modal, useModalSaves } from './Modal';

interface Props {
  instance: CharacterInstance;
  card: Card | null;
  memories: MemoryEvent[];
  disabled: boolean;
  onClose: () => void;
  onRename: (id: InstanceId, name: string) => void | Promise<void>;
  onSetPresence: (id: InstanceId, presence: Presence) => void | Promise<void>;
  onRemove: (id: InstanceId) => void | Promise<void>;
}

/**
 * 角色详情（LAYOUT「在这里打开角色，显示角色详细信息」）。
 *
 * 显示的是这个角色**在这个世界里**的状态：角色卡是模板，实例才是他此刻
 * 的样子——记忆属于角色实例，换一张卡也不会把它们清掉。
 */
export function CastDetail({ instance, card, memories, disabled, onClose, onRename, onSetPresence, onRemove }: Props) {
  const scope = JSON.stringify([instance.roomId, instance.id]);
  const saves = useModalSaves(scope);
  const closingRef = useRef(false);
  const discardCloseRef = useRef(false);
  const [renderOwner, setRenderOwner] = useState(() => ({ scope }));
  let owner = renderOwner;
  if (owner.scope !== scope) {
    owner = { scope };
    setRenderOwner(owner);
  }
  const activeScope = useRef<typeof owner | null>(null);
  useLayoutEffect(() => {
    activeScope.current = owner;
    return () => {
      activeScope.current = null;
    };
  }, [owner]);
  const editingDisabled = disabled || saves.busy;
  const guard = useMemo(
    () =>
      saves.busy
        ? {
            kind: 'busy' as const,
            message: '正在保存角色更改，请等待完成。',
          }
        : saves.error !== null
          ? {
              kind: 'dirty' as const,
              message: '部分角色更改未保存。可以继续编辑并重试，或放弃这份未保存的草稿后关闭。',
              discard: () => {
                discardCloseRef.current = true;
              },
            }
          : null,
    [saves.busy, saves.error],
  );
  const own = memories.filter((memory) => memory.observerId === instance.id);
  /** 显示名用草稿 hook（顺序 63）：以前每敲一个字就把实例写回仓储。 */
  const nameField = useDraftField({
    value: instance.displayName,
    commit: (next) => {
      if (next.trim() === '') return;
      void saves.save('name', () => onRename(instance.id, next));
    },
  });

  const close = async (): Promise<void> => {
    if (closingRef.current) return;
    if (discardCloseRef.current) {
      onClose();
      return;
    }
    closingRef.current = true;
    try {
      if (!(await nameField.flush())) return;
      if ((await saves.flush()) && activeScope.current === owner) onClose();
    } finally {
      closingRef.current = false;
    }
  };

  return (
    <Modal
      label="角色详情"
      onClose={close}
      guard={guard}
      head={
        <>
          <Avatar name={instance.displayName} size={40} avatar={avatarOf(card)} />
          <input className="conversation-name" disabled={editingDisabled} aria-label="显示名" {...nameField.bind} />
        </>
      }
    >
      {saves.error === null ? null : (
        <p className="notice error" role="alert">
          角色更改保存未完成：{saves.error}。草稿已保留，关闭时会重试保存。
        </p>
      )}
      {portraitOf(card) ? (
        <img className="cast-portrait" src={portraitOf(card) ?? ''} alt={`${instance.displayName}的立绘`} />
      ) : null}
      <section className="panel">
        <h2>在场状态</h2>
        <select
          value={instance.presence}
          disabled={editingDisabled}
          onChange={(event) => {
            const presence = event.target.value as Presence;
            void saves.save('presence', () => onSetPresence(instance.id, presence));
          }}
        >
          {PRESENCE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <p className="hint">{PRESENCE_OPTIONS.find((option) => option.value === instance.presence)?.note ?? ''}</p>
      </section>

      <section className="panel">
        <h2>角色卡</h2>
        {card === null ? (
          <p className="hint">找不到对应的角色卡。</p>
        ) : (
          <>
            <p className="hint">模板：{card.name}</p>
            {card.description.trim() !== '' ? <p>{card.description}</p> : null}
            {card.personality.trim() !== '' ? <p className="hint">性格：{card.personality}</p> : null}
          </>
        )}
      </section>

      <section className="panel">
        <h2>他记得的事（{own.length} 条）</h2>
        {own.length === 0 ? (
          <p className="hint">还没有属于他的记忆条目。</p>
        ) : (
          <ul className="hint">
            {own.slice(0, 5).map((memory) => (
              <li key={memory.id}>
                {memory.summary}
                {memory.perception.trim() === '' ? '' : `（他的感受：${memory.perception}）`}
              </li>
            ))}
          </ul>
        )}
      </section>

      <button
        type="button"
        className="ghost danger"
        disabled={editingDisabled}
        title="把这个角色移出这个世界（角色卡会保留）"
        onClick={() => {
          if (window.confirm(`把「${instance.displayName}」移出这个世界？`)) {
            void saves.save('remove', () => onRemove(instance.id), false);
          }
        }}
      >
        移出这个世界
      </button>
    </Modal>
  );
}
