// This function runs only on the active page after a toolbar click. No site requests.
function collectVisible() {
  const cards = new Map();
  function read(href, title, cover) {
    try {
      const u = new URL(href);
      if (u.protocol !== 'https:' || u.host !== location.host || u.username || u.password) return;
      const path = u.pathname.split('/').filter(Boolean);
      const host = u.hostname.replace(/^www\./, '');
      if (
        host === 'character-tavern.com'
          ? path[0] !== 'character' || path.length !== 3
          : host === 'taverncard.com'
            ? !['card', 'cards', 'character', 'characters'].includes(path.at(-2)) || path.length > 3
            : !['characters', 'lorebooks'].includes(path[0]) || path.length !== 3
      )
        return;
      const url = u.origin + u.pathname;
      if (cards.has(url) || cards.size >= 300) return;
      const name = (title.trim() || decodeURIComponent(path.at(-1))).replace(/\s+/g, ' ').slice(0, 100);
      cards.set(url, {
        url,
        name,
        kind: path[0] === 'lorebooks' ? '世界书' : '角色卡',
        author: host === 'taverncard.com' ? '' : decodeURIComponent(path[1]),
        cover,
      });
    } catch {
      /* ignore unsupported links */
    }
  }
  read(location.href, document.querySelector('h1')?.innerText || document.title, '');
  for (const a of document.querySelectorAll('a[href]')) {
    if (!a.getClientRects().length || getComputedStyle(a).visibility === 'hidden') continue;
    const img = a.querySelector('img');
    read(
      a.href,
      a.querySelector('h2,h3')?.innerText || img?.alt || a.title || a.innerText || '',
      img?.currentSrc || '',
    );
  }
  return Array.from(cards.values());
}
const $ = (selector) => document.querySelector(selector);
const notice = $('span');
const selected = new Map();
const update = () => {
  const n = selected.size;
  $('#save').disabled = $('#copy').disabled = !n;
  notice.textContent = `已选 ${n} 项 · 仅保存公开链接`;
};
function render(rows) {
  if (!rows.length) {
    notice.textContent = '未找到素材链接，请打开目录或详情页后再试。';
    return;
  }
  for (const row of rows) {
    const label = document.createElement('label'),
      box = document.createElement('input'),
      name = document.createElement('strong'),
      info = document.createElement('small'),
      link = document.createElement('a');
    box.type = 'checkbox';
    name.textContent = row.name;
    info.textContent = `${row.kind}  ${row.author}`;
    link.href = row.url;
    link.textContent = '原页 ↗';
    link.target = '_blank';
    link.rel = 'noreferrer';
    label.append(box, name, info, link);
    box.onchange = () => {
      if (box.checked) selected.set(row.url, row);
      else selected.delete(row.url);
      update();
    };
    $('main').append(label);
  }
  $('input[type=search]').oninput = (e) => {
    for (const label of document.querySelectorAll('label'))
      label.hidden = !label.textContent.toLowerCase().includes(e.target.value.trim().toLowerCase());
  };
  $('#all').onclick = () => {
    const inputs = [...document.querySelectorAll('label:not([hidden]) input')];
    const target = inputs.some((i) => !i.checked);
    for (const i of inputs) if (i.checked !== target) i.click();
  };
  $('#copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText([...selected.keys()].join('\n'));
      notice.textContent = '已复制，在梦演「发现素材」中粘贴。';
    } catch {
      notice.textContent = '复制失败，请使用保存网页档案。';
    }
  };
  $('#save').onclick = () => {
    const doc = document.implementation.createHTMLDocument('梦演 · 网页档案');
    const meta = doc.createElement('meta');
    meta.setAttribute('charset', 'utf-8');
    doc.head.prepend(meta);
    for (const row of selected.values()) {
      const p = doc.createElement('p'),
        a = doc.createElement('a');
      a.href = row.url;
      a.textContent = row.name;
      a.rel = 'noreferrer';
      if (row.cover) {
        try {
          const img = new URL(row.cover);
          if (
            ['avatars.charhub.io', 'ct-cards.storage.character-tavern.com', 'img.taverncard.com'].includes(
              img.hostname,
            ) &&
            img.protocol === 'https:'
          )
            a.dataset.cover = img.origin + img.pathname;
        } catch {}
      }
      p.append(a);
      doc.body.append(p);
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob(['<!doctype html>', doc.documentElement.outerHTML], { type: 'text/html;charset=utf-8' }),
    );
    a.download = '梦演-网页档案.html';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    notice.textContent = '在梦演「发现素材」中打开 HTML。';
  };
  update();
}
async function openReader() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const u = new URL(tab.url);
    if (
      u.protocol !== 'https:' ||
      !['chub.ai', 'venus.chub.ai', 'character-tavern.com', 'taverncard.com'].includes(u.hostname.replace(/^www\./, ''))
    ) {
      notice.textContent = '请在 Chub AI、Character Tavern 或 TavernCard 打开阅读视图。';
      return;
    }
    const translate = $('#translate');
    translate.disabled = false;
    translate.onclick = async () => {
      translate.disabled = true;
      try {
        const [reply] = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: globalThis.translateCurrentPage,
        });
        notice.textContent = reply.result;
        translate.textContent = reply.result.startsWith('已启动') ? '显示原文' : '整页译为中文';
      } catch {
        notice.textContent = '请在已打开的酒馆网页上重试。';
      } finally {
        translate.disabled = false;
      }
    };
    const [result] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: collectVisible });
    render(result.result);
  } catch {
    notice.textContent = '当前页面不可读取，请打开酒馆的公开目录后再试。';
  }
}
openReader();
