import { expect, test } from '@playwright/test';
import { configureDummyProvider, isolatedApp, makeWorldWithCard } from '../csp/fake';

test('切换回复、刷新、窄屏插入灵感', async ({ browser }) => {
  const { context, page } = await isolatedApp(browser, 'stream');
  try {
    await configureDummyProvider(page);
    await makeWorldWithCard(page);
    const draft = page.locator('.chat-surface .composer textarea');
    await draft.fill('早上好');
    await page.locator('.chat-surface .composer').getByRole('button', { name: '发送' }).click();
    await page.getByRole('button', { name: '定向重抽' }).click();
    await page.getByRole('button', { name: '推进剧情' }).click();
    const last = page.locator('.message-row.character[data-message-id]').last();
    await expect(last).toContainText('新的回应');
    await page.getByLabel('上一版回复').click();
    await expect(last).toContainText('CSP_FAKE_COMPLETE');
    await page.getByRole('button', { name: '折叠左栏' }).click();
    await page.setViewportSize({ width: 320, height: 720 });

    await page.getByRole('button', { name: '知道了' }).last().click();
    await draft.fill('嗯');
    await page.getByLabel('AI 回复灵感').click();
    await page.getByText('为什么呢').click();
    await expect(draft).toHaveValue('嗯为什么呢');
    await expect(page.locator('.message-row.player')).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.reload();
    await page.getByRole('button', { name: '稍后配置' }).click();
    await page.getByLabel('下一版回复').click();
    await expect(last).toContainText('新的回应');
  } finally {
    await context.close();
  }
});

test('试演仅在清单保留，支持备用开场白', async ({ browser }) => {
  const { context, page } = await isolatedApp(browser, 'stream');
  try {
    await configureDummyProvider(page);
    await page.getByRole('button', { name: '发现角色卡与世界书' }).click();
    await page
      .locator('.discovery input[type=file]')
      .last()
      .setInputFiles({
        name: 'trial.json',
        mimeType: 'application/json',
        buffer: Buffer.from(
          JSON.stringify({ name: '林', description: '画家', first_mes: '早安', alternate_greetings: ['晚上好'] }),
        ),
      });
    await page.getByText('全选文件').click();
    const section = page.locator('.discovery details').filter({ hasText: '已选清单' }).first();
    if (!(await section.evaluate((el) => el.hasAttribute('open'))))
      await page
        .getByText(/已选清单/)
        .first()
        .click();
    await page.getByText('临时试演').click();
    await page.getByText('晚上好').first().click();
    await page.getByLabel('试演输入').fill('你好');
    await page.getByText('发送试演').click();
    await expect(page.locator('.trial')).toContainText('CSP_FAKE_COMPLETE');
    await page.getByText('退出并清空试演').click();
    await expect(page.locator('.trial')).not.toContainText('CSP_FAKE_COMPLETE');
    await page.getByPlaceholder('例如：稍后试演').fill('夜读');
    await page.getByText('仅存入素材库').click();
    await page.getByRole('button', { name: '发现角色卡与世界书' }).click();
    await page.getByText(/本机合集 ·/).click();
    await page.getByText(/夜读 · 加入清单/).click();
    await expect(page.getByText('临时试演')).toBeVisible();
  } finally {
    await context.close();
  }
});
test('旁观、收藏、回顾与复制世界', async ({ browser }) => {
  const { context, page } = await isolatedApp(browser, 'stream');
  try {
    await configureDummyProvider(page);
    await makeWorldWithCard(page);
    const open = page.getByRole('button', { name: '故事工具' });
    await open.click();
    await page.getByLabel('剧情事件').fill('风吹开了门');
    await page.getByText('旁观 1 轮').click();
    await expect(page.locator('.message-row.character')).toHaveCount(1);
    await expect(page.locator('.message-row.player')).toHaveCount(0);
    await open.click();
    await page.getByText('在场与回顾').click();
    await expect(page.locator('.story-sheet')).toContainText('CSP_FAKE_COMPLETE');
    await page.getByText(/收藏回复 ·/).click();
    await page.getByText('收藏当前版').click();
    await expect(page.getByText('取消收藏当前版')).toBeVisible();
    await page.getByText('从当前进度分支').click();
    await page.getByLabel('分支名称').fill('雨夜新线');
    await page.getByText('创建并进入分支').click();
    await expect(page.locator('.left-rail')).toContainText('雨夜新线');
    await expect(page.locator('.message-row.character')).toHaveCount(1);
    await open.click();
    await page.getByText('旁观 3 轮').click();
    await expect(page.locator('.message-row.character')).toHaveCount(2);
    await page.getByRole('button', { name: '停止旁观' }).click();
    await expect(open).toBeEnabled();
    await expect(page.locator('.message-row.character')).toHaveCount(2);
    await open.click();
    await page.getByText('从当前进度分支').click();
    await page.getByText(/返回原线 ·/).click();
    await expect(page.locator('.message-row.character')).toHaveCount(1);
    await page.getByRole('button', { name: 'CSP 测试角色的角色状态' }).click();
    await expect(page.getByRole('dialog')).toContainText('情绪');
  } finally {
    await context.close();
  }
});

test('沉浸阅读可退出，三轮旁观自动结束', async ({ browser }) => {
  const { context, page } = await isolatedApp(browser, 'stream');
  try {
    await configureDummyProvider(page);
    await makeWorldWithCard(page);
    const open = page.getByRole('button', { name: '故事工具' });
    await open.click();
    await page.getByText('沉浸阅读').click();
    await expect(page.locator('.story-immersive')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.story-immersive')).toHaveCount(0);
    await open.click();
    await page.getByText('旁观 3 轮').click();
    await expect(page.locator('.message-row.character')).toHaveCount(3, { timeout: 12000 });
    await expect(open).toBeEnabled();
    await expect(page.locator('.message-row.player')).toHaveCount(0);
  } finally {
    await context.close();
  }
});
