import type { Conversation, ConversationId, RoomId, RoomSummary } from '@dramatis/core';
import { memo, useEffect, useRef, useState } from 'react';
import { readBackground } from '../lib/appearance';
import { BACKGROUND_GROUPS, getBackgroundPreset } from '../lib/background-presets';
import { countRender } from '../lib/render-count';
import { IconPlus, IconSettings } from './Icons';

interface Props {
  backgrounds?: ReadonlyMap<ConversationId, string>;
  defaultBackground?: string;
  saveBackground?: (id: ConversationId, image: string) => Promise<void>;
  worlds: RoomSummary[];
  activeWorldId: RoomId | null;
  /** 当前世界的对话；已归档的不在这里，改从设置里打开。 */
  conversations: Conversation[];
  activeConversationId: ConversationId | null;
  disabled: boolean;
  onOpenWorld: (id: RoomId) => void;
  /** 在指定世界内续开一条对话。 */
  onNewConversation: (id: RoomId) => void;
  onOpenConversation: (id: ConversationId) => void;
  onArchiveConversation: (conversation: Conversation) => void;
  onRenameConversation: (conversation: Conversation, title: string) => void;
  onDeleteConversation: (conversation: Conversation) => void;
  onDeleteWorld: (id: RoomId) => void;
}

/**
 * 世界与对话列表（LAYOUT「左栏 · 中间」）。
 *
 * 层级是**世界 = 项目，一个世界下可以开多个对话**。角色、世界书、身份挂在
 * 世界上（跨对话共用），场景与消息挂在对话上。
 *
 * 归档的入口放在每条对话上：归档的含义是「这条时间线没有发生过」，
 * 所以它必须离那条对话足够近，用户才不会误以为是在删世界。
 */
function WorldTreeImpl({
  worlds,
  backgrounds,
  defaultBackground,
  saveBackground,
  activeWorldId,
  conversations,
  activeConversationId,
  disabled,
  onOpenWorld,
  onNewConversation,
  onOpenConversation,
  onArchiveConversation,
  onRenameConversation,
  onDeleteConversation,
  onDeleteWorld,
}: Props) {
  countRender('WorldTree');
  /** 正在改名的那条对话：一次只允许一条，避免一屏好几个输入框。 */
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [menu, setMenu] = useState<{ world: RoomSummary; conversation?: Conversation } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState(false);
  const [image, setImage] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  function open(world: RoomSummary, conversation?: Conversation) {
    setMenu({ world, conversation });
    setEditing(false);
    setError('');

    dialog.current?.showModal();
  }
  function close() {
    dialog.current?.close();
    setMenu(null);
  }
  async function run(task: () => Promise<void>) {
    setPending(true);
    setError('');
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : '背景更新失败，请重试。');
    } finally {
      setPending(false);
    }
  }
  const selected = menu?.conversation;
  const preview = image || defaultBackground;
  const [query, setQuery] = useState('');
  const renameRef = useRef<HTMLInputElement | null>(null);

  /*
   * 进入改名状态就把光标放进输入框。
   *
   * 不用 `autoFocus`：那是无障碍上的忌讳（焦点会被突然抢走），biome 也直接报错；
   * 但这里是「用户刚点了改名」——焦点本来就该落在这儿，所以手动聚焦。
   */
  useEffect(() => {
    if (renamingId === null) return;
    renameRef.current?.focus();
    renameRef.current?.select();
  }, [renamingId]);

  const commitRename = (conversation: Conversation): void => {
    const next = draft.trim();
    setRenamingId(null);
    if (next !== '' && next !== conversation.title) onRenameConversation(conversation, next);
  };
  const term = query.trim().toLocaleLowerCase();
  const matchingConversations = conversations.filter((conversation) =>
    conversation.title.toLocaleLowerCase().includes(term),
  );
  const visibleWorlds = worlds.filter(
    (world) =>
      term === '' ||
      world.title.toLocaleLowerCase().includes(term) ||
      (world.id === activeWorldId && matchingConversations.length > 0),
  );

  if (worlds.length === 0) {
    return (
      <div className="rail-empty">
        <p className="hint">还没有世界。</p>
        <p className="hint">点「新对话」创建世界，或点「导入素材」添加角色卡与世界书。</p>
      </div>
    );
  }

  return (
    <>
      <label className="world-search">
        搜索世界与当前世界的对话
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="输入名称" />
      </label>
      {term === '' ? null : <p className="hint">只按本机名称筛选；其他世界的对话需打开该世界后查看。</p>}
      {visibleWorlds.length === 0 ? (
        <p className="hint" role="status">
          没有匹配的名称。清空搜索，或导入素材后新建对话。
        </p>
      ) : null}
      <ul className="world-list" aria-label="世界与对话">
        {visibleWorlds.map((world) => {
          const isActive = world.id === activeWorldId;
          const mainCount = isActive
            ? conversations.filter((item) => item.kind === 'main').length
            : world.conversationCount;

          return (
            <li key={world.id} className={isActive ? 'world active' : 'world'}>
              <div className="world-row">
                <button
                  type="button"
                  className="world-open"
                  disabled={disabled}
                  title={`${world.title} · ${String(world.messageCount)} 条消息 · ${String(world.instanceCount)} 名角色`}
                  aria-current={isActive ? 'true' : undefined}
                  aria-label={`${world.title}，${String(mainCount)} 条对话，${String(world.instanceCount)} 名角色${isActive ? '，当前世界' : ''}`}
                  onClick={() => onOpenWorld(world.id)}
                >
                  <span className="world-title">{world.title}</span>
                  <span className="hint">
                    {String(mainCount)} 条对话 · {String(world.instanceCount)} 名角色
                  </span>
                </button>
                <button
                  type="button"
                  className="ghost tree-more"
                  aria-label={`世界操作「${world.title}」`}
                  disabled={disabled}
                  onClick={() => open(world)}
                >
                  •••
                </button>
              </div>

              {isActive && (
                <button
                  type="button"
                  className="ghost world-new-conversation"
                  disabled={disabled}
                  onClick={() => onNewConversation(world.id)}
                >
                  <IconPlus />
                  <span>在这个世界新开一轮对话</span>
                </button>
              )}

              {isActive ? (
                <ul className="conversation-list">
                  {conversations.length === 0 ? (
                    <li className="hint">这个世界还没有对话。点上方「在这个世界新开一轮对话」开始。</li>
                  ) : null}
                  {(term === '' || world.title.toLocaleLowerCase().includes(term)
                    ? conversations
                    : matchingConversations
                  ).map((conversation) => {
                    const cover = backgrounds?.get(conversation.id) || defaultBackground;
                    return (
                      <li key={conversation.id} className={conversation.id === activeConversationId ? 'active' : ''}>
                        {renamingId === conversation.id ? (
                          /* 改名就地做：输入框顶掉标题，Enter 保存、Esc 取消、失焦也算保存 */
                          <input
                            ref={renameRef}
                            className="conversation-rename"
                            value={draft}
                            aria-label="对话名"
                            onChange={(event) => setDraft(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') commitRename(conversation);
                              if (event.key === 'Escape') setRenamingId(null);
                            }}
                            onBlur={() => commitRename(conversation)}
                          />
                        ) : (
                          <button
                            type="button"
                            className="conversation-open"
                            disabled={disabled}
                            title={conversation.title}
                            aria-current={conversation.id === activeConversationId ? 'page' : undefined}
                            onClick={() => onOpenConversation(conversation.id)}
                          >
                            {cover ? (
                              <img
                                className="tree-cover"
                                alt=""
                                loading="lazy"
                                src={getBackgroundPreset(cover)?.thumbnail ?? cover}
                              />
                            ) : (
                              <span className="tree-cover">{conversation.title.slice(0, 1)}</span>
                            )}
                            <span className="conversation-title">
                              <span>{conversation.title}</span>
                              <small>
                                {conversation.kind === 'side' ? (
                                  <>
                                    <IconSettings /> 管理员
                                  </>
                                ) : (
                                  '剧情'
                                )}
                                {conversation.id === activeConversationId ? ' · 当前对话' : ''}
                              </small>
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="ghost tree-more"
                          disabled={disabled}
                          aria-label={`对话操作「${conversation.title}」`}
                          onClick={() => open(world, conversation)}
                        >
                          •••
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ul>
      <dialog
        className="tree-sheet"
        ref={dialog}
        aria-label={editing ? '对话背景' : selected ? '对话操作' : '世界操作'}
        onCancel={(e) => {
          if (pending) e.preventDefault();
          else setMenu(null);
        }}
      >
        {menu && (
          <>
            <header>
              <div>
                <small>{selected ? menu.world.title : '世界'}</small>
                <strong>{selected?.title ?? menu.world.title}</strong>
              </div>
              <button type="button" className="ghost" disabled={pending} onClick={close}>
                取消
              </button>
            </header>
            <fieldset disabled={pending || disabled}>
              {selected ? (
                editing ? (
                  <>
                    <div
                      className="tree-preview"
                      style={preview ? { backgroundImage: `url("${preview}")` } : undefined}
                    >
                      <span>{image ? '专属背景' : '跟随全局背景'}</span>
                    </div>
                    <p className="hint">仅用于本机当前账户的这条对话。背景强度跟随外观设置。</p>
                    <select
                      aria-label="内置对话背景"
                      value={image.startsWith('data:') ? 'custom' : image}
                      onChange={(e) => {
                        setImage(e.target.value);
                        setError('');
                      }}
                    >
                      <option value="">跟随全局背景</option>
                      {image.startsWith('data:') && <option value="custom">自选图片</option>}
                      {BACKGROUND_GROUPS.map((group) => (
                        <optgroup key={group.id} label={group.label}>
                          {group.presets.map((p) => (
                            <option key={p.id} value={p.image}>
                              {p.label}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                    <label>
                      上传图片（最大 2.5 MB）
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file)
                            void run(async () => {
                              const url = await readBackground(file);
                              const img = new Image();
                              img.src = url;
                              await img.decode();
                              setImage(url);
                            });
                        }}
                      />
                    </label>
                    {error && <p role="alert">{error}</p>}
                    <button
                      type="button"
                      disabled={!saveBackground}
                      onClick={() =>
                        void run(async () => {
                          await saveBackground?.(selected.id, image);
                          close();
                        })
                      }
                    >
                      {pending ? '处理中…' : '应用背景'}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="ghost"
                      title="改这条对话的名字"
                      onClick={() => {
                        close();
                        setDraft(selected.title);
                        setRenamingId(selected.id);
                      }}
                    >
                      改名
                    </button>
                    <button
                      type="button"
                      className="ghost"
                      disabled={!backgrounds?.has(selected.id)}
                      onClick={() => {
                        setImage(backgrounds?.get(selected.id) ?? '');
                        setEditing(true);
                      }}
                    >
                      对话背景
                    </button>
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => {
                        close();
                        onArchiveConversation(selected);
                      }}
                    >
                      归档对话
                    </button>
                    <button
                      type="button"
                      className="ghost danger"
                      onClick={() => {
                        if (window.confirm(`彻底删除「${selected.title}」？消息与记忆都会一起消失。`)) {
                          close();
                          onDeleteConversation(selected);
                        }
                      }}
                    >
                      删除对话
                    </button>
                  </>
                )
              ) : (
                <>
                  <button
                    type="button"
                    className="ghost"
                    onClick={() => {
                      close();
                      onNewConversation(menu.world.id);
                    }}
                  >
                    新建对话
                  </button>
                  <button
                    type="button"
                    className="ghost danger"
                    onClick={() => {
                      if (
                        window.confirm(
                          `确定删除世界「${menu.world.title}」？全部对话、角色状态与记忆都会被清空。素材库中的角色卡与世界书会保留。`,
                        )
                      ) {
                        close();
                        onDeleteWorld(menu.world.id);
                      }
                    }}
                  >
                    删除世界
                  </button>
                </>
              )}
            </fieldset>
          </>
        )}
      </dialog>
    </>
  );
}

/** memo（顺序 59）：App 传进来的回调都是稳定引用，世界与对话没变就整块跳过。 */
export const WorldTree = memo(WorldTreeImpl);
