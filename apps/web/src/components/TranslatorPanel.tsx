import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  canTranslate,
  deviceTranslator,
  sourceLanguage,
  type TranslatorConfig,
  translatePageText,
} from '../lib/translation';

const TranslationAction = createContext<ReactNode>(null);
export function ReaderTranslation() {
  return useContext(TranslationAction);
}
const PageContext = createContext<ReadonlyMap<string, string>>(new Map());
export function Translated({ text }: { text: string }) {
  const map = useContext(PageContext);
  return <span data-page-text={text}>{map.get(text) ?? text}</span>;
}
export function TranslatorPanel({
  config,
  children,
  toolbar,
}: {
  toolbar?: ReactNode;
  config: TranslatorConfig;
  children: ReactNode;
}) {
  const local = !!deviceTranslator();
  const model = canTranslate(config);
  const [engine, setEngine] = useState<'local' | 'model'>(local ? 'local' : 'model');
  const [translations, setTranslations] = useState(new Map<string, string>());
  const [newText, setNewText] = useState(false);
  const [active, setActive] = useState(false);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const job = useRef<AbortController | null>(null);
  const cache = useRef(new Map<string, string>());
  const failed = useRef(new Set<string>());
  const follow = useRef(false);
  const runRef = useRef<() => void>(() => {});
  const collect = useCallback(
    () => [
      ...new Set(
        Array.from(root.current?.querySelectorAll<HTMLElement>('[data-page-text]') ?? [])
          .filter((node) => !node.closest('[hidden]'))
          .map((node) => node.dataset.pageText ?? '')
          .filter((text) => sourceLanguage(text)),
      ),
    ],
    [],
  );
  function stop() {
    follow.current = false;
    job.current?.abort();
    job.current = null;
    setBusy(false);
    setActive(false);
    setNotice('');
    setTranslations(new Map());
    failed.current.clear();
  }
  async function translate() {
    if (job.current) return;
    const values = collect();
    const pending = values.filter((v) => !cache.current.has(v) && !failed.current.has(v));
    setNewText(false);
    setActive(true);
    follow.current = engine === 'local';
    setTranslations(new Map(cache.current));
    if (!pending.length) {
      setNotice(values.length ? '已显示本页译文。' : '本页暂无需要翻译的素材。');
      return;
    }
    const request = new AbortController();
    job.current = request;
    setBusy(true);
    setNotice('正在翻译本页…');
    let done = 0;
    const timer = window.setTimeout(() => request.abort(), 240000);
    try {
      await translatePageText(pending, engine, config, request.signal, (source, answer) => {
        if (request !== job.current) return;
        if (answer) cache.current.set(source, answer);
        else failed.current.add(source);
        done++;
        setNotice(`翻译中 · ${done} / ${pending.length}`);
        setTranslations(new Map(cache.current));
      });
      if (request !== job.current) return;
      const misses = values.filter((v) => failed.current.has(v)).length;
      setNotice(
        misses
          ? `${misses} 段未能翻译，已保留原文。`
          : engine === 'local'
            ? '已译为中文，后续加载的素材将继续翻译。'
            : '已翻译当前页。新增内容需再次点击翻译。',
      );
    } catch {
      if (request === job.current) {
        follow.current = false;
        setNotice('翻译未完成。请检查语言包或模型连接，未完成的内容保留原文。');
      }
    } finally {
      clearTimeout(timer);
      if (job.current === request) {
        job.current = null;
        setBusy(false);
        if (follow.current && collect().some((v) => !cache.current.has(v) && !failed.current.has(v)))
          queueMicrotask(() => runRef.current());
      }
    }
  }
  useEffect(() => {
    runRef.current = () => {
      if (follow.current) void translate();
    };
  });
  useEffect(() => {
    const observer = new MutationObserver(() => {
      if (follow.current && !job.current && collect().some((v) => !cache.current.has(v) && !failed.current.has(v)))
        runRef.current();
    });
    if (root.current)
      observer.observe(root.current, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['data-page-text', 'hidden'],
      });
    return () => {
      follow.current = false;
      job.current?.abort();
      job.current = null;
      observer.disconnect();
    };
  }, [collect]);
  useEffect(() => {
    if (!active || busy || engine !== 'model' || !root.current) return;
    const update = () => setNewText(collect().some((v) => !cache.current.has(v) && !failed.current.has(v)));
    update();
    const observer = new MutationObserver(update);
    observer.observe(root.current, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['hidden', 'data-page-text'],
    });
    return () => observer.disconnect();
  }, [active, busy, engine, collect]);
  const available = engine === 'local' ? local : model;
  const more = engine === 'model' && active && !busy && newText && (
    <button className="ghost" type="button" disabled={!available} onClick={() => void translate()}>
      翻译新增内容
    </button>
  );
  return (
    <>
      <div className="page-translator">
        <div className="shelf-actions">
          <button type="button" disabled={!available && !active} onClick={() => (active ? stop() : void translate())}>
            {active ? (busy ? '停止并显示原文' : '显示原文') : '整页译为中文'}
          </button>
          {more}
          <select
            aria-label="翻译方式"
            disabled={busy}
            value={engine}
            onChange={(e) => {
              stop();
              cache.current.clear();
              setEngine(e.target.value === 'model' ? 'model' : 'local');
            }}
          >
            <option value="local" disabled={!local}>
              本机翻译
            </option>
            <option value="model">当前模型</option>
          </select>
        </div>
        <small role="status">
          {notice ||
            (!available
              ? '请配置并解锁模型 Key，或使用支持本机翻译的浏览器。'
              : engine === 'local'
                ? '本机翻译可能需要下载语言包。'
                : `整页翻译会将本页素材（含折叠正文）发给 ${config.active?.model}，按模型用量计费。`)}
        </small>
        {toolbar}
      </div>
      <TranslationAction.Provider
        value={
          <div className="reader-translation">
            {more}
            <button
              type="button"
              className="ghost"
              disabled={!available && !active}
              onClick={() => (active ? stop() : void translate())}
            >
              {active ? (busy ? '停止并显示原文' : '显示原文') : '整页译为中文'}
            </button>
            <small>
              {notice ||
                (!available
                  ? '请先配置翻译方式'
                  : engine === 'local'
                    ? '本机翻译'
                    : '整页素材发给当前模型，按用量计费')}
            </small>
          </div>
        }
      >
        <PageContext.Provider value={translations}>
          <div ref={root} className="discovery-browser">
            {children}
          </div>
        </PageContext.Provider>
      </TranslationAction.Provider>
    </>
  );
}
