# 文档总览

本目录记录当前双模式实现、冻结规格、迁移方法和可重复验收证据。

## 当前实现

- [当前架构](CURRENT_ARCHITECTURE.md)：运行时组件、数据流、信任边界和已知技术债。
- [开发与数据重建指南](DEVELOPMENT.md)：环境、命令、测试、MySQL 和 Git 操作。
- [双模式产品规格](RA2_YR_MODE_SPEC.md)：冻结术语、行为、API、状态和验收口径。
- [双模式开发计划](RA2_YR_MODE_SPLIT_PLAN.md)：七步依赖顺序、完成标准和提交拆分。
- [Antigravity 双模式前端提示词](ANTIGRAVITY_FRONTEND_PROMPT.md)：第 5 步采用的模板、实现边界和任务书。
- [MySQL 双模式迁移说明](MYSQL_GAME_MODE_MIGRATION.md)：迁移 008、历史数据策略和正式执行门禁。
- [全链路验收报告](ACCEPTANCE_REPORT.md)：环境、命令、结果、内容计数和已知风险。

## 文档维护规则

- “当前实现”文档只描述当前分支中可以用命令重新验证的能力。
- “计划”文档必须标注状态、目标分支、不在范围内的事项和验收证据。
- 命令、文件名或数据库迁移变化时，在同一提交内更新对应文档。
- 真实 `rules.ini`、`rulesmd.ini`、生成数据和数据库备份不得加入文档附件或 Git 历史。
