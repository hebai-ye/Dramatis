import {
  type Card,
  collectCompletionWithTools,
  createOpenAICompatibleProvider,
  dialogueRhythm,
  expandCardNames,
  matchWorldBookEntries,
  performanceNotes,
  REPLY_LENGTH_RULES,
  type WorldBook,
} from '@dramatis/core';
import { useEffect, useRef, useState } from 'react';
import type { DramatisDb } from '../lib/db';
import { canTranslate, type TranslatorConfig } from '../lib/translation';
import { recordModelCall } from '../lib/turn-bookkeeping';
import { TRIAL } from '../prompt/helpers';
import { Translated } from './TranslatorPanel';

type Line = { role: 'user' | 'assistant'; content: string };
export function Trial({
  card,
  books,
  config,
  db,
  locked,
}: {
  card: Card;
  books: WorldBook[];
  config: TranslatorConfig;
  db: DramatisDb | null;
  locked: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [opening, setOpening] = useState('');
  const [draft, setDraft] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const task = useRef<AbortController | null>(null);
  useEffect(() => () => task.current?.abort(), []);
  const render = (text: string) => expandCardNames(text, card.name, '玩家');
  const greet = render(opening);
  async function send() {
    const profile = config.active;
    if (!draft.trim() || !db || !profile || !canTranslate(config) || locked || task.current) return;
    const controller = new AbortController();
    task.current = controller;
    setBusy(true);
    setError('');
    try {
      const next: Line[] = [...lines, { role: 'user', content: draft.trim() }];
      const history: Line[] = greet ? [{ role: 'assistant', content: greet }, ...next] : next;
      const scanLines = history.map((m) => m.content);
      const lore = books
        .flatMap((b) => matchWorldBookEntries(b, { scanLines }).map((x) => render(x.entry.content)))
        .join('\n');
      const result = await collectCompletionWithTools(
        createOpenAICompatibleProvider({
          baseUrl: profile.baseUrl,
          apiKey: config.apiKey,
          model: profile.model,
          includeUsage: true,
        }),
        [
          {
            role: 'system',
            content: [
              TRIAL,
              dialogueRhythm(
                draft,
                lines
                  .filter((m) => m.role === 'assistant')
                  .slice(-2)
                  .map((m) => m.content),
              ),
              REPLY_LENGTH_RULES.normal,
            ].join('\n'),
          },
          {
            role: 'user',
            content: JSON.stringify({
              角色: card.name,
              设定: render(card.description),
              性格: render(card.personality),
              演绎参考: performanceNotes(card, card.name, '玩家', false).map((note) => note.content),
              世界书: lore.slice(0, 6000),
            }),
          },
          ...history.slice(-15),
        ],
        { temperature: 0.8 },
        controller.signal,
      );
      await recordModelCall(db, {
        category: 'generation',
        model: profile.model,
        usage: result.usage ?? null,
        price: profile.price ?? null,
      });
      if (!result.text.trim()) throw Error();
      if (!controller.signal.aborted) {
        setLines([...next, { role: 'assistant', content: result.text.trim() }]);
        setDraft('');
      }
    } catch {
      if (!controller.signal.aborted) setError('试演未完成，请检查模型设置或缩短输入后重试。');
    } finally {
      if (task.current === controller) {
        task.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <div className="trial">
      <button
        type="button"
        className="ghost"
        disabled={locked && !open}
        onClick={() => {
          if (open) {
            task.current?.abort();
            task.current = null;
            setBusy(false);
            setLines([]);
            setOpening('');
            setDraft('');
            setError('');
          }
          setOpen(!open);
        }}
      >
        {open ? '退出并清空试演' : '临时试演'}
      </button>
      {open && (
        <>
          <p className="hint">按当前模型计费，仅发送角色设定、试演对话和已选世界书的命中内容。保存素材不含试演记录。</p>
          <p>世界书 · {books.map((x) => x.name).join('、') || '未选择'}</p>
          {!lines.length && (
            <fieldset disabled={busy}>
              <legend>选择开场</legend>
              {['', ...(card.previewGreetings ?? []).filter(Boolean)].map((text) => (
                <label key={text}>
                  <input type="radio" checked={text === opening} onChange={() => setOpening(text)} />
                  <Translated text={text || '自由开场'} />
                </label>
              ))}
            </fieldset>
          )}
          {greet && (
            <p>
              <b>{card.name}　</b>
              <Translated text={greet} />
            </p>
          )}
          {lines.map((line, i) => (
            <p key={String(i) + line.content}>
              <b>{line.role === 'user' ? '我' : card.name}　</b>
              {line.content}
            </p>
          ))}
          {error && <p role="alert">{error}</p>}
          <textarea
            disabled={busy}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            aria-label="试演输入"
            placeholder="说点什么…"
          />
          {busy ? (
            <button type="button" onClick={() => task.current?.abort()}>
              停止试演回复
            </button>
          ) : (
            <button
              type="button"
              disabled={locked || !draft.trim() || !canTranslate(config) || !db}
              onClick={() => void send()}
            >
              发送试演
            </button>
          )}
          {!canTranslate(config) && <p>请先在设置中配置模型和密钥。</p>}
        </>
      )}
    </div>
  );
}
