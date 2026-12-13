import { expect, test } from '@playwright/test';
import { configureDummyProvider, isolatedApp } from '../csp/fake';

test('目录预览、历史、跨页加入清单与收藏', async ({ browser }) => {
  const { page, context } = await isolatedApp(browser);
  try {
    await configureDummyProvider(page);
    await page.getByRole('button', { name: '发现角色卡与世界书' }).click();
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
          fullPath: `test/story${i}`,
          topics: ['旅途'],
          description: 'A story. '.repeat(40),
          definition: { description: '旅人' },
        }));
        if (url.searchParams.get('search') === '失败') return new Response(null, { status: 403 });
        return Response.json(url.pathname === '/search' ? { data: { nodes, count: 24 } } : { node: nodes[1] });
      };
    });
    await page.getByRole('button', { name: '浏览角色卡' }).click();
    await page.getByLabel('翻译方式').selectOption('model');
    await page.getByText('整页译为中文').click();
    await expect(page.locator('.preview-hit').first()).toContainText('译文长度359');
    const reader = page.getByRole('dialog', { name: '素材预览' });
    await page.getByRole('button', { name: '预览 角色1-1', exact: true }).click();
    await page.keyboard.press('ArrowRight');
    await expect(reader.getByRole('heading')).toHaveText('角色1-2');
    await expect(reader.locator('article p')).toHaveText('译文长度359');
    await reader.getByText('收藏网页').click();
    await reader.getByRole('button', { name: '加入清单' }).click();
    await expect(reader.getByText('查看清单')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(reader).toBeHidden();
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
    await expect(cards).toHaveCount(2);
    await page.getByLabel('素材类别').selectOption('lorebooks');
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText('Rain');
    await page.getByRole('button', { name: 'Character Tavern', exact: true }).click();
    await page.getByText('内嵌浏览').click();
    const frame = page.locator('.site-view iframe');
    await frame.evaluate((el) => el.setAttribute('data-probe', 'keep'));
    await page.getByText('大屏浏览').click();
    await expect(page.locator('.site-view.expanded')).toBeVisible();
    await page.getByText('退出大屏').click();
    await expect(frame).toHaveAttribute('data-probe', 'keep');
  } finally {
    await context.close();
  }
});
