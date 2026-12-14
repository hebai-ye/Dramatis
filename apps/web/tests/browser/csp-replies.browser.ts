import { expect, test } from '@playwright/test';
import { configureDummyProvider, isolatedApp, makeWorldWithCard } from '../csp/fake';

test('切换回复、刷新、窄屏插入灵感', async ({ browser }) => {
  const { context, page } = await isolatedApp(browser, 'stream');
  try {
    await configureDummyProvider(page);
    await makeWorldWithCard(page);
    const draft = page.getByRole('textbox', { name: '对话输入', exact: true });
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
    await page.getByText('收藏与导入', { exact: true }).click();
    await page
      .locator('.discovery input[type=file]')
      .last()
      .setInputFiles({
        name: 'trial.json',
        mimeType: 'application/json',
        buffer: Buffer.from(
          JSON.stringify({
            name: '林',
            description: '画家',
            scenario: '画室北窗',
            mes_example: '{{char}}: 还差一笔。',
            system_prompt: '外部系统探针',
            post_history_instructions: '外部尾注探针',
            first_mes: '早安',
            alternate_greetings: ['晚上好'],
          }),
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
    const trialRequest = page.waitForRequest(
      (r) => r.method() === 'POST' && r.postData()?.includes('画室北窗') === true,
    );
    await page.getByText('发送试演').click();
    const trialText = JSON.stringify((await trialRequest).postDataJSON().messages);
    expect(trialText).toContain('林: 还差一笔。');
    expect(trialText).toContain('晚上好');
    expect(trialText).not.toMatch(/早安|外部系统探针|外部尾注探针/);
    await expect(page.locator('.trial')).toContainText('CSP_FAKE_COMPLETE');
    await page.getByText('退出并清空试演').click();
    await expect(page.locator('.trial')).not.toContainText('CSP_FAKE_COMPLETE');
    await page.getByPlaceholder('例如：稍后试演').fill('夜读');
    await page.getByText('仅存入素材库').click();
    await page.getByRole('button', { name: '发现角色卡与世界书' }).click();
    await page.getByText('收藏与导入', { exact: true }).click();
    await page.getByText(/本机合集 ·/).click();
    await page.getByText(/夜读 · 加入清单/).click();
    await expect(page.getByText('临时试演')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.reload();
    await configureDummyProvider(page);
    await page.locator('.left-rail').getByRole('button', { name: '新对话', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '新对话与新世界' });
    await dialog.getByLabel('世界名').fill('试演回归');
    await dialog.getByLabel('地点').fill('旧港');
    await dialog.getByRole('checkbox', { name: '林 画家' }).check();
    await dialog.getByRole('button', { name: '开始', exact: true }).click();
    for (const input of ['请看这幅画', '再看一眼']) {
      const req = page.waitForRequest((r) => r.method() === 'POST' && r.postData()?.includes(input) === true);
      await page.getByRole('textbox', { name: '对话输入', exact: true }).fill(input);
      await page.locator('.chat-surface .composer').getByRole('button', { name: '发送' }).click();
      const text = JSON.stringify((await req).postDataJSON().messages);
      expect(text).toContain('林: 还差一笔。');
      expect(text).toContain('画室北窗');
      expect(text.includes('早安')).toBe(input === '请看这幅画');
      expect(text).not.toMatch(/晚上好|外部系统探针|外部尾注探针/);
    }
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
    const detail = page.getByRole('dialog');
    await expect(detail).toContainText('在场状态');
    await expect(detail).toContainText('他记得的事');
    await expect(detail).not.toContainText(/情绪|好感|撤销这条影响/);
    await expect(detail.getByRole('slider')).toHaveCount(0);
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

test('查找精确消息并复用本机短语，不自动发送', async ({ browser }) => {
  const { context, page } = await isolatedApp(browser);
  try {
    await configureDummyProvider(page);
    await makeWorldWithCard(page);
    const draft = page.getByRole('textbox', { name: '对话输入', exact: true });
    const open = page.getByRole('button', { name: '故事工具' });
    await draft.fill('约定[1]在雨夜');
    await page.locator('.chat-surface .composer').getByRole('button', { name: '发送' }).click();
    await expect(page.locator('.message-row.character')).toHaveCount(1);
    await open.click();
    await page.getByText('查找对话', { exact: true }).click();
    await page.getByLabel('查找对话正文').fill('[1]');
    await page.getByLabel('筛选发言人').selectOption('player');
    await page.getByText('仅当前场景').click();
    await expect(page.locator('.story-hit mark')).toHaveText('[1]');
    await page.locator('.story-hit mark').click();
    await expect(page.locator('.message-row.player.highlighted')).toContainText('雨夜');
    await draft.fill('等我回来');
    await open.click();
    await page.getByText('常用短语', { exact: true }).click();
    await page.getByText('从草稿填入').click();
    await page.getByText('保存短语').click();
    await expect(page.locator('.phrase-row')).toContainText('等我回来');
    await page.reload();
    await page.getByText('稍后配置', { exact: true }).click();
    await draft.fill('请');
    await open.click();
    await page.getByText('常用短语', { exact: true }).click();
    await page.locator('.phrase-row').getByText('等我回来').click();
    await expect(draft).toHaveValue('请等我回来');
    await expect(page.locator('.message-row.player')).toHaveCount(1);
  } finally {
    await context.close();
  }
});

test('伏笔随消息保存，分支回收不改变原线', async ({ browser }) => {
  const { context, page } = await isolatedApp(browser);
  try {
    await configureDummyProvider(page);
    await makeWorldWithCard(page);
    const open = page.getByRole('button', { name: '故事工具' });
    const plot = page.getByText(/剧情伏笔 ·/);
    await page.getByRole('textbox', { name: '对话输入', exact: true }).fill('约定明天去看海');
    await page.locator('.chat-surface .composer').getByRole('button', { name: '发送' }).click();
    await expect(page.locator('.message-row.character')).toHaveCount(1);
    await open.click();
    await plot.click();
    await page.locator('.story-hit').filter({ hasText: '约定明天去看海' }).click();
    await page.getByLabel('伏笔标题').fill('海边之约');
    await page.getByText('保存伏笔').click();
    await expect(plot).toContainText('1 待回收');
    await page.getByText('从当前进度分支').click();
    await page.getByLabel('分支名称').fill('海边');
    await page.getByText('创建并进入分支').click();
    await expect(page.locator('.left-rail')).toContainText('海边');
    await open.click();
    await plot.click();
    await page.getByText('标记回收').click();
    await expect(plot).toContainText('0 待回收');
    await page.reload();
    await page.getByText('稍后配置', { exact: true }).click();
    await open.click();
    await plot.click();
    await page.getByText('已回收 · 1').click();
    await expect(page.getByText('海边之约', { exact: true })).toBeVisible();
    await page.getByText('从当前进度分支').click();
    await page.getByText(/返回原线 ·/).click();
    await expect(plot).toBeHidden();
    await open.click();
    await expect(plot).toContainText('1 待回收');
  } finally {
    await context.close();
  }
});

test('副对话可追加和取消成套创作，保留原稿且不自动发送', async ({ browser }) => {
  const { context, page, traffic } = await isolatedApp(browser, 'stream');
  try {
    await configureDummyProvider(page);
    await makeWorldWithCard(page);
    await page.getByRole('button', { name: '世界管理员', exact: true }).click();
    const side = page.locator('.chat-surface.side');
    const draft = side.getByRole('textbox', { name: '对话输入', exact: true });
    await page.getByRole('button', { name: '折叠左栏' }).click();
    await draft.fill('凌晨收摊的面馆老板');
    await page.setViewportSize({ width: 320, height: 720 });
    const before = traffic.requests.length;
    await side.getByRole('button', { name: '角色＋世界书' }).click();
    await expect(draft).toHaveValue(/一本配套世界书.*\n凌晨收摊的面馆老板$/);
    await side.getByRole('button', { name: '取消成套创作' }).click();
    await expect(draft).toHaveValue('凌晨收摊的面馆老板');
    expect(traffic.requests.length).toBe(before);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  } finally {
    await context.close();
  }
});

test('聊天中可批量挂载和移除世界书，下一次请求和刷新后都使用新书单', async ({ browser }) => {
  const { context, page } = await isolatedApp(browser, 'stream');
  try {
    await configureDummyProvider(page);
    await makeWorldWithCard(page);
    await page.getByRole('button', { name: '发现素材 · 酒馆目录' }).click();
    await page.getByText('收藏与导入', { exact: true }).click();
    await page
      .locator('.discovery input[type=file]')
      .last()
      .setInputFiles(
        ['北门', '南门'].map((name) => ({
          name: `${name}.json`,
          mimeType: 'application/json',
          buffer: Buffer.from(
            JSON.stringify({ name, entries: [{ keys: [], constant: true, content: `PROBE_${name}` }] }),
          ),
        })),
      );
    await page.getByText('全选文件').click();
    await page.getByText('仅存入素材库').click();
    const button = page.getByRole('button', { name: '管理本对话世界书' });
    const dialog = page.getByRole('dialog', { name: '本对话的世界书' });
    await button.click();
    await dialog.getByLabel(/北门/).check();
    await dialog.getByLabel(/南门/).check();
    await dialog.getByText('应用 · 2').click();
    await expect(button).toHaveText('世界书 · 2');
    await page.reload();
    await configureDummyProvider(page);
    await expect(button).toHaveText('世界书 · 2');
    await button.click();
    await dialog.getByLabel(/北门/).uncheck();
    await dialog.getByText('应用 · 1').click();
    await expect(button).toHaveText('世界书 · 1');
    const request = page.waitForRequest((r) => r.method() === 'POST' && r.postData()?.includes('PROBE_南门') === true);
    await page.getByRole('textbox', { name: '对话输入', exact: true }).fill('你好');
    await page.locator('.chat-surface .composer').getByRole('button', { name: '发送' }).click();
    const body = (await request).postDataJSON();
    expect(body.max_tokens).toBe(5000);
    expect(JSON.stringify(body.messages)).not.toContain('PROBE_北门');
  } finally {
    await context.close();
  }
});

test('手机 Prompt 区分系统指令目录与本轮原文，模式菜单不越界', async ({ browser }) => {
  const { context, page } = await isolatedApp(browser);
  try {
    await configureDummyProvider(page);
    await makeWorldWithCard(page);
    await page.getByRole('button', { name: '折叠左栏' }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: '阵容面板' }).click();
    await page.getByText('Prompt', { exact: true }).last().click();
    await page.getByText(/全部系统指令/).click();
    await page.getByLabel('搜索系统指令').fill('定向重抽');
    await expect(page.locator('.system-catalog')).toContainText('仅本次写作要求');
    await page.keyboard.press('Escape');
    await page.getByRole('textbox', { name: '对话输入', exact: true }).fill('早上好');
    await page.locator('.composer').getByRole('button', { name: '发送' }).click();
    await expect(page.locator('.message-row.character')).toContainText('CSP_FAKE_COMPLETE');
    await page.getByRole('button', { name: '阵容面板' }).click();
    await page.getByText('Prompt', { exact: true }).last().click();
    await page.getByText(/本轮系统消息/).click();
    await expect(page.locator('.system-catalog pre').first()).toContainText('CSP 测试角色');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: '对话模式' }).click();
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 720 });
      await expect(page.locator('.mode-menu')).toBeInViewport({ ratio: 0.99 });
    }
  } finally {
    await context.close();
  }
});

test('窄屏分组、对话独立背景与刷新恢复、改名、搜索和取消删除', async ({ browser }) => {
  const { page, context } = await isolatedApp(browser);
  try {
    await configureDummyProvider(page);
    await makeWorldWithCard(page);
    await page.getByRole('button', { name: '折叠左栏' }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: '展开左栏' }).click();
    const rail = page.locator('.left-rail');
    await expect(rail.getByRole('button', { name: /删除世界|删除对话/ })).toHaveCount(0);
    await rail
      .getByRole('button', { name: /对话操作/ })
      .first()
      .click();
    await rail.getByRole('button', { name: '对话背景' }).click();
    await page.getByLabel('内置对话背景').selectOption('/backgrounds/v1/mystery-harbor.webp');
    await page.getByText('应用背景', { exact: true }).click();
    await expect(page.locator('.app')).toHaveCSS('--chat-bg', /mystery-harbor/);
    await expect(rail.locator('.tree-cover').first()).toHaveAttribute('src', /thumbs.*mystery-harbor/);
    await rail
      .getByRole('button', { name: /对话操作/ })
      .first()
      .click();
    await rail.getByRole('button', { name: '改名', exact: true }).first().click();
    await rail.getByLabel('对话名', { exact: true }).fill('雨夜来信');
    await rail.getByLabel('对话名', { exact: true }).press('Enter');
    await expect(rail.locator('.conversation-open')).toContainText('雨夜来信');
    const search = rail.locator('.world-search input');
    await search.fill('找不到的对话');
    await expect(rail.locator('.conversation-open')).toHaveCount(0);
    await search.fill('雨夜');
    for (const name of [/删除对话/, /删除世界/]) {
      await rail
        .getByRole('button', { name: name.test('删除世界') ? /世界操作/ : /对话操作/ })
        .first()
        .click();
      let prompted = false;
      page.once('dialog', async (d) => {
        prompted = d.type() === 'confirm';
        await d.dismiss();
      });
      await rail.getByRole('button', { name }).first().click();
      expect(prompted).toBe(true);
      await page.getByRole('button', { name: '取消', exact: true }).click();
      await expect(rail.locator('.conversation-open')).toContainText('雨夜来信');
    }
    await search.fill('');
    await rail.locator('.world-new-conversation').click();
    const form = page.getByRole('dialog', { name: '新一轮对话' });
    await form.getByLabel('对话名').fill('雾港来客');
    await form.getByRole('button', { name: '开始' }).click();
    await expect(form).toBeHidden();
    await expect(page.locator('.app')).not.toHaveCSS('--chat-bg', /mystery-harbor/);
    await page.getByRole('button', { name: '展开左栏' }).click();
    const more = rail.getByRole('button', { name: /对话操作「雾港来客/ });
    await expect(more).toBeVisible();
    await more.click();
    await rail.getByRole('button', { name: '对话背景' }).click();
    const picker = page.getByLabel('内置对话背景');
    await picker.selectOption('/backgrounds/v1/fantasy-forest.webp');
    await rail.locator('.tree-sheet input[type=file]').setInputFiles({
      name: 'background.png',
      mimeType: 'image/png',
      buffer: (await import('../csp/fixtures')).BACKGROUND_PNG,
    });
    await expect(rail.locator('.tree-preview')).toContainText('专属背景');
    await expect(picker).toHaveValue('custom');
    await page.getByText('应用背景', { exact: true }).click();
    await expect(page.locator('.app')).toHaveCSS('--chat-bg', /data:image/);
    await page.reload();
    await expect(page.locator('.app')).toHaveCSS('--chat-bg', /data:image/);
    await page.getByRole('button', { name: '稍后配置' }).click();
    await page.getByRole('button', { name: '展开左栏' }).click();
    await more.click();
    await rail.getByRole('button', { name: '对话背景' }).click();
    await picker.selectOption('');
    await page.getByText('应用背景', { exact: true }).click();
    await expect(page.locator('.app')).not.toHaveCSS('--chat-bg', /data:image/);
    await rail.locator('.conversation-open').filter({ hasText: '雨夜来信' }).click();
    await expect(page.locator('.app')).toHaveCSS('--chat-bg', /mystery-harbor/);
  } finally {
    await context.close();
  }
});

test('手机聊天工具保持单行和可点按尺寸', async ({ browser }) => {
  const { context, page } = await isolatedApp(browser, 'stream');
  try {
    await configureDummyProvider(page);
    await makeWorldWithCard(page);
    await page.getByRole('button', { name: '折叠左栏' }).click();
    for (const width of [320, 390, 430]) {
      await page.setViewportSize({ width, height: 740 });
      await expect(page.locator('.topbar.narrow .cast-strip')).toBeVisible();
      const buttons = page.locator('.chat-surface .composer-tools button:visible');
      const boxes = await buttons.evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().toJSON()));
      const bounds = await page
        .locator('.chat-surface .composer-box')
        .evaluate((el) => el.getBoundingClientRect().toJSON());
      const cast = page.locator('.topbar .cast-strip');
      expect(await cast.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      expect(boxes).toHaveLength(6);
      for (const box of boxes) {
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.right).toBeLessThanOrEqual(bounds.right);
        expect(box.y).toBe(boxes[0].y);
      }
    }
  } finally {
    await context.close();
  }
});

test('穿插心声按原位显示，切换回复随版本恢复，下一轮只发送公开正文', async ({ browser }) => {
  const { context, page } = await isolatedApp(browser, 'stream');
  try {
    await configureDummyProvider(page);
    await makeWorldWithCard(page);
    const draft = page.getByRole('textbox', { name: '对话输入', exact: true });
    const send = page.locator('.chat-surface .composer').getByRole('button', { name: '发送' });
    await draft.fill('还留着车票吗？');
    await send.click();
    const row = page.locator('.message-row.character[data-message-id]').last();
    await expect(row.locator('.character-aside')).toHaveCount(2);
    await expect(row.locator('.bubble,.character-aside p,.action-line')).toHaveText([
      '还在。',
      '没舍得丢的其实是票背那行字。',
      /摸了摸外套口袋/,
      '还好，没洗坏。',
      '明天带给你。',
    ]);
    await row.hover();
    await row.getByRole('button', { name: '编辑', exact: true }).click();
    const editor = row.getByLabel('编辑消息');
    await editor.fill((await editor.inputValue()).replace('还在。', '嗯，还在我这儿。'));
    await row.getByRole('button', { name: '保存', exact: true }).click();
    await expect(row.locator('.bubble').first()).toContainText('嗯，还在我这儿。');
    await expect(row.locator('.character-aside p').first()).toContainText('票背那行字');
    await row.locator('.character-aside summary').first().click();
    await expect(row.locator('.character-aside p').first()).toBeHidden();
    await page.getByRole('button', { name: '定向重抽' }).click();
    await page.getByRole('button', { name: '推进剧情' }).click();
    await expect(row).toContainText('新的回应');
    await expect(row.locator('.character-aside')).toHaveCount(0);
    await page.getByLabel('上一版回复').click();
    await expect(row.locator('.character-aside')).toHaveCount(2);
    await page.reload();
    await configureDummyProvider(page);
    await expect(row.locator('.character-aside')).toHaveCount(2);
    await page.getByRole('button', { name: '折叠左栏' }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: '知道了' }).last().click();
    await page.getByRole('button', { name: '定向重抽' }).click();
    await expect(page.getByRole('button', { name: '心声更自然' })).toBeVisible();
    await page.getByRole('button', { name: '只写对白和动作' }).click();
    await expect(row.locator('.bubble').first()).toContainText('还在。');
    await expect(row.locator('.character-aside')).toHaveCount(0);
    await page.getByLabel('上一版回复').click();
    await page.getByLabel('上一版回复').click();
    await expect(row.locator('.character-aside')).toHaveCount(2);
    const request = page.waitForRequest(
      (r) => r.method() === 'POST' && r.postData()?.includes('我在站台等你') === true,
    );
    await draft.fill('我在站台等你。');
    await send.click();
    const messages = JSON.stringify((await request).postDataJSON().messages);
    expect(messages).toContain('明天带给你');
    expect(messages).not.toContain('票背那行字');
    expect(messages).not.toContain('先写一行 `意图');
  } finally {
    await context.close();
  }
});
