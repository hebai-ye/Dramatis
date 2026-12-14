# 梦演 · 第二批请求复测

[540 组明细](mengyan-review-02.csv)　[第一批原始字段检测和世界书样本指纹](mengyan-review-01-results.json)

## 本轮能证明什么

检查导入卡实际进入模型请求的材料，以及消息、预算和模板的边界。尚未用付费服务生成对照回复，不能据此给真人感打分。CSV 中 1 代表检出或满足条件，0 代表未检出或未满足，开场在续聊时应为 0。没有对应字段时记为不适用。

|项目|结果|
|---|---|
|首轮完整开场参考|108 / 108|
|续聊不重复开场|432 / 432|
|完整初始情境|480 / 480|
|完整首组示例|480 / 480|
|保留全部示例|432 / 480，另 48 组只保留第一组|
|有历史时保留最后一条|432 / 432|
|玩家输入存在且估算在预算内|540 / 540|
|残留角色名或玩家名宏|0 / 540|

## 输入与核对方法

[PersonaHarbor](https://github.com/personaharbor/ai-character-cards) 的 PH-CHAR-001 至 008 与 [SillyTavern 的 Seraphina](https://github.com/SillyTavern/SillyTavern/blob/release/default/content/default_Seraphina.png) 各自接收四种中文输入，分别覆盖疲惫、日期纠正、拒绝拍照、简短应答。每种输入搭配 0、1、20、100、200 轮合成历史，以及三种上下文窗口。Seraphina 的描述含场景与对白，但没有独立的场景和示例字段，故这两项只统计另八张。八张卡来自同一素材库，不代表全体作者。

调用梦演的 parseCharacterCard、createInstanceFor、assemblePrompt。对完整请求文本压平空白并展开角色名和玩家名，检查原场景全文、整组对白与完整开场。轮数只表示人工构造的历史长度，每轮两条交替消息，未模拟长期模型生成、自动场记或记忆写入。8K 组实际窗口 8000，预留 1000；4096 预留 2000；32768 在 0、1 轮预留 5000，20 轮预留 7000，100 和 200 轮预留 10000。为测试夹具参数，未变更产品输出上限。

## 设计取舍

[SillyTavern 角色设计](https://docs.sillytavern.app/usage/core-concepts/characterdesign/)区分人物背景、首条消息和可随预算退出的示例。[Chub 创作指南](https://docs.chub.ai/docs/the-basics/character-creation)解释了开场的示范作用，并列出 Esther、Rory、Goldie 供参考。这三张没有纳入本轮实测。[V2 字段规范](https://github.com/malfoyslastname/character-card-spec-v2/blob/main/spec_v2.md)用于核对字段。梦演继续使用自己的统一系统规则，未启用外部系统和历史后指令。

正式对话只把开场当风格参考，试演可以点选原开场。场景、示例和开场的长度上限分别为 800、1800、1200 个 JS 字符单元。预算不足时先省略开场，再将有多个 START 分隔的示例缩为首组，仍不够时可舍弃参考。试演与正式对话均展开角色、玩家宏。旧卡可以回读保留的 Chub 原始定义；原文件与原字段均未保留的旧卡需要重新导入或补填。

## 世界书与浏览器

重新运行 Eldoria 与 Los Vamos Calling 各 18 个输入，每本分别用原文件与两份对照配置，共 108 次匹配。对照配置只用于实验，未修改作者文件、未替空键条目猜测中文名。原版 Eldoria 的递归误触和 Los Vamos 原版无键问题仍取决于配置。另测内嵌世界书的关闭状态、大小写、排序、插入位置、人物宏。浏览器使用模拟提供商，核对临时试演、导入刷新、正式首轮与续聊的出站请求。
