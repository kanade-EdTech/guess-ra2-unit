# MySQL 双模式迁移说明

适用迁移：`database/migrations/008_game_modes.sql`。本迁移把可发布内容、每日题目和统计显式分为 `ra2`（原版）与 `yr`（尤里的复仇）。

## 迁移前的原则

- 先创建并校验正式库备份；不要用历史备份覆盖正式库来“测试”。
- 先在隔离的临时 MySQL 库按顺序执行 `001` 到 `008`，再运行 `database/tests/002_game_mode_contracts.sql`。
- 不要修改已提交的 `001`–`007` 迁移，也不要向正式库手动补写 `schema_migrations`。

## 历史数据策略

`008` **不会**把既有 `classic`、混合 `content_versions`、`daily_puzzles` 或 `daily_aggregates` 自动判为原版或尤复：

- 旧记录的 `game_mode` 保持 `NULL`，仍可审计，但不出现在新运行时模式视图中。
- `daily_puzzles.mode = 'classic'` 被保留为历史兼容列；新代码只读写 `game_mode`。
- 旧聚合记录的 `game_mode = NULL` 不应再更新；如需继续统计，创建模式明确的新每日题目和新聚合行。
- 若一份旧内容版本同时含 `rules.ini` 与 `rulesmd.ini`，不能直接“改成”某个模式。分别重新导入为两个新的内容版本，并在创建时显式填写 `game_mode`。

这避免了把无法证明来源的旧数据伪造成任一模式的数据。

## 新发布模型

每个新内容版本只属于一个模式：

| 模式键 | 规则来源 | INI edition |
|---|---|---|
| `ra2` | `rules.ini` | `ra2` |
| `yr` | `rulesmd.ini` | `yuris-revenge` |

导入时创建 `content_versions` 必须提供 `game_mode`；插入 rules 源文件时数据库会核对文件名和 edition。发布人必须通过新的过程完成验证和激活：

```sql
CALL sp_validate_game_mode_content_version(
  'ra2', <content_version_id>,
  '<parser-version>', '<converter-version>', '<64-char-sha256>',
  '<reviewer>', '<reason>'
);

CALL sp_activate_game_mode_content_version(
  'ra2', <content_version_id>, '<releaser>', '<reason>'
);
```

尤复发布把第一个参数改为 `yr`。两个模式有各自的活动发布指针；一次原版发布不会替换尤复发布。

## 题目与统计不变量

- `(puzzle_date, game_mode, content_version_id)` 唯一。
- 题目的 `game_mode` 必须等于内容版本的 `game_mode`；答案单位又必须属于该内容版本。
- 插入每日题目前，数据库同时核对该模式的活动发布、已发布状态、规则版本和已批准答案资格。
- 聚合记录带自己的 `game_mode`，并以复合外键绑定到同模式每日题目。

因此同一天可以分别有一条原版题和一条尤复题；重复发布或拿尤复单位作原版答案都会失败。

## 正式执行顺序

1. 从项目根目录确认当前备份文件与 SHA-256；建议名称含执行前时间戳。
2. 推荐从项目根目录运行 `powershell -ExecutionPolicy Bypass -File scripts/database/validate-schema.ps1`。它启动独立的临时 MySQL 实例，按顺序验证旧发布模型、迁移 `008` 和双模式契约；确认输出以 `MySQL schema/import/release/game-mode contracts: OK` 结束。
3. 在正式库执行 `SOURCE F:/VS_Code_Project/guess-ra2-unit/database/migrations/008_game_modes.sql;`。
4. 执行 `database/queries/validate_content.sql`；新模式相关的查询应为空集。
5. 以管理员身份重新执行 `database/security/least_privilege.sql`，让运行时角色只获得模式视图权限。
6. 分别重新导入、审核、验证和激活新的 RA2 与 YR 内容版本；不要复用未分类的历史混合版本。

第 3 步会改变正式数据库结构，只应在备份成功且临时库契约测试通过后执行。
