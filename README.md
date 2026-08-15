# guess-ra2-unit

一个以《红色警戒 2 / 尤里的复仇》单位属性为线索的网页猜谜项目。玩家通过阵营、单位性质、运载量、炮台、射程、DPS、科技等级、占地面积、可控制性和造价等提示缩小答案范围；连续猜错两次后解锁武器名称提示。

> 本项目是非官方粉丝项目，与 Electronic Arts、Westwood Studios 无隶属或授权关系。仓库不分发原游戏素材或原始 INI 文件。

## 当前状态

当前开发版本 `0.5.0-preview` 已具备可运行的原版 / 尤复双模式内部预览：

- 从本机 `rules.ini`、`rulesmd.ini` 无损解析并保留原始行与诊断信息。
- 推导十一项游戏字段，生成候选、审核记录和 MySQL 导入 SQL。
- 首次进入选择“原版”或“尤里的复仇”，两个模式的题库、历史、次数和提示完全隔离。
- 原版只使用 `rules.ini`，尤复只使用 `rulesmd.ini`；快照不再暴露旧混合题库字段。
- 提供当前模式内的中文名、英文名、别名和 INI 内部 ID 搜索。
- 支持数值及科技等级的高低提示，两次错误后显示武器情报。
- 排除平民、动物和平民车辆，保留工程师可占领的中立建筑。
- API 强制要求显式模式并拒绝跨模式单位；MySQL 迁移 `008` 同样约束发布、每日题目和统计模式。

当前真实规则构建结果为：原版 94 个可搜索单位、1 个阻塞对象；尤复 125 个可搜索单位、2 个阻塞对象。预览答案仅用于内部验收，正式发布仍受人工审核门禁约束。

## 开发环境

- Windows 10/11 或其他可运行 Node.js 的系统
- Node.js 22 或更高版本
- MySQL Community Server 8.0（仅数据库开发与验证需要）
- Git / GitHub Desktop（任选其一）
- Navicat（可选，仅用于人工复核数据库）

项目当前没有第三方 npm 运行依赖。

## 快速启动

仓库不会提交生成后的题库，因此首次运行前需要在本机准备真实 INI 并构建预览数据。

```powershell
node scripts/content/parse-westwood-ini.mjs `
  --encoding windows-1252 `
  --out content/staging/raw-rules.json `
  rules.ini rulesmd.ini

npm run build:preview-content
npm start
```

浏览器访问：

```text
http://127.0.0.1:4173
```

如果已经保留了 `content/staging/raw-rules.json` 和审核产物，只需执行最后两个命令。

## 常用命令

```powershell
# 生成网页预览题库
npm run build:preview-content

# 启动只监听本机的预览服务
npm start

# 运行语法、内容、网页/领域/API、隔离 MySQL 和发布边界完整验收
npm test

# 在上述基础上，把真实 INI 连续两次导入隔离 MySQL 验证幂等
npm run test:full

# 只运行网页、领域与 API 测试
npm run test:app
```

完整的内容管线、MySQL 和测试说明见[开发与数据重建指南](Docs/DEVELOPMENT.md)。

## 目录结构

```text
apps/preview/         内部预览网页和本地 HTTP 服务
database/             MySQL 迁移、种子、校验、权限和契约测试
packages/domain/      搜索、属性比较和版本单位合并逻辑
scripts/content/      INI 解析、字段推导、审核和题库构建脚本
scripts/database/     隔离 MySQL 验证脚本
tests/                网页/领域测试及合成 INI 固件
Docs/                 产品、架构、开发和实施计划文档
```

以下内容只保存在本机，并由 `.gitignore` 排除：

```text
rules.ini
rulesmd.ini
content/staging/
local-data/backups/
apps/preview/data/
.tmp/
```

## 文档索引

- [文档总览](Docs/README.md)
- [当前架构](Docs/CURRENT_ARCHITECTURE.md)
- [开发与数据重建指南](Docs/DEVELOPMENT.md)
- [原版 / 尤复双模式产品规格](Docs/RA2_YR_MODE_SPEC.md)
- [原版 / 尤复双模式开发计划](Docs/RA2_YR_MODE_SPLIT_PLAN.md)
- [Antigravity 双模式前端提示词](Docs/ANTIGRAVITY_FRONTEND_PROMPT.md)
- [MySQL 双模式迁移说明](Docs/MYSQL_GAME_MODE_MIGRATION.md)
- [双模式全链路验收报告](Docs/ACCEPTANCE_REPORT.md)

## 提交约定

- 功能分支从最新 `main` 创建，使用 `codex/` 前缀。
- 一个提交只完成一个可验证目标；不要用 Stash 长期保存大批未提交源码。
- 提交前运行相关测试，并检查真实 INI、生成 SQL 和数据库备份没有进入 Changes。
- 数据库迁移一经用于正式库，不修改旧迁移；使用新的连续编号迁移演进结构。

## 许可证

代码许可证见 [LICENSE](LICENSE)。原游戏规则文件、名称、图像、音频和其他素材的权利归各自权利人所有。
