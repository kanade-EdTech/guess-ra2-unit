# Antigravity 双模式前端提示词

> 文档版本：v1.0  
> 适用步骤：原版 / 尤复双模式开发计划第 5 步  
> 负责人：antigravity  
> 状态：Implemented and verified  
> 制定日期：2026-08-15

## 1. 已选模板

在 Antigravity 创建或导入任务时使用以下选择：

| 选项 | 选定值 | 原因 |
|---|---|---|
| 工程模板 | **Existing codebase / Blank Web App** | 必须在现有仓库内修改，不重新生成项目 |
| 技术模板 | **Vanilla JavaScript** | 当前前端是原生 HTML、CSS、ES Modules，不增加框架和构建链 |
| 页面模板 | **Responsive Dashboard / Web App** | 页面主体是模式选择、搜索控制台和多次猜测记录，不是营销落地页 |
| 视觉模板 | **RA2 Tactical Intelligence Console** | 延续现有雷达、情报终端和深色战术界面 |

如果 Antigravity 只能选择一个模板，优先选择 **Existing codebase / Blank Web App**；如果没有该选项，则选择 **Vanilla JavaScript**。不要选择 React、Next.js、Vue、Tailwind、电商、博客或 Landing Page 模板。

## 2. 可直接复制给 Antigravity 的主提示词

你正在修改一个现有项目 `guess-ra2-unit` 的第 5 步前端。请先阅读以下文件，再开始编码：

- `Docs/RA2_YR_MODE_SPEC.md`
- `Docs/RA2_YR_MODE_SPLIT_PLAN.md`
- `apps/preview/public/index.html`
- `apps/preview/public/styles.css`
- `apps/preview/public/app.js`
- `packages/domain/game-modes.mjs`
- `packages/domain/search.mjs`
- `apps/preview/server-app.mjs`

### 任务目标

把当前单题库预览页改造成可以选择并切换“原版”和“尤里的复仇”的双模式猜单位网页。两个模式必须拥有完全隔离的候选列表、猜测历史、错误次数、武器提示和完成状态。

必须直接修改现有 Vanilla JavaScript 前端，不要新建另一套应用，不要引入 React、Vue、Next.js、Tailwind、npm UI 库、CDN 字体或外部素材。

### 视觉与布局模板

使用“RA2 战术情报终端 / Responsive Dashboard”模板：

- 保留当前深色战术控制台、绿色雷达和情报面板语言。
- 页面信息层级为：顶部品牌栏 → 模式选择区 → 今日任务 → 搜索与提交 → 武器提示 → 猜测历史。
- 模式选择区使用两个并列的大型选择卡或分段按钮：
  - 原版 / Red Alert 2
  - 尤里的复仇 / Yuri's Revenge
- 选中模式必须同时用文字、选中图标或边框表达，不能只依赖颜色。
- 原版可使用军绿色与暖红色点缀；尤复可使用军绿色与克制的紫色点缀。属性反馈仍固定为绿色命中、黄色部分命中、灰色未命中，不能因模式改变含义。
- 猜测记录参考 Loldle/Teyvatdle 的紧凑属性卡思路：每次猜测一张卡，十项属性清楚排列；桌面优先横向信息密度，手机改成两列或可读的紧凑网格。
- 不复制原神、英雄联盟或红警原游戏图片、图标、字体、音频和商标素材；只使用 CSS、文字和简单几何装饰。
- 桌面宽度约 1180px，必须同时适配约 390px 手机宽度。
- 支持 `prefers-reduced-motion`，焦点轮廓必须清晰。

### 首次进入和模式选择

- 当前没有有效模式时，先显示模式选择界面，不自动选择原版或尤复。
- URL 中合法的 `?mode=ra2` 或 `?mode=yr` 优先恢复对应模式。所有内部逻辑、状态和 API 请求必须严格使用小写 `ra2` 和 `yr`。
- URL 中出现非法模式时，显示可理解的错误并要求重新选择，不能回退到任意模式。
- URL 没有模式时，可以恢复本地保存的最后有效模式；首次使用且本地也没有有效模式时必须让玩家选择。
- 选择模式后更新 URL，推荐使用 History API（如 `history.replaceState`），刷新后仍能恢复并且避免制造过多的历史记录。
- 切换模式时显示一个可键盘操作的确认对话框，明确说明“当前进度会保存，并切换到另一模式”；提供“继续切换”和“取消”。
- 切换后立刻恢复目标模式自己的历史、次数、提示和完成状态。

### API 契约

获取当前模式题目：

```http
GET /api/preview/puzzle?mode=ra2
GET /api/preview/puzzle?mode=yr
```

提交猜测：

```http
POST /api/preview/guess
Content-Type: application/json

{
  "mode": "ra2",
  "unitId": "shk",
  "incorrectGuessCount": 0
}
```

`incorrectGuessCount` 只用于当前本地预览兼容。不要向服务端发送答案、单位属性或已解锁提示。

处理以下错误码并显示简短中文信息：

- `invalid_mode`：模式无效，请重新选择。
- `invalid_request`：请求参数无效，请刷新后重试。
- `unit_not_found`：该单位不属于当前模式，请重新搜索。
- `content_unavailable`：当前模式内容暂不可用。
- `internal_error`：服务暂时不可用，请稍后重试。

不要显示服务端堆栈、路径或原始异常消息。

### 搜索和猜测

- 从 `/search.js` 导入并使用 `searchModeUnits(activeMode, units, query, 12)`，不要继续调用旧的 `searchUnits`。
- 搜索范围只能是当前 API 响应的 `units`。
- 保持中文名、英文名、别名和 INI 内部 ID 搜索。
- 原版和尤复均应能通过“磁暴步兵”“Tesla Trooper”和 `SHK` 找到对应单位。
- 原版搜索 `VIRUS` 必须无结果；尤复搜索 `VIRUS` 应能找到病毒狙击手。
- 模式内名称不显示“（原版）”或“（尤复）”后缀；当前模式由页面模式标识表达。
- 保持上下方向提示：运载量、射程、DPS、科技等级和造价。
- 连续两次错误后显示服务端返回的主武器和部署后武器提示。

### 双模式本地状态

使用明确命名且互不覆盖的本地存储键：

```text
guess-ra2-unit:preview:v1:selected-mode
guess-ra2-unit:preview:v1:state:ra2
guess-ra2-unit:preview:v1:state:yr
```

如果检测到旧的无模式状态键（如 `guess-ra2-unit:preview:v1:state`），可以安全地将其忽略或删除。每个模式至少独立保存：

- `contentVersion`
- 猜测历史及服务端返回的反馈
- `attempts`
- `incorrectGuessCount`
- `solved`
- 已解锁武器提示
- 完成时间（完成后存在）

载入模式内容后比较保存的 `contentVersion`。如果内容版本已经变化，只重置该模式的旧局，不影响另一个模式。读取本地存储时必须容忍 JSON 损坏、字段缺失和旧版本结构，失败时安全地初始化该模式空状态。

建议把状态管理和持久化逻辑提取到 `apps/preview/public/ui-state.mjs`，并确保该文件不包含任何 DOM 操作（保持纯粹的数据逻辑），以便补充 Node 单元测试。DOM 事件绑定和渲染仍留在 `app.js`。

### 安全渲染要求

- 移除现有 `app.js` 中所有用于渲染单位名、字段值和武器名的 `innerHTML`。
- 所有来自 INI、API、本地存储或玩家输入的文本都使用 `textContent`、`createTextNode` 或显式创建 DOM 节点。
- 可以对完全固定、没有动态数据的模板使用静态 HTML，但动态字段不得拼接为 HTML 字符串。
- 不使用 `eval`、`Function`、内联事件处理器或远程脚本。

### 键盘和无障碍

- 模式控件推荐使用视觉隐蔽的原生单选按钮（`<input type="radio">` 配合 `<label>`）以免费获得无障碍和键盘支持；若完全自定义，则必须正确实现 `radiogroup`、`radio`、`aria-checked` 和方向键行为。
- 模式确认对话框打开后移动焦点，关闭后将焦点还给触发控件；支持 Escape 取消。
- 搜索框保留 combobox/listbox 语义，支持上下方向键、Enter 选择、Escape 关闭，并用 `aria-activedescendant` 标识当前结果。
- 状态、加载、错误和完成信息通过适当的 `aria-live` 区域播报。
- 所有可点击控件必须可键盘操作，触摸目标不小于约 44px。
- 颜色对比满足 WCAG AA 的常规文本要求。

### 允许修改的范围

主要修改：

- `apps/preview/public/index.html`
- `apps/preview/public/styles.css`
- `apps/preview/public/app.js`

允许按需新增：

- `apps/preview/public/ui-state.mjs`
- 对应的 `tests/app/*.test.mjs`

不要修改：

- `apps/preview/server.mjs`
- `apps/preview/server-app.mjs`
- `packages/domain/`
- `scripts/content/`
- `database/`
- `rules.ini`、`rulesmd.ini`
- `apps/preview/data/preview-units.json`

如果现有 API 无法满足任务，停止并报告具体契约缺口，不要自行放宽模式校验或恢复混合题库。

### 验收标准

完成前必须逐项验证：

1. 首次无模式时出现选择界面，不自动进入任一模式。
2. 原版载入 94 个候选，尤复载入 125 个候选。
3. 两个模式均能通过中文、英文和 `SHK` 搜索磁暴步兵。
4. 原版无法搜索或提交 `VIRUS`，尤复可以搜索。
5. 原版猜一次后切换尤复，再切回原版，原版历史和次数保持不变。
6. 两个模式的错误次数和武器提示互不覆盖。
7. 内容版本变化时只清理对应模式的旧状态。
8. 刷新页面能够恢复有效模式和当前局。
9. 键盘可以完成模式选择、确认切换、搜索结果选择和提交。
10. 页面在约 390px 和 1440px 宽度下没有横向溢出或遮挡。
11. 动态内容渲染不再使用 `innerHTML`。
12. `npm test` 全部通过，并为新增纯状态逻辑补充自动化测试。

完成后请输出：

- 修改文件清单和每个文件的用途。
- 本地状态结构和模式切换流程说明。
- 执行过的测试命令及结果。
- 390px 手机和 1440px 桌面各一张截图或明确的人工验收说明。
- 尚未解决的问题；如果没有，明确写“无阻塞项”。

## 3. 交付边界

Antigravity 本轮只完成第 5 步前端，不负责 MySQL 迁移、每日题目持久化、内容审核、图片素材或部署。完成后由本项目继续执行自动化测试和代码审查，再决定是否进入第 6 步。
