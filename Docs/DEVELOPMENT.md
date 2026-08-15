# 开发与数据重建指南

> 文档版本：v1.1  
> 更新日期：2026-08-15

## 1. 环境准备

必需环境为 Node.js 22+ 和 Git。数据库开发额外需要 MySQL Community Server 8.0；Navicat 仅用于可选的人工复核。

```powershell
node --version
npm --version

$ra2MySqlDir = "D:\Tools\MySQL\Server8.0"
Test-Path "$ra2MySqlDir\bin\mysql.exe"
Test-Path "$ra2MySqlDir\bin\mysqldump.exe"
Get-Service MySQL80
```

## 2. 本地数据规则

将真实规则文件放在仓库根目录：

```text
rules.ini
rulesmd.ini
```

这些文件和所有中间产物已被 `.gitignore` 排除。不要使用 `git add -f` 强制提交。

## 3. 无损解析

```powershell
node scripts/content/parse-westwood-ini.mjs `
  --encoding windows-1252 `
  --out content/staging/raw-rules.json `
  rules.ini rulesmd.ini
```

输出保留源文件哈希、字节数、编码、原始行与换行符、节/属性顺序、原始值、规范值、注释和结构化诊断。

```powershell
node scripts/content/analyze-rules-coverage.mjs content/staging/raw-rules.json
node scripts/content/test-real-rules-v2.mjs
```

## 4. 候选与字段推导

```powershell
node scripts/content/raw-json-to-sql.mjs `
  --input content/staging/raw-rules.json `
  --out content/staging/import-raw-rules.sql `
  --version ra2yr-raw-1 `
  --ruleset 1

node scripts/content/candidate-json-to-sql.mjs `
  --input content/staging/raw-rules.json `
  --out content/staging/import-candidates.sql `
  --report content/staging/candidate-report.json `
  --version ra2yr-raw-1

node scripts/content/derive-candidate-fields.mjs `
  --input content/staging/raw-rules.json `
  --out content/staging/import-mobile-fields.sql `
  --report content/staging/yuri-mobile-review.json `
  --version ra2yr-rules-20260812
```

所有生成 SQL 在执行前都应检查数据库名、版本键、源文件哈希和事务边界。

## 5. 构建并启动预览

```powershell
npm run build:preview-content
npm start
```

默认地址为 `http://127.0.0.1:4173`。

常见错误：

- `raw-rules.json` 不存在：先执行无损解析。
- 审核报告不存在：重新执行字段推导/审核生成步骤，或恢复本机 `content/staging`。
- `preview-units.json` 不存在：执行 `npm run build:preview-content`。
- 端口被占用：执行 `$env:PORT=4174; npm start`。

## 6. 测试

统一验收入口：

```powershell
npm test
```

该命令依次完成：全部 `.mjs` 语法检查、内容管线测试、真实 INI 无损重建（本机不存在时明确跳过）、双模式快照确定性构建、网页/领域/API 测试、隔离 MySQL 迁移 `001`–`008`、数据库契约测试、权限检查、Git 空白错误与本地素材提交边界检查。

最高级别真实数据验收：

```powershell
npm run test:full
```

它会额外把本机 `rules.ini`、`rulesmd.ini` 连续两次导入端口 `33307` 的一次性 MySQL 实例，验证真实导入幂等性。临时数据库只写入 `.tmp/mysql-schema-*`，正常结束后自动关闭并删除。

可按层运行：

```powershell
npm run test:app
npm run test:content
npm run test:database
```

提交前最低验收：

- 所有 `.mjs` 通过语法检查。
- `npm test` 输出 `FULL_ACCEPTANCE_OK`。
- 发布前在真实 INI 存在的机器上运行 `npm run test:full`。
- 快照构建成功，代表性中文、英文和内部 ID 搜索通过。
- `git status --ignored` 确认真实 INI、生成数据和备份处于忽略状态。

## 7. MySQL 迁移

迁移按 `001_initial_schema.sql` 到 `008_game_modes.sql` 的编号顺序执行。在 MySQL Monitor 中使用：

```sql
SOURCE F:/VS_Code_Project/guess-ra2-unit/database/migrations/001_initial_schema.sql;
```

依次替换编号，执行后检查：

```sql
SELECT version, description
FROM guess_ra2_unit.schema_migrations
ORDER BY version;
```

正式库执行新迁移前：

1. 使用 `mysqldump --single-transaction` 创建备份。
2. 记录备份文件大小和 SHA-256。
3. 先在独立测试库执行相同迁移和校验 SQL。
4. 正式执行后复核迁移表、质量视图和关键计数。
5. 不在失败后手工跳过中间编号。

迁移 008 的历史数据策略、发布过程和正式库操作顺序见 [MySQL 双模式迁移说明](MYSQL_GAME_MODE_MIGRATION.md)。正式库迁移不属于自动测试范围，必须单独备份并由操作者确认。

## 8. Navicat 复核

- 查询窗口连接应为 `127.0.0.1`，数据库应为 `guess_ra2_unit`。
- SQL 在 Navicat 查询窗口执行，不要直接粘贴到 PowerShell 提示符。
- 人工审核查询只读；写入审核决定前保存查询与候选 ID。
- 展开 JSON 单元格完整内容，不依据表格中的截断文本做判断。
- `approve` 必须保留审核人、审核时间、证据和最终 JSON 值。

## 9. Git 工作流

```text
main → codex/<feature-name> → Pull Request → review → merge
```

- 创建功能分支前先拉取最新 `main`。
- 切换分支若需携带当前改动，选择 **Bring my changes**。
- 不选择会覆盖现有 Stash 的选项。
- PR 合并后切回 `main`，Fetch/Pull 后再开始下一分支。
- 恢复工作区或备份目录确认无用前不要删除。

## 10. 故障恢复

如果 Stash 导致文件看似消失：

1. 停止继续 Stash、Discard 或 Reset。
2. 用 `git status`、`git stash list`、`git reflog` 和 `git fsck` 做只读检查。
3. 找到恢复提交后，在独立 worktree 中打开，不直接覆盖主工作区。
4. 校验文件数量与哈希后再复制回项目。
5. 恢复完成后立即创建分支、运行测试并提交。

数据库恢复与 Git 文件恢复是两件独立操作；不要用 Git 命令替代 MySQL 备份恢复。
