# RelayAB 项目规则

## 用量统计同步（硬性要求）

- 凡是改动用量统计界面（`src/components/usage/UsageReportView.tsx`、`UsageHeroPanel.tsx`、`UsageHeatmap.tsx`、`UsageBarChart.tsx` 的样式/结构/数据口径，或 `/dashboard`、`/admin/usage` 的用量区块），**必须同步应用到套餐界面**（`/dashboard/plans` 的套餐卡片用量统计）。
- 三处统一通过 `UsageReportView` 渲染，套餐卡片使用其 `compact` + `embedded` 变体；不要再在页面里手写一套用量布局。
- `tests/unit/user-ui-consistency.test.ts` 覆盖了这条同步约束，改动后要确保用例仍通过。

## 验证与交付

- 改动后跑 `npm run type-check`、`npm test`、`npm run build`。
- commit 后 push 到 `server` 分支（触发 GitHub Actions → Dokku），并用 `/healthz` 核对线上 `revision` 与推送 commit 一致。
- 禁止在组件里硬编码调色板颜色（使用主题 token）；不要写死本机绝对路径、端口、凭据。

## 前后端接口与前端结构

- 内部应用 API（`/api/auth`、`/api/me`、`/api/admin`、`/api/assistant`、`/api/probes`）统一使用 `src/lib/http/api.ts` 的信封：成功 `{ ok: true, data }`，失败 `{ ok: false, error: { code, message, fieldErrors? } }`；新路由使用 `defineRoute` / `ok` / `fail`，鉴权用 `auth: "public" | "user" | "admin"`。
- 外部网关路由 `/api/v1/**`、`/api/anthropic/**`、`/api/v1beta/**` 的请求/响应协议不随内部接口调整。
- 共享请求/响应 Zod 契约放 `src/lib/api/contracts/`，前端通过 `src/lib/client/api.ts` 的 `apiFetch` 与 `src/features/*/api.ts` 调用内部 API，不在组件里手写 `/api/...` 路径与响应解析。
- 页面级组合件在 `src/components/shared/`（`PageHeader`、`DataTable`、`FormField`、`ConfirmDialog`、`DrawerForm` 等）；导航唯一来源是 `src/lib/navigation.ts`。
- 管理台规范路由：`/admin/accounts/{users,groups,keys}` 与 `/admin/providers{,/media,/search,/other,/plans}`；旧地址由 `next.config.mjs` 重定向。
