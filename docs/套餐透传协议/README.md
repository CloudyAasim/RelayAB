# 套餐透传协议（订阅账号 · protocolVersion 1）

> 把 MiniMax Token Plan / M Plan 这类**订阅账号**接进中转站：客户端以为自己连的还是厂商，
> 实际请求先被本机一个极简 MITM 代理改道到云端网关，由网关用官方 Key 完成认证，
> 再把厂商的响应**原样**送回去。
>
> 云端网关在 RelayAB 里的位置：客户端入口就是站点根地址下的 `/v1`（**由套餐密钥决定走哪个套餐**，
> URL 里不带套餐标识；**由请求的 Host 决定走这个套餐的哪个上游**，见 §4），
> 用户侧页面 `/dashboard/plans`，管理侧 `/admin/plans`。
>
> **本仓库只实现「云端聚合网关」这一侧。** 下面第 5 章描述的本地代理是客户端机器上的独立程序，
> 不在本仓库范围内——那一章写的是它对网关的契约，不是本仓库的代码。

**本协议只有一个版本（`protocolVersion 1`）。** 没有厂商专用分支、没有按机型分叉。

---

## 0. 本版相对 1.1 的修正

原文（`MiniMax Code网关透传协议.txt` v1.1）的骨架是对的，以下几处与已核实的事实或本站的
实际行为不符，本版已就地改正。**改动全部标注了理由**，没有为了好看而改措辞的地方保持原样。

| # | 位置 | 1.1 的写法 | 本版 |
|---|---|---|---|
| 1 | 全篇域名 | 通篇以 `api.minimax.cn` 为主，把 `minimaxi` 当成另一种拼写 | 官方文档现在给的大陆域名是 `api.minimaxi.com`；`api.minimax.cn` 仍在应答但已不在文档里，只能当旧别名兜底。两者都列，优先文档里的那个 |
| 2 | 本地 MITM 白名单 | 只列 `*.minimax.cn` 与 `*.minimax.io` 四台 | 补上 `agent.minimaxi.com`：大陆侧的 Code 网关就在这个域名下，漏掉等于大陆用户全部直连、改道形同没做 |
| 3 | 3.1 路径 | 「必须命中 `/anthropic/v1/messages`」，读起来像所有请求都得走 `/anthropic` | 这条只对 **Anthropic 接口**成立。本站对厂商的每一个接口都原样透传，OpenAI 接口走 `/v1/chat/completions`，语音接口走 `/v1/t2a_v2`，它们各有各的正确路径 |
| 4 | 3.5 头 | 只说别改写 `Authorization` / `Host` | 补一句：`X-Forwarded-Host` 是**本地代理写给网关**的，网关消费完必须丢掉，不能再转给厂商——否则等于把客户端的 Host 交给上游 |
| 5 | 范围 | 未区分两侧 | 明确划分：第 3 章的兼容性标准由 RelayAB 实现（第 4 章逐条对照）；第 5 章的本地代理不在本仓库 |

---

## 1. 目标与约束

### 1.1 链路

```text
MiniMax Code（客户端本机）
  → 本地极简 MITM 代理（只改 API 流量）
  → 云端聚合网关（RelayAB，持有官方 Key）
  → MiniMax TokenPlan / MPlan 上游
```

### 1.2 已经确认、不需要再论证的前提

1. 云端网关已经实现中转，问题不是「能不能中转」，而是「转得对不对」。
2. MiniMax Code 只认官方 OAuth 与 Codex OAuth，**接不进自定义 OAuth**。
3. MiniMax Code 也支持直接填官方 Key，所以 API 流量可以走 Key 方案。
4. 自定义 Provider 覆盖不了 MiniMax 的全部模型，**不能只靠 custom_provider** 绕过去。
5. 网关在云端，读不到客户端本地的 `auth.json`。
6. ~~MiniMax Code 会无条件绕过 `localhost` / `127.0.0.1` / `::1`~~
   **本版修正：此条不成立。** 实测（`RelayABridge/tests/loopback-proxy.test.ts`）把
   `HTTPS_PROXY` 指向 `http://127.0.0.1:<port>`，`undici` 的
   `EnvHttpProxyAgent` 与 `ProxyAgent` 都会正常发出 `CONNECT`，代理收到
   `api.minimax.io:443`。回环地址**可以**用。
   真正会让人误以为"被绕过"的是另一件事：**Node 内置的 `https` 模块不读
   `HTTPS_PROXY`**（它没有代理支持），用它的客户端无论指向哪里都是直连。
7. 本方案只处理 API 流量，**不碰 OAuth**。
8. 现有中转站未必满足第 3 章的兼容性标准，必须先审计；否则改道成功也只是把请求送到一个会拒绝它的地方。

### 1.3 两侧的职责边界

| 谁 | 负责 | 不负责 |
|---|---|---|
| 本地 MITM 代理 | 分流（API 域名终结 TLS、其余 TCP 直通）、改道到网关、逐块回写流式响应、日志脱敏 | 不持有 Key、不做认证决策、不解析请求体含义 |
| 云端网关（RelayAB） | 拼接上游 URL、注入官方 Key、按上游增删认证头、补齐身份头、原样回写响应 | 不改协议形态、不翻译报文、不按模型计费、不记套餐消耗 |

一句话：**本地只改「往哪儿发」，网关只改「用谁的凭据发」，两边都不改「发什么」。**

---

## 2. 为什么不碰 OAuth

- Code 的 OAuth 入口写死为官方域名，自定义 OAuth 接不进去。
- 若 MITM 了 OAuth 域名，可能破坏官方登录、设备码、令牌刷新——而这些故障用户会记在网关头上。
- 所以 OAuth / 账号域名**一律 TCP 直通**，不终结 TLS；本地代理不读、不刷、不替换任何 OAuth 令牌。

走 API 方案则只需一次改道：Code 带着官方 Key 形态的请求出门，网关换成自己持有的 Key，其余不变。

---

## 3. 云端网关的兼容性标准

这一章是中转站能不能用的判据。**改道成功不等于请求成功**：只要下面任何一条不满足，
上游照样会 401、协议错配或者流式中断。第 4 章是本仓库逐条的实现对照。

### 3.1 协议路径：Anthropic 面必须命中 `/anthropic/v1/messages`

MiniMax 对「Anthropic 兼容」判断的是**完整路径**，加个 `/anthropic` 前缀不等于落在对的端点上。

| 判定 | 路径 |
|---|---|
| 对 | `https://api.minimax.io/anthropic/v1/messages` |
| 对 | `https://api.minimaxi.com/anthropic/v1/messages` |
| 错 | `https://api.minimax.io/v1/messages` |
| 错 | `https://api.minimax.io/anthropic-compat/v1/messages` |

发到 `/v1` 时上游会把协议推断成 `chat_completions`，而它在该路径下不认 Anthropic 形态的请求，
结果是 401 或行为异常（能过认证但不回消息）。

**审计动作**：看中转站拼接上游 URL 的逻辑，确认最终 path 是 `/anthropic/v1/messages`。
如果 base URL 配的是 `https://api.minimax.io/anthropic`，那么转发时应当保留 `/v1/messages`。

**修正说明**：这条只约束 Anthropic 面。同一个 Key 还能走 OpenAI 面
（`/v1/chat/completions`）和语音面（`/v1/t2a_v2`），它们的正确路径恰恰**没有** `/anthropic`。
把「必须 `/anthropic`」推广成通则，会把这两个面发射到错误端点。

### 3.2 认证头：`Authorization: Bearer` 必须有，`x-api-key` 看路径

MiniMax 现在要求 API Key 以 `Authorization: Bearer <key>` 发送，不再依赖 `x-api-key`。
但两个上游对头的容忍度不同：

| 上游路径 | 必须发送 | 必须移除 |
|---|---|---|
| 直连 Anthropic 面（`api.minimax.*` 下的 `/anthropic`） | `Authorization: Bearer <key>` | 无强制移除 |
| Mavis Code 网关（`agent.minimax.*` 下的 `/mavis/`） | `Authorization: Bearer <key>` | **`x-api-key`** |

Mavis 网关只要看到 `x-api-key` 就返回 `401 auth failed`，**哪怕 Bearer 完全正确**。
所以这一条不是「改写」，是「删掉」。

**审计动作**：中转站是否强制设置 `Authorization: Bearer <正确的 Key>`；
目标是 Mavis 网关时是否移除了 `x-api-key`；有没有把下游客户端的 `Authorization` 意外透传上去
（后者的典型症状是 Bearer 值看着对、实际是客户端自己的中转 Key）。

### 3.3 身份头：应当保留，网关自构造请求时应当补齐

MiniMax Code 发出的请求带一组身份头，上游可能据此做路由或风控：

```text
Authorization: Bearer <token>
x-api-key: <placeholder / key>
User-Agent: MiniMaxAgent
X-Mavis-Agent-Id: main
X-Mavis-Timezone-Offset: <offset>
X-Mavis-Session-Id: <session>
```

中转站**不应主动剥离**这些头。网关自己构造请求时，至少补齐
`User-Agent: MiniMaxAgent` 与 `X-Mavis-Agent-Id: main`：

- `User-Agent` 不是 `MiniMaxAgent` 时会落到另一条路由规则上，行为不一定报错，但和 Code 自己发的不是一回事；
- 客户端已经带了自己的值就**保留客户端的**——网关填的是空位，不是覆盖。

### 3.4 流式响应：SSE 逐事件透传，不缓冲、不聚合

Anthropic 兼容流是标准 `text/event-stream`，事件类型包括 `message_start`、
`content_block_start` / `delta` / `stop`、`message_delta`、`message_stop`。网关必须：

- 以 chunked 方式逐块回写，**不等待完整响应体**再返回；
- 不修改 SSE 事件字段，尤其 `usage`——MiniMax 部分流把 `usage` 放在 `message_delta` 里，丢了客户端解析失败；
- 不把流式响应聚合成一次性 JSON。

缓冲或重写的表现是：Code 侧「无输出」「卡住」「JSON 解析错误」三选一。

### 3.5 代理层不得篡改 `Authorization` 与 `Host`

已有 401 案例里，根因多半是中间代理重写了 `Host` / `Authorization`，或者添加了重复头字段。网关必须：

- 不对 `Authorization` 做大小写归一之外的任何修改；
- 不注入重复的 `Authorization`（一个头多个值也算）；
- 修改 `Host` 时，确保上游收到的 `Host` 与目标端点匹配——用 `fetch` 一类的实现天然正确，
  因为它按 URL 生成 `Host`，而把客户端传来的 `Host` 直接转发才是错的。

**修正说明**：`X-Forwarded-Host` 是本地代理**写给网关**的（见 5.3），网关用它知道「客户端原本以为自己在连谁」。
它属于我们这一跳，不属于厂商那一跳，所以网关消费完之后**不得再转给厂商**。
同类还有 `X-Forwarded-For` / `X-Forwarded-Proto`：那描述的是客户端的来源地址，
转给厂商等于把客户端的网络位置交出去，而厂商从来不需要它。

### 3.6 兼容性自检清单

对任何中转站，逐项确认：

1. Anthropic 面的最终上游 path 是 `/anthropic/v1/messages` 形态。
2. 强制使用 `Authorization: Bearer <正确 Key>`，不依赖 `x-api-key`。
3. 上游是 `agent.minimax.*` 的 `/mavis/` 路径时，**移除了** `x-api-key`。
4. 保留或补齐 `User-Agent: MiniMaxAgent` / `X-Mavis-Agent-Id: main`。
5. SSE 逐块透传，不缓冲、不聚合、不篡改 `usage`。
6. 没有重复注入或错误改写 `Authorization`。
7. 没有把 Anthropic 面的请求发往 `/v1`。
8. 没有把 `X-Forwarded-*` 转发给厂商。

---

## 4. 本站实现对照（RelayAB）

第 3 章的每一条在代码里的落点。**不是承诺，是当前代码的实际行为**——改这两处文件时请同步改这张表。

| 条款 | 落点 | 做法 |
|---|---|---|
| 3.1 路径 | `src/lib/plans/proxy.ts` 的 `resolvePlanTarget` | 把客户端请求的路径（`/v1/...` 或 `/anthropic/...`）原样拼在套餐 `baseUrl` 的 path 后面，再校验结果没有离开套餐的 origin。厂商路径里的 `:`、点号、百分号不重新编码 |
| 3.2 必须 Bearer | 同文件的 `planRequestHeaders` | 无条件 `headers.set("Authorization", "Bearer " + 解密后的套餐 Key)`，客户端送来的任何凭据形态都先被丢掉 |
| 3.2 Mavis 移除 `x-api-key` | 同文件：`isMavisGateway()` | 目标是 `agent.minimax.*` 且 path 含 `/mavis/` 时，只在非 Mavis 目标上设置 `x-api-key` |
| 3.3 身份头 | 同文件：`isMiniMaxHost()` 分支 | 只对 MiniMax 域名生效；客户端带了就保留，没带才补 `User-Agent: MiniMaxAgent` 与 `X-Mavis-Agent-Id: main` |
| 3.4 SSE | `src/lib/plans/forward.ts` 的 `forwardToPlan` | `new Response(upstream.body, …)`：body 是上游流本身，没有读取、没有拼接，逐块往下走 |
| 3.5 不篡改头 | `proxy.ts` 的 `REQUEST_DROP` | `authorization` / `x-api-key` / `x-goog-api-key` / `cookie` / `host` / `content-length` / `x-forwarded-*` 等一律先丢弃再按规则重建；业务头（`content-type`、`anthropic-version`、`anthropic-beta` …）原样带过去 |
| 凭据不进查询串 | `resolvePlanTarget` + `CREDENTIAL_QUERY` | `?api_key=` / `?key=` 被剔除，其余查询参数原样保留，顺序不变 |
| 不越界 | `assertSafeSuffix` | 拒绝不以 `/` 开头、含 `..`（含 `%2e` / `%2f` / `%5c` 编码形态）、空段、反斜杠或 NUL 的路径；再校验最终 URL 的 origin 仍是套餐的 origin |

**与套餐无关、但在同一条路由上的三件事**（新手最容易在这里找错方向）：

- **不按模型计费。** 套餐的额度扣在厂商那边，网关这里没有第二个账本——多记一笔只会和厂商的账对不上。
  路由因此**不读 `?model=`**，也没有模型映射。
- **不设积分门槛。** 认证时 `skipQuotaCheck: true`：中转站余额为零不能把用户锁在自己已经付过钱的套餐外面。
- **厂商的错误原样返回。** 上游说 `insufficient balance`，客户端看到的就是 `insufficient balance`，
  不会被包成中转站自己的错误码。

**谁能用哪个套餐**：套餐是**按密钥**确定的，不是按 URL。

- 用户在自己的套餐页为某个套餐创建一把**套餐密钥**；只有该账号的 `allowedPlans` 里有这个套餐，
  创建才会成功。**空列表等于没有权限**——套餐是一个个发下去的，沉默不是许可。
- 请求到达网关后，认证解析出密钥对应的套餐（`ApiKey.planId`），整条请求就转给那个套餐的上游。
- 套餐密钥**不扣中转额度**：额度付在厂商那边，中转余额为零也不该把用户锁在自己已付费的套餐外面。
- 反过来，普通中转密钥**不能**走套餐；没有 `planId` 的密钥到达这里会被拒绝。

**客户端拿到的地址**（`/dashboard/plans` 页面原样给出）：

| 用途 | 形态 |
|---|---|
| 接口基址 | `https://<本站域名>/v1`，一个绑定域名一行 |

这是与旧版 1.1 最大的差别：**地址不再携带套餐身份**。
客户端填一次 `https://<域名>/v1`，换哪把套餐密钥就换哪个套餐，URL 不用改。

**一个套餐可以有多个上游，按 Host 选。** 厂商自己就把协议拆在几个主机上
（MiniMax：`agent.minimax.cn/mavis/...` 给 Code 客户端，`api.minimaxi.com` 给普通 API），
两边的密钥不能互换。本站照着这个形状做：一个套餐是一张 `host → origin` 的表，
每行把一个本站域名绑到一个厂商地址：

| 字段 | 含义 |
|---|---|
| `host` | 本站域名（只填主机名，如 `agent.example.com`）。留空是兜底行 |
| `baseUrl` | 该域名转发到的厂商地址，含厂商自己的路径前缀 |
| `probePath` | 读额度的路径，不填则用套餐级的 |

选中顺序（`src/lib/plans/types.ts` 的 `selectUpstream`）：先按 `normalizeHost(请求 Host)`
精确匹配，没有匹配就用兜底行（`host` 为空），两者都没有则 400 `invalid_path`。
选中之后路径、body、响应仍然原样透传，没有任何翻译。

- **Host 是唯一的路由信号。** nginx 的 `proxy_set_header Host $host` 把客户端拨的域名
  传进来，Next.js 在 `forwardToPlan` 开头读取它——`REQUEST_DROP` 会把 `host` 从要转发的头里
  丢掉，所以必须在建头之前读。
- **`baseUrl` / `probePath` 是主上游的镜像。** 没有 `upstreams` 的老记录、以及只改
  这两个字段的 PATCH，都靠 `mirrorPrimary` 落到兜底行上，行为与只有一个上游时完全一致。
- **额度探测没有请求 Host 可用**，所以读的是兜底行（没有兜底行则第一行）。

网关收到的路径原样拼在选中上游的 `baseUrl` 后面。例如 Anthropic 客户端在基址后接 `/v1/messages`：

| 套餐 `baseUrl` | 客户端请求 | 厂商最终收到的路径 |
|---|---|---|
| `https://api.minimax.io/anthropic` | `POST /v1/messages` | `/anthropic/v1/messages` |
| `https://api.minimax.io` | `POST /anthropic/v1/messages` | `/anthropic/v1/messages` |

所以套餐的 `baseUrl` 应当写到「厂商面」这一层为止，**不要带 `/v1`**——带了就会出现
`…/v1/v1/messages` 这种双版本路径。

**额度**：`/dashboard/plans` 直接读厂商的额度接口（MiniMax 为 `GET /v1/token_plan/remains`，
路径由套餐的 `probePath` 决定），把 5 小时窗口与周窗口的剩余比例画成进度条。
读不到可识别字段时页面显示厂商原始返回，而不是显示成 0——"没有额度"和"读不到"是两件事。

---

## 5. 本地代理的契约（不在本仓库实现）

这一章描述客户端机器上那个程序该做什么。本仓库没有它的代码，写在这里是为了让改道之后
网关收到的东西是这份协议假设的样子。

### 5.1 监听地址

- **优先监听 `127.0.0.1`。** 见 1.2 第 6 条的修正：回环地址可用，且它不需要
  用户去找本机局域网 IP——开发机的网卡列表里常混着 Hyper-V 交换机、
  VirtualBox 仅主机网卡、VPN 隧道，猜错就是一个连不上的代理地址。
- 只有当客户端确实跑在另一台机器上（或容器里）时，才监听 `0.0.0.0:PORT`
  或指定网卡，并让用户**自己填**那个局域网 IP，不要替他猜。
- 设 `HTTPS_PROXY=http://127.0.0.1:<PORT>`（同机）或
  `http://<局域网IP>:<PORT>`（跨机），并确保 `NO_PROXY` 不含该地址。

### 5.1.1 已针对 MiniMax Code 本体核实（2026-11-30）

上面那条"前提检查"已经查实了。对照本机安装的
`MiniMax Code/resources/app.asar`（Electron 应用），关键实现如下：

| 位置 | 事实 |
|---|---|
| `dist/main/modules/local-runtime/utility/proxy-fetch.js` | 读取 `https_proxy` / `HTTPS_PROXY`（小写优先），用 undici 的 `EnvHttpProxyAgent` 建 dispatcher，再包一层 `fetch` |
| `dist/main/modules/local-runtime/utility/entry.js` | 把这个 `fetch` 通过 `fetchImpl` 传进运行时；provider 层（含 Anthropic 客户端）用它发请求 |
| `proxy-env.js` 的 `withLoopbackNoProxy` | 只把 `localhost` / `127.0.0.1` / `::1` 追加到 **`NO_PROXY`（目标排除列表）** |
| `utility-process-manager.js` | 明确保留 `NODE_EXTRA_CA_CERTS`，注释称其为"supported enterprise-CA escape hatch" |

由此得到三条对本方案的硬结论：

1. **`HTTPS_PROXY` 确实生效**，且 Code 用的是 `EnvHttpProxyAgent`——正是
   会走代理的那条路径。整个改道方案成立。
2. **代理可以放在 `127.0.0.1`。** `withLoopbackNoProxy` 往 `NO_PROXY` 里加
   loopback，意思是"发往 loopback 的请求不要走代理"，跟"代理本身在
   loopback"是两回事，不冲突。
3. **绝不能把 `127.0.0.1` / `localhost` 写进 `NO_PROXY`**——那会让被测域名
   直连。反过来说，**绝不能让 API 域名出现在 `NO_PROXY` 里**，否则
   `EnvHttpProxyAgent` 会跳过代理（实测见
   `RelayABridge/tests/loopback-proxy.test.ts` 第三项）。

**这份协议早期版本写的"Code 会绕过回环地址"因此是错的**，已在本版 §1.2
第 6 条注明作废。

### 5.1.2 实测受阻：Code 拿不到代理环境变量（2026-11-30）

上面的源码分析说"代理机制存在且会用 loopback"，但**实测没能把代理变量送进
Code 的进程**。记录现场，免得后来者重走一遍。

| 启动方式 | Code 是否启动 | 是否经过代理 |
|---|---|---|
| 直接 `spawn()` / `Start-Process`，环境不变 | 否，`exit 0`，约 2 秒，日志零字节 | — |
| `spawn()` / `Start-Process`，带 `HTTPS_PROXY` | 否，同上 | — |
| `explorer.exe "…\MiniMax Code.exe"` | **是**（6 个进程，日志正常写） | **否** |
| `explorer.exe` + 调用方环境含 `HTTPS_PROXY` | 是 | **否** |

两点结论：

1. **只有经由 ShellExecute 的启动（explorer）能起来**，直接 CreateProcess 一律
   `exit 0`。这是 Code 自己的启动要求，与代理无关，但意味着"用脚本带环境变量
   拉起来"这条路走不通。
2. **explorer 拉起时不继承调用方的环境**——explorer 常驻进程有它自己的环境，
   我们设的变量到不了 Code。Code 日志里 `"proxy_mode_hint":"unknown"` 正好印证。

可行的做法只剩一个方向：**在 Code 启动之前，把代理变量写进它必然会继承的地方**
（例如通过 `setx` 写入用户环境变量，或改 Windows 的 WinINET/系统代理设置），
然后重启 explorer 让新环境生效。这两种都改变了用户机器的全局状态，属于需要
明确同意的操作，本仓库的代码不做。

**另一条更贴近设计的路**：Code 的 `proxy-env.js` 注释写明它会用
`session.resolveProxy` 读**系统代理**并注入给运行时。也就是说，如果代理被配成
Windows 系统代理（而不是环境变量），Code 启动时自己就会去读。这条路不需要改
环境变量，值得先试。

> 附：本机 Code 实际使用的 API 域名是 `agent.minimax.cn`（大陆区），
> 不是 `.com`。MITM 白名单必须包含它。

### 5.2 本地 CA 与证书

- 自签一个本地 CA。
- **只为 API 白名单域名**签发 SAN 证书，SAN 里不出现任何 OAuth / 账号域名。
- 让 Code 信任它：`NODE_EXTRA_CA_CERTS=/path/to/local-ca.pem` 或 `SSL_CERT_FILE=/path/to/local-ca.pem`。

### 5.3 CONNECT 处理

```text
收到 CONNECT host:443 后：
  if host 在 API 白名单:
      回复 200 Connection Established
      用该域名的证书与客户端建立 TLS
      解析其中的 HTTP 请求
      转发到云端网关
  else:
      直接与目标 host:443 建 TCP 连接，双向 pipe，不终结 TLS
```

### 5.4 转发到网关的要求

厂商的路径前缀属于**上游**，不属于网关。客户端原始请求是
`https://agent.minimax.cn/mavis/api/v1/llm/v1/messages`，本地代理把套餐
`baseUrl`（`https://agent.minimax.cn/mavis/api/v1/llm`）的路径前缀剥掉，
得到 `/v1/messages`，再发到**绑定这个厂商面的那个网关域名**：

```text
客户端原始  https://agent.minimax.cn/mavis/api/v1/llm/v1/messages
本地代理    https://agent.example.com/v1/messages        Host = agent.example.com
网关转发    https://agent.minimax.cn/mavis/api/v1/llm/v1/messages
```

网关按请求的 `Host` 在套餐的上游表里选行（精确匹配 → 兜底行 → 400 `invalid_path`），
把选中行的 `baseUrl` 路径前缀拼回去，原样透传。所以：

- 客户端基址永远是 `https://<网关域名>/v1`，**不带厂商前缀** —— 网关只重写
  `/v1`、`/anthropic`、`/v1beta` 三个前缀，带前缀的地址在网关就 404。
- 本地代理配置的 `gatewayOrigin` 必须是**绑定到它所代理的那个厂商面**的域名，
  否则请求会落到另一行上游上。

一个套餐有多条上游时，`Host` 就是选路信号 —— 这和 MiniMax 自己把 Code 客户端
放在 `agent.minimax.cn`、普通 API 放在 `api.minimaxi.com` 是同一套做法。

必须做到：

1. 保留方法、路径、查询参数、请求体。
2. 保留 `Authorization`（由网关决定透传还是替换；本地不解析、不打印）。
3. 增加 `X-Forwarded-Host: 原始 Host`——网关据此知道客户端原本以为连的是谁。
4. `Host` 改为网关域名。
5. 流式响应逐块回写，不缓存。
6. 不压缩、不解压响应体。
7. 日志脱敏：不记 `Authorization`、请求体、响应体。

### 5.5 本地侧的检查清单（第 5 章范围）

1. 只把 API 域名加进 MITM 白名单。
2. OAuth / 账号域名走 TCP 直通，未终结 TLS。
3. 证书 SAN 只含 API 域名。
4. 监听地址与客户端所在机器一致：同机用 `127.0.0.1`，跨机才用局域网 IP。
5. `HTTPS_PROXY` 指向本地代理，`NO_PROXY` 不含本地代理 IP。
6. `NODE_EXTRA_CA_CERTS` 或 `SSL_CERT_FILE` 指向本地 CA。
7. 解密后的 API 请求转发到云端网关，方法 / 路径 / 查询 / body 一字不改。
8. 流式响应逐块回写。
9. 日志已脱敏。

---

## 6. 已验证的上游域名

下表来自仓库里的探测脚本（`scripts/configure-minimax.ts`，注释记为对照
`platform.minimax.io/docs` 核实）。**Key 只认一个区域，被拒时上游只回一个不区分地域的 401**，
所以「这台域名是不是真 API」只能靠发一次请求看它认不认。

| 区域 | 域名 | 是否仍在官方文档 |
|---|---|---|
| 国际 | `api.minimax.io` | 是 |
| 大陆 | `api.minimaxi.com` | 是 |
| 大陆旧别名 | `api.minimax.cn` | 否（仍在应答，只适合兜底） |

Code 侧还有两台网关域名，它们**不一定**在官方文档里：

- `agent.minimax.io` / `agent.minimaxi.com`——Mavis Code 网关，路径前缀 `/mavis/`；
  这是 3.2 里那个必须移除 `x-api-key` 的上游。
- 本地 MITM 白名单至少要覆盖上面全部四台：`api.minimax.io`、`api.minimaxi.com`、
  `agent.minimax.io`、`agent.minimaxi.com`，以及仍在使用旧域名的客户端会访问的 `api.minimax.cn` / `agent.minimax.cn`。

实测补充（真实套餐凭据，网关 `/healthz` revision `403848e`）：

- `agent.minimax.io` 不直接应答，任何请求都 307 到 `agent.minimaxi.com`——白名单
  两台都要有，否则跳转之后客户端就直连出去了。
- TokenPlan 凭据**没有 Mavis 权限**：`agent.minimax.cn/mavis/...` 一律 401
  `auth failed`，换 `x-api-key` 也一样。所以这个套餐的 `agent` 上游改指
  `https://api.minimax.cn/anthropic`，客户端基址仍是 `https://<网关域名>/v1`，
  只是不再经过 `/mavis/`。
- 可用模型 id 是 `MiniMax-M2.5`。`MiniMax-M2`、`MiniMax-M2.1`、`MiniMax-Text-01`
  都回 404 `(2069) The model ... is no longer available`，`abab6.5s-chat` 回 400
  unknown model。网关看不到这类错误的原因：请求体原样透传，模型名只有厂商知道对错。

---

## 7. 排查

先分清是哪一跳坏了——三跳的症状不一样，改错地方会白修一轮。

| 现象 | 多半在哪 | 怎么确认 |
|---|---|---|
| 请求根本没到网关 | 本地代理 | 网关日志里没有任何 `/v1/` 记录；检查 MITM 白名单是否漏了这台域名 |
| 到网关但 401 | 网关的 Key 或认证头 | 上游原文是 `auth failed` 时看目标是不是 `/mavis/`，`x-api-key` 是否还在；原文是 `authorized_error (1004)` 时是 Key 不对或者区域不对 |
| 到网关、200，但 Code 长时间无输出 | 流式被缓冲 | 网关侧把响应 body 直接转了出去就不会缓冲；再看本地代理有没有读完整包再回写 |
| Code 报 JSON 解析错误 | 响应被改写 | 中间有东西解析并重组了 SSE（补 `data:` 前缀、合并多行、重排字段） |
| 能过认证，但不回消息 | 路径错了 | Anthropic 面的最终 path 不是 `/anthropic/v1/messages` |
| 语音 / OpenAI 面 404 | 路径错了 | 这两面不该带 `/anthropic`，检查是不是被统一加了前缀 |
| 提示余额不足 | 上游或网关额度 | 上游原文原样可见；若余额来自中转站而不是厂商，检查是不是把套餐请求按模型计费了 |

---

## 8. 非目标

本协议**不**负责：

1. 替代或修改 MiniMax Code 的官方 OAuth。
2. 在本地读取、刷新、替换 OAuth 令牌。
3. 在本地持有厂商 Key。
4. 绕过上游风控。
5. 保证上游无法区分官方直连与中转。
6. 在网关侧为套餐做计费、计次或额度封顶（额度扣在厂商那边）。

本协议**只**负责：把客户端发往厂商 API 域名的 HTTPS 请求透明改道到云端网关，
由网关用官方 Key 完成认证并把响应原样送回去；OAuth 流量保持官方直连。

---

## 9. 安全

1. 本地 CA 私钥必须保护——泄露即可伪造任意 HTTPS。
2. 本地代理不要暴露公网，只监听受控网段。
3. MITM 白名单最小化，**只拦 API 域名**。
4. 日志脱敏：不记 `Authorization`、请求体、响应体。
5. 不要把本地代理做成通用开放代理，必须限制目标域名与来源。
6. 套餐的 Key 在网关侧加密存储；它不出现在任何日志、错误信息或客户端响应里。
7. 确认订阅与中转行为符合厂商服务条款。
