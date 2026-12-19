# RelayAB 项目规则

## 用量统计同步（硬性要求）

- 凡是改动用量统计界面（`src/components/usage/UsageReportView.tsx`、`UsageHeroPanel.tsx`、`UsageHeatmap.tsx`、`UsageBarChart.tsx` 的样式/结构/数据口径，或 `/dashboard`、`/admin/usage` 的用量区块），**必须同步应用到套餐界面**（`/dashboard/plans` 的套餐卡片用量统计）。
- 三处统一通过 `UsageReportView` 渲染，套餐卡片使用其 `compact` + `embedded` 变体；不要再在页面里手写一套用量布局。
- `tests/unit/user-ui-consistency.test.ts` 覆盖了这条同步约束，改动后要确保用例仍通过。

## 验证与交付

- 改动后跑 `npm run type-check`、`npm test`、`npm run build`。
- commit 后 push 到 `server` 分支（触发 GitHub Actions → Dokku），并用 `/healthz` 核对线上 `revision` 与推送 commit 一致。
- 禁止在组件里硬编码调色板颜色（使用主题 token）；不要写死本机绝对路径、端口、凭据。
