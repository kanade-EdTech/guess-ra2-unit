# 原版 / 尤复双模式全链路验收报告

> 验收日期：2026-08-15  
> 分支：`codex/split-ra2-yr-modes`  
> 基线提交：`a0e54cc`  
> 状态：第 7 步代码与本机开发环境全链路验收通过；正式库迁移不在本次自动验收范围

## 1. 验收环境

| 项目 | 版本 |
|---|---|
| Windows / PowerShell | 本机开发环境 |
| Node.js | `v22.22.3` |
| npm | `10.9.8` |
| MySQL | Community Server `8.0.46` |
| 临时 MySQL 地址 | `127.0.0.1:33307` |

正式 MySQL 服务 `127.0.0.1:3306` 未被自动验收命令连接或修改。

## 2. 完成标准与证据

| 验收项 | 结果 | 证据 |
|---|---|---|
| RA2 仅来自 `rules.ini`，YR 仅来自 `rulesmd.ini` | 通过 | schema v4 来源断言与交叉污染测试 |
| 两模式可分别搜索并完成一局 | 通过 | 应用/领域/API 63 项测试 |
| 磁暴步兵、尤里、可占领中立建筑可搜 | 通过 | `mode-domain.test.mjs`、`search.test.mjs` |
| 平民人物、动物和平民车辆排除 | 通过 | 内容资格与双模式搜索回归 |
| 缺失/未知模式和跨模式单位被拒绝 | 通过 | 领域与 API fail-closed 测试 |
| 前端模式状态互不覆盖 | 通过 | 本地状态、损坏历史和切换竞态测试 |
| 迁移 001–008 可从空库执行 | 通过 | 隔离 MySQL 契约测试 |
| 同日可发布 RA2 与 YR 两题，重复/跨模式写入失败 | 通过 | `002_game_mode_contracts.sql` |
| 真实 INI 可无损、确定性重建 | 通过 | SHA-256、行/节/属性/诊断与重建测试 |
| 真实 INI 数据库导入幂等 | 通过 | `npm run test:full` 中连续执行两次导入 |
| 真实素材、生成数据、备份和临时库不进入 Git | 通过 | `git ls-files` 发布边界检查 |

## 3. 可重复命令

普通完整验收：

```powershell
npm test
```

成功标志：

```text
FULL_ACCEPTANCE_OK
```

包含真实 INI 数据库幂等导入的最高级别验收：

```powershell
npm run test:full
```

数据库阶段成功标志：

```text
MySQL schema/import/release/game-mode contracts: OK (real rules imported twice idempotently)
FULL_ACCEPTANCE_OK (real INI included)
```

最终实测结果：普通验收与真实 INI 验收均成功；应用、领域和 API 层共 `63/63` 项通过，隔离 MySQL 完成迁移 001–008、双模式发布约束和真实 INI 双次幂等导入。

## 4. 内容结果

| 模式 | 候选/可搜索单位 | 预览答案 | 答案策略 | 阻塞对象 | 排除对象 |
|---|---:|---|---|---:|---:|
| 原版 `ra2` | 94 | `SHK` / 磁暴步兵 | `internal-preview-only` | 1 | 37 |
| 尤复 `yr` | 125 | `YURI` / 尤里复制人 | `human-approved-answer` | 2 | 56 |

原版内部预览答案不是正式人工发布批准；数据库发布门禁不会因此放宽。

## 5. 发布边界

以下内容只存在本机且处于 Git 忽略状态：

- `rules.ini`、`rulesmd.ini`
- `content/staging/`
- `apps/preview/data/`
- `local-data/backups/`
- `.tmp/`

正式数据库迁移 008、正式内容重新导入与正式发布仍需单独执行：先备份并校验 SHA-256，再由操作者明确确认。完整操作见 [MySQL 双模式迁移说明](MYSQL_GAME_MODE_MIGRATION.md)。
