# 当前架构

> 文档版本：v2.0  
> 开发分支：`codex/split-ra2-yr-modes`  
> 基线提交：`a0e54cc`  
> 更新日期：2026-08-15

## 1. 系统边界

当前版本是本机优先的双模式猜单位应用。`ra2` 与 `yr` 是一等模式，不是同一混合题库上的筛选标签。

```mermaid
flowchart LR
  RA2["本机 rules.ini"] --> Parser["无损 INI 解析"]
  YR["本机 rulesmd.ini"] --> Parser
  Parser --> Derive["候选与十一字段推导"]
  Derive --> Review["审核与证据"]
  Review --> Split["严格分模式快照"]
  Split --> RA2Snap["ra2：94 个单位"]
  Split --> YRSnap["yr：125 个单位"]
  RA2Snap --> API["模式必填 API"]
  YRSnap --> API
  API --> Browser["双模式前端与独立本地状态"]
  Review --> MySQL["MySQL 001–008 / 双发布通道"]
```

真实 INI、生成快照、生成 SQL、临时数据库和备份只保存在本机并由 `.gitignore` 排除。

## 2. 主要组件

| 组件 | 路径 | 职责 |
|---|---|---|
| 双模式前端 | `apps/preview/public/` | 首次模式选择、搜索、切换确认、反馈卡、武器提示和分模式本地状态 |
| 预览服务 | `apps/preview/server-app.mjs`、`server.mjs` | 模式必填 API、严格请求校验、答案隐藏、静态文件托管 |
| 模式领域契约 | `packages/domain/game-modes.mjs`、`mode-units.mjs` | 稳定模式键、快照完整性和跨模式拒绝 |
| 搜索与比较 | `packages/domain/search.mjs`、`compare.mjs` | 只在显式模式集合中搜索、比较和完成猜测 |
| 内容管线 | `scripts/content/` | INI 解析、候选发现、字段推导、审核和双快照构建 |
| 数据库 | `database/` | 原始/候选/规范/发布层、模式发布、每日题目、统计和最小权限 |
| 验收入口 | `scripts/acceptance/run-all.mjs` | 语法、内容、应用/API、隔离 MySQL、Git 边界统一验收 |

## 3. 模式与快照契约

| 模式 | 唯一规则来源 | 内容版本 | 可搜索单位 | 阻塞 | 排除平民移动记录 |
|---|---|---|---:|---:|---:|
| `ra2` / 原版 | `rules.ini` | `ra2yr-rules-20260812:ra2` | 94 | 1 | 37 |
| `yr` / 尤复 | `rulesmd.ini` | `ra2yr-rules-20260812:yr` | 125 | 2 | 56 |

快照 schema 为 v4，顶层只保存 `modes.ra2` 与 `modes.yr`；不再提供旧的混合 `units`、`answerId` 或 `coverage`。同一内部 ID 在两种模式中是两个独立运行时对象。

## 4. 十一项字段与比较

字段为阵营、单位性质、运载量、炮台、武器、射程、DPS、科技等级、占地、控制类型和造价。阵营支持部分命中；运载量、射程、DPS、科技等级和造价支持答案更高/更低；两次错误后显示当前模式答案的主武器和部署武器。

平民人物、动物和平民车辆排除；工程师可占领中立建筑保留。未解决、重复注册或缺少唯一来源节的对象进入阻塞/诊断集合，不自动成为正式答案。

## 5. API 与前端状态

- `GET /api/preview/puzzle?mode=ra2|yr`：只返回当前模式候选的安全搜索投影，不返回答案字段。
- `POST /api/preview/guess`：要求 JSON 中显式携带 `mode` 与 `unitId`；未知模式、跨模式 ID 和不可用快照 fail closed。
- 前端按模式分别保存历史、错误次数、完成状态和提示；异步题目请求使用序列号阻止快速切换后的旧响应覆盖新模式。
- INI 派生文本通过 DOM 文本节点渲染，不拼接到 `innerHTML`。

## 6. MySQL 发布模型

迁移 `001`–`008` 必须按编号执行。迁移 008 规定一个新内容版本只属于一个明确模式；RA2 与 YR 有独立活动发布指针。

- `(puzzle_date, game_mode, content_version_id)` 唯一。
- 每日题目的内容版本、模式和答案单位由复合外键及发布触发器共同约束。
- 聚合统计携带模式并绑定同模式题目。
- 旧 `classic`/混合历史保持 `game_mode = NULL`，不会被隐式伪造成任一模式。
- 运行账号只读取模式化活动视图，不访问原始层、候选层和发布清单。

## 7. 验收与安全边界

- `npm test`：全部模块语法、内容脚本、双模式构建、63 项应用/领域/API 测试、隔离 MySQL `001–008`、权限与 Git 边界。
- `npm run test:full`：额外把真实 INI 连续两次导入隔离 MySQL，验证幂等性。
- 临时 MySQL 只监听 `127.0.0.1:33307`；脚本启动前拒绝已占用端口，不连接正式库 `3306`。
- 密码不进入命令、日志、源码或仓库。

## 8. 当前非目标与遗留风险

- 当前仍是本机内部预览，不含用户账号、跨设备同步、排行榜或正式生产部署。
- 内部预览兼容客户端提交非负错误次数；正式每日模式必须改为服务端会话状态。
- RA2 预览答案采用 `internal-preview-only` 策略；未经人工批准不得作为正式每日答案发布。
- 正式数据库尚未执行迁移 008；执行前必须另行备份并获得操作者确认。
