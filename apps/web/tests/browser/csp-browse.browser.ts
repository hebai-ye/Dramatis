import { expect, test } from '@playwright/test';
import { configureDummyProvider, isolatedApp } from '../csp/fake';

test('目录预览、历史、跨页加入清单与收藏', async ({ browser }) => {
  const { page, context } = await isolatedApp(browser);
  try {
    await configureDummyProvider(page);
    await page.evaluate(() => {
      const original = window.fetch;
      window.fetch = async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input), location.href);
        if (url.hostname === 'csp-validation.invalid') {
          const inputText = JSON.parse(String(init?.body)).messages[1].content;
          const values = JSON.parse(inputText) as string[];
          return Response.json({
            choices: [
              { message: { content: JSON.stringify(values.map((v) => `译文长度${v.length}`)) }, finish_reason: 'stop' },
            ],
          });
        }
        if (url.origin !== 'https://api.chub.ai') return original(input, init);
        const page = Number(url.searchParams.get('page') || 1);
        const nodes = Array.from({ length: 12 }, (_, i) => ({
          id: i + 1,
          name: `角色${page}-${i + 1}`,
          fullPath: `author${i}/story${i}`,
          topics: i === 0 ? ['旅途', '日常', '奇幻', '悬疑'] : ['旅途'],
          description: 'A story. '.repeat(40),
          definition: { description: '旅人' },
        }));
        if (url.searchParams.get('search') === '失败') return new Response(null, { status: 403 });
        return Response.json(url.pathname === '/search' ? { data: { nodes, count: 24 } } : { node: nodes[1] });
      };
    });
    await page.getByRole('button', { name: '发现角色卡与世界书' }).click();
    await expect(page.locator('.catalog-result')).toHaveCount(12);
    const previous = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.catalog-result').first()).toBeInViewport();
    const translate = page.getByRole('button', { name: '整页译为中文', exact: true });
    await expect(translate).toBeInViewport();
    await page.setViewportSize({ width: 320, height: 720 });
    await expect(translate).toBeInViewport();
    await page.getByLabel('翻译方式').selectOption('model');
    await translate.click();
    await expect(page.locator('.preview-hit').first()).toContainText('译文长度359');
    await page.getByRole('button', { name: '显示原文', exact: true }).click();
    await expect(page.locator('.preview-hit').first()).not.toContainText('译文长度359');
    await translate.click();
    if (previous) await page.setViewportSize(previous);
    await page.getByText('更多浏览工具').click();
    await expect(page.locator('.preview-hit').first()).toContainText('译文长度359');
    await page.getByText('标签筛选', { exact: true }).click();
    const filter = page.locator('.tag-filter');
    await filter.getByText('悬疑', { exact: true }).click();
    await expect(page.locator('.catalog-result')).toHaveCount(1);
    await filter.getByRole('button', { name: /包含 · 悬疑/ }).click();
    await expect(page.locator('.catalog-result')).toHaveCount(11);
    await page.getByRole('button', { name: '下一页' }).click();
    await expect(page.getByText('角色2-3', { exact: true })).toBeVisible();
    await expect(page.locator('.catalog-result')).toHaveCount(11);
    await page.getByRole('button', { name: '后退' }).click();
    await filter.getByRole('button', { name: /排除 · 悬疑/ }).click();
    await expect(page.locator('.catalog-result')).toHaveCount(12);
    const reader = page.getByRole('dialog', { name: '素材预览' });
    await page.getByRole('button', { name: '预览 角色1-1', exact: true }).click();
    await page.keyboard.press('ArrowRight');
    await expect(reader.getByRole('heading')).toHaveText('角色1-2');
    await expect(reader.locator('article p')).toHaveText('译文长度359');
    await reader.getByText('在新标签页阅读').click();
    await expect(page.locator('.standalone-card')).toContainText('角色1-2');
    await page.getByLabel('关闭当前标签页').click();
    await page.getByRole('button', { name: '预览 角色1-2', exact: true }).click();
    await reader.getByText('收藏网页').click();
    await reader.getByRole('button', { name: '加入清单' }).click();
    await expect(reader.getByText('查看清单')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(reader).toBeHidden();
    await page.getByText('按我的偏好排序').click();
    await expect(page.locator('.catalog-result').first()).toContainText('角色1-2');
    await expect(page.locator('.catalog-result').first()).toContainText('收藏过该作者');
    await page.getByLabel('搜索 Chub').fill('一段未提交的查询');
    await page.getByLabel('新建浏览标签页').click();
    await page.getByRole('button', { name: '浏览角色卡' }).click();
    await expect(page.locator('.catalog-result').first()).toContainText('角色1-1');
    await page.getByLabel('搜索 Chub').fill('新标签的查询');
    await page.locator('.tab-scroll button').first().click();
    await expect(page.getByLabel('搜索 Chub')).toHaveValue('一段未提交的查询');
    await expect(page.locator('.catalog-result').first()).toContainText('角色1-2');
    await page.locator('.tab-scroll button').last().click();
    await expect(page.getByLabel('搜索 Chub')).toHaveValue('新标签的查询');
    await page.getByLabel('关闭当前标签页').click();
    await page.getByText('恢复原站顺序').click();
    await page.getByRole('button', { name: '下一页' }).click();
    await expect(page.getByText('角色2-3', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '后退' }).click();
    await expect(page.getByText('角色1-3', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '前进' }).click();
    await page.getByLabel('搜索 Chub').fill('失败');
    await page.getByRole('button', { name: '搜索', exact: true }).click();
    await expect(page.locator('.web-notice')).toContainText('403');
    await expect(page.getByText('角色2-3', { exact: true })).toBeVisible();
    await page.setViewportSize({ width: 320, height: 740 });
    await page.getByText('列表视图').click();
    await page.getByText('角色2-3', { exact: true }).click();
    await expect(reader).toBeVisible();
    expect(await reader.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await reader.getByText('返回列表').click();
    await page.getByRole('button', { name: '清单 1', exact: true }).click();
    await expect(page.getByText('临时试演')).toBeInViewport();
    await page.getByText('‹ 网页档案').click();
    await expect(page.locator('.web-card')).toHaveCount(1);
  } finally {
    await context.close();
  }
});

test('手动收藏跨站档案，筛选和放大不刷新内嵌页', async ({ browser }) => {
  const { page, context } = await isolatedApp(browser);
  try {
    await page.getByRole('button', { name: '稍后配置' }).click();
    const launch = page.getByRole('button', { name: '发现角色卡与世界书' });
    await launch.click();
    await page.getByRole('button', { name: /^(收藏与导入|‹ 网页档案)$/ }).click();
    await page
      .getByLabel('粘贴网页')
      .fill('https://character-tavern.com/character/me/Alice https://chub.ai/lorebooks/me/Rain');
    await page.getByRole('button', { name: '读取', exact: true }).click();
    const cards = page.locator('.web-card');
    await expect(cards).toHaveCount(2);
    await cards.filter({ hasText: 'Alice' }).getByText('收藏网址').click();
    await page.getByText(/仅看已收藏/).click();
    await expect(cards).toHaveCount(1);
    await page.getByText(/显示全部/).click();
    await page.getByRole('button', { name: '收藏网址', exact: true }).click();
    await page.locator('.modal-head').getByRole('button', { name: '关闭', exact: true }).click();
    await launch.click();
    await page.getByRole('button', { name: /^(收藏与导入|‹ 网页档案)$/ }).click();
    await expect(cards).toHaveCount(2);
    await page.getByLabel('素材类别').selectOption('lorebooks');
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText('Rain');
    await page.getByRole('button', { name: 'Character Tavern', exact: true }).click();
    const frame = page.locator('.embedded-tavern iframe');
    await expect(frame).toBeVisible();
    await frame.evaluate((el) => el.setAttribute('data-probe', 'keep'));
    await page.getByText('原站热门榜', { exact: true }).click();
    await expect(frame).toHaveAttribute('src', 'https://character-tavern.com/');
    const dock = page.locator('.source-dock');
    expect((await dock.boundingBox())?.y).toBeLessThan(60);
    await page.setViewportSize({ width: 320, height: 720 });
    expect((await dock.boundingBox())?.y).toBeGreaterThan(600);
    expect(await dock.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await dock.getByText('TavernCard', { exact: true }).click();
    await expect(page.locator('.tc-index article')).toHaveCount(12);
    await expect(page.getByRole('button', { name: '整页译为中文', exact: true })).toBeInViewport();
    await dock.getByText('Character Tavern').click();
    await expect(frame).toHaveAttribute('data-probe', 'keep');
    await page.getByText('如何将整页译为中文？').click();
    await expect(page.locator('.translate-guide p')).toBeVisible();
    await page.locator('.modal-head').getByRole('button', { name: '关闭', exact: true }).click();
    await page.setViewportSize({ width: 1280, height: 800 });
    await launch.click();
    await expect(frame).toBeVisible();
  } finally {
    await context.close();
  }
});

test('全屏浏览世界书榜单，翻页和后退保留原站分类', async ({ browser }) => {
  const { context, page } = await isolatedApp(browser);
  try {
    await page.getByRole('button', { name: '稍后配置' }).click();
    await page.getByRole('button', { name: '发现角色卡与世界书' }).click();
    await page.getByRole('button', { name: /^(收藏与导入|‹ 网页档案)$/ }).click();
    await page.evaluate(() => {
      const original = window.fetch;
      window.fetch = async (input, init) => {
        const u = new URL(input instanceof Request ? input.url : String(input), location.href);
        if (u.origin !== 'https://api.chub.ai') return original(input, init);
        const p = u.searchParams;
        const nodes = Array.from({ length: 12 }, (_, i) => ({
          id: i + 1,
          name: [p.get('namespace'), p.get('sort'), p.get('topics'), p.get('page'), i].join('-'),
          fullPath: `lorebooks/me/item${i}`,
          n_favorites: 32,
          description: '故事',
        }));
        return Response.json({ data: { nodes, count: 12 } });
      };
    });
    const app = page.locator('.catalog-browser');
    await expect(app).toBeVisible();
    const bounds = await app.boundingBox();
    expect(bounds).toEqual({ x: 0, y: 0, ...page.viewportSize() });
    await page.getByText('世界书热门榜', { exact: true }).click();
    await page.getByText('更多浏览工具').click();
    const first = page.locator('.catalog-result').first();
    await expect(first).toContainText('lorebooks-trending--1-0');
    await page.getByText('收藏榜', { exact: true }).click();
    await expect(first).toContainText('lorebooks-n_favorites--1-0');
    const category = page.getByLabel('原站分类排行');
    await category.selectOption('Fantasy');
    await expect(first).toContainText('lorebooks-n_favorites-Fantasy-1-0');
    await page.getByRole('button', { name: '下一页' }).click();
    await expect(first).toContainText('#13');
    await expect(first).toContainText('lorebooks-n_favorites-Fantasy-2-0');
    await page.getByRole('button', { name: '后退' }).click();
    await expect(first).toContainText('#1 ·');
    await expect(category).toHaveValue('Fantasy');
    await page.setViewportSize({ width: 320, height: 720 });
    await expect.poll(async () => app.boundingBox()).toEqual({ x: 0, y: 0, width: 320, height: 720 });
    expect(await app.locator('.modal-body').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await first.locator('.preview-hit').click();
    await expect
      .poll(async () => page.locator('.web-reader').boundingBox())
      .toEqual({ x: 0, y: 0, width: 320, height: 720 });
  } finally {
    await context.close();
  }
});

test('成人开关默认关闭，年龄及告知双确认后生效，关闭后隐藏成人收藏', async ({ browser }) => {
  const { page, context } = await isolatedApp(browser);
  try {
    const settings = page.locator('.left-rail').getByRole('button', { name: '设置', exact: true });
    const close = page
      .getByRole('dialog', { name: '设置', exact: true })
      .getByRole('button', { name: '关闭', exact: true });
    const toggle = page.getByRole('switch', { name: '成人内容' });
    const gate = page.getByRole('dialog', { name: '开启成人内容？' });
    const confirm = gate.getByRole('button', { name: '确认开启' });
    const discover = page.getByRole('button', { name: '发现角色卡与世界书' });
    const badge = page.getByRole('button', { name: '成人角色卡 · 18+' });
    await page.getByRole('button', { name: '稍后配置' }).click();
    await settings.click();
    const viewport = page.viewportSize();
    await page.setViewportSize({ width: 320, height: 568 });
    await expect(toggle).not.toBeChecked();
    await toggle.click();
    await expect(confirm).toBeDisabled();
    expect(await gate.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await gate.getByRole('checkbox').first().check();
    await expect(confirm).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(toggle).not.toBeChecked();
    await toggle.click();
    await expect(gate.getByRole('checkbox').first()).not.toBeChecked();
    await gate.getByRole('checkbox').last().check();
    await expect(confirm).toBeDisabled();
    await gate.getByRole('checkbox').first().check();
    await confirm.click();
    await expect(toggle).toBeChecked();
    if (viewport) await page.setViewportSize(viewport);
    await close.click();
    await page.reload();
    await page.getByRole('button', { name: '稍后配置' }).click();
    await discover.click();
    await page.getByRole('button', { name: /^(收藏与导入|‹ 网页档案)$/ }).click();
    await page.evaluate(() => {
      const orig = window.fetch;
      window.fetch = async (input, init) => {
        const u = new URL(input instanceof Request ? input.url : String(input), location.href);
        if (u.origin !== 'https://api.chub.ai') return orig(input, init);
        if (u.searchParams.get('nsfw') !== 'true') return new Response(null, { status: 400 });
        return Response.json({
          data: {
            nodes: [
              { id: 21, name: '分级测试素材', fullPath: 'me/test', nsfw_image: true },
              { id: 22, name: '普通测试', fullPath: 'me/safe' },
            ],
          },
        });
      };
    });
    await badge.click();
    await expect(page.locator('.catalog-result')).toHaveCount(1);
    await expect(page.locator('.catalog-result')).toContainText('分级测试素材');
    await page.getByRole('button', { name: '收藏网页', exact: true }).click();
    await page.locator('.modal-head').getByRole('button', { name: '关闭', exact: true }).click();
    await settings.click();
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await close.click();
    await discover.click();
    await page.getByRole('button', { name: /^(收藏与导入|‹ 网页档案)$/ }).click();
    await expect(page.getByText('浏览角色卡', { exact: true })).toBeVisible();
    await expect(badge).toHaveCount(0);
    await expect(page.getByText('分级测试素材')).toHaveCount(0);
    await page.getByLabel('粘贴网页').fill('https://chub.ai/characters/me/normal');
    await page.getByRole('button', { name: '读取', exact: true }).click();
    await page.getByRole('button', { name: '收藏网址', exact: true }).click();
    await page.locator('.modal-head').getByRole('button', { name: '关闭', exact: true }).click();
    await settings.click();
    await toggle.click();
    await expect(confirm).toBeDisabled();
    await gate.getByRole('checkbox').first().check();
    await gate.getByRole('checkbox').last().check();
    await confirm.click();
    await close.click();
    await discover.click();
    await page.getByRole('button', { name: /^(收藏与导入|‹ 网页档案)$/ }).click();
    await page.getByLabel('素材类别').selectOption('adult');
    await expect(page.locator('.web-card')).toHaveCount(1);
    await expect(page.locator('.web-card')).toContainText('分级测试素材');
  } finally {
    await context.close();
  }
});
