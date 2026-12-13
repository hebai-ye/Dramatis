// Run in the active tab only after the reader's translate button is pressed.
globalThis.translateCurrentPage = function translateCurrentPage() {
  if (globalThis.mengyanRestore) {
    globalThis.mengyanRestore();
    return '已显示原文。';
  }
  if (!globalThis.Translator) return '此浏览器不支持本机翻译，请用浏览器的翻译网页功能。';
  const badge = document.createElement('div');
  badge.style.cssText = 'position:fixed;right:16px;bottom:18px;z-index:2147483647';
  const shadow = badge.attachShadow({ mode: 'closed' });
  const bar = document.createElement('button');
  bar.style.cssText =
    'background:#142238;color:#ffe2ad;font:14px system-ui;border:1px solid #ffffff44;border-radius:28px;cursor:pointer;padding:12px 18px;box-shadow:0 4px 24px #0003;max-width:80vw';
  bar.textContent = '梦演 · 正在准备中文翻译…';
  shadow.append(bar);
  document.body.append(badge);
  const engines = new Map(),
    originals = new Map(),
    pending = new Set(),
    cache = new Map();
  const abort = new AbortController();
  const signal = abort.signal;
  let running = false,
    matches = 0,
    failures = 0;
  const languages = new Set([
    'en',
    'de',
    'fr',
    'es',
    'it',
    'ru',
    'pt',
    'ja',
    'ko',
    'ar',
    'hi',
    'vi',
    'th',
    'tr',
    'nl',
    'pl',
    'id',
  ]);
  function language(text, el) {
    if (/[\u3040-\u30ff]/u.test(text)) return 'ja';
    if (/[\uac00-\ud7af]/u.test(text)) return 'ko';
    if (/[\u0400-\u04ff]/u.test(text)) return 'ru';
    if (/[\u0600-\u06ff]/u.test(text)) return 'ar';
    if (!/\p{L}/u.test(text.replace(/\p{Script=Han}|\{\{[^{}]*\}\}/gu, ''))) return null;
    const code = el.closest('[lang]')?.lang?.split('-')[0]?.toLowerCase();
    return languages.has(code) ? code : 'en';
  }
  function enqueue(node) {
    const el = node.parentElement;
    if (
      !el ||
      !node.isConnected ||
      el.isContentEditable ||
      el.closest(
        'script,style,textarea,input,noscript,pre,code,svg,math,[contenteditable],[translate=no],.notranslate,[hidden],[aria-hidden=true]',
      )
    )
      return;
    const value = node.data;
    if (originals.get(node)?.translated === value || !value.trim() || /^\s*https?:\/\//.test(value)) return;
    const lang = language(value, el);
    if (!lang) return;
    if (!engines.has(lang)) {
      const engine = globalThis.Translator.create({ sourceLanguage: lang, targetLanguage: 'zh', signal });
      engines.set(lang, engine);
      void engine.catch(() => {});
    }
    pending.add(node);
  }
  function scan(root) {
    if (root.nodeType === Node.TEXT_NODE) {
      enqueue(root);
      return;
    }
    if (root.nodeType !== Node.ELEMENT_NODE || root === badge) return;
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) enqueue(walk.currentNode);
  }
  async function translate(text, lang) {
    const key = `${lang} ${text}`;
    if (cache.has(key)) return cache.get(key);
    const engine = await engines.get(lang);
    const parts = text.split(/(\{\{[^{}]*\}\}|\n+)/g);
    for (const [index, part] of parts.entries()) {
      if (index % 2 || !part.trim()) continue;
      const chunks = part.match(/[\s\S]{1,1800}/gu) ?? [];
      let answer = '';
      for (const chunk of chunks) {
        signal.throwIfAborted();
        const result = await engine.translate(chunk.trim(), { signal });
        if (!result.trim()) throw Error('empty');
        answer += (chunk.match(/^\s*/)?.[0] ?? '') + result.trim() + (chunk.match(/\s*$/)?.[0] ?? '');
      }
      parts[index] = answer;
    }
    const translated = parts.join('');
    cache.set(key, translated);
    return translated;
  }
  async function pump() {
    if (running || signal.aborted) return;
    running = true;
    for (const node of pending) {
      pending.delete(node);
      if (signal.aborted) break;
      if (!node.isConnected || originals.get(node)?.translated === node.data) continue;
      const value = node.data;
      const lang = language(value, node.parentElement);
      if (!lang) continue;
      try {
        const translated = await translate(value, lang);
        if (!signal.aborted && node.isConnected && node.data === value) {
          originals.set(node, { value, translated });
          node.data = translated;
          matches++;
        }
      } catch {
        failures++;
      }
      if (matches % 10 === 0) bar.textContent = `梦演 · 已译 ${matches} 段 · 恢复原文`;
    }
    running = false;
    bar.textContent = failures ? `梦演 · ${failures} 段未翻译 · 恢复原文` : `梦演 · 已译 ${matches} 段 · 恢复原文`;
  }
  const observer = new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.type === 'characterData') enqueue(change.target);
      else for (const node of change.addedNodes) scan(node);
    }
    if (pending.size) void pump();
  });
  function restore() {
    observer.disconnect();
    abort.abort();
    for (const engine of engines.values()) void engine.then((t) => t.destroy()).catch(() => {});
    for (const [node, entry] of originals) if (node.data === entry.translated) node.data = entry.value;
    badge.remove();
    delete globalThis.mengyanRestore;
  }
  globalThis.mengyanRestore = restore;
  bar.onclick = restore;
  observer.observe(document.body, { subtree: true, childList: true, characterData: true });
  scan(document.body);
  void pump();
  return '已启动整页翻译，点击网页右下角可恢复原文。';
};
