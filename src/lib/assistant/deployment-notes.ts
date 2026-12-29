/**
 * src/lib/assistant/deployment-notes.ts
 *
 * The deployment reference the assistant answers "how do I deploy this" from.
 *
 * It is a module rather than free-form model knowledge on purpose: the answers
 * have to match what this codebase actually does — the real env var names, the
 * real Dokku commands, the real failure modes that have bitten this deployment.
 * A model asked to recite deployment steps from memory will produce plausible
 * commands that do not exist here.
 */

interface Note {
  topic: string;
  keywords: string[];
  body: string;
}

const NOTES: Note[] = [
  {
    topic: "总览",
    keywords: ["部署", "deploy", "安装", "开始", "overview"],
    body: [
      "RelayAB 是一个自托管的 AI API 网关，对外提供 OpenAI 兼容的 /v1/*、Anthropic 兼容的 /anthropic/v1/* 与 Gemini 兼容的 /v1beta/* 接口。",
      "",
      "存储用 Node 24 内置的 node:sqlite，不需要装任何数据库服务，也没有端口和密码。",
      "整套需要配置的环境变量只有一个：RELAY_AUTH。",
      "",
      "常见部署方式有两种：",
      "  · Dokku（本项目当前的部署方式，见 topic=dokku）",
      "  · 原生 systemd + nginx（见 topic=systemd）",
    ].join("\n"),
  },
  {
    topic: "环境变量",
    keywords: ["环境变量", "env", "配置", "RELAY_AUTH", "变量"],
    body: [
      "必填（唯一一个）：",
      "  RELAY_AUTH            主密码。它同时派生出会话密钥和 AES 主密钥。",
      "                       改它等于同时废掉所有会话和所有已加密的上游密钥 —— 这是有意的。",
      "",
      "可选：",
      "  RELAY_DB_PATH         数据库路径。生产环境必须放在挂载卷上，不能放容器自身文件系统，",
      "                       否则每次重建镜像数据就没了。容器内通常写 /data/relayab.db。",
      "  RELAY_PUBLIC_URL      对外展示的公网地址（用户填进客户端的那个）。",
      "  RELAY_CONSOLE_URL     控制面板地址。不设时跟 RELAY_PUBLIC_URL 同主机。",
      "                       登录 Cookie 没有 domain 属性，是 host-only 的 —— 不要在",
      "                       API 域名上做跳到控制台的 301，跳一次等于静默登出一次。",
      "  RELAY_MASTER_KEY_HEX  显式指定 32 字节十六进制主密钥；不设则由 RELAY_AUTH 派生。",
      "  RELAY_DEFAULT_LOCALE  默认语言（zh / en）。",
      "",
      "网页搜索（后台「搜索服务商」还没有任何记录时的回退，按这个顺序取第一个）：",
      "  TAVILY_API_KEY        Tavily 官方 API。",
      "  BRAVE_SEARCH_API_KEY  Brave Search 官方 API。",
      "  SEARXNG_URL           自建的 SearXNG 实例（需要在实例里开启 JSON 输出）；",
      "  SEARXNG_API_KEY       可选，这个实例要凭据时才填。",
      "  SEARCH_CREDITS_PER_CALL  每次搜索扣多少积分（整数）。没有服务商记录时用它，",
      "                       有记录时用那条记录自己的价格。",
      "",
      "陷阱：.npmrc 里不要钉死 store-dir，换机器会直接报 ERR_PNPM_UNEXPECTED_STORE。",
    ].join("\n"),
  },
  {
    topic: "dokku",
    keywords: ["dokku", " Dokku", "部署到 dokku", "建站"],
    body: [
      "在已经装好 Dokku 的服务器上：",
      "",
      "  dokku apps:create relay-ab",
      "  dokku git:set relay-ab deploy-branch server",
      "  dokku storage:mount relay-ab /home/dokku/data/relay-ab:/data",
      "  dokku domains:set relay-ab api.example.com platform.example.com agent.example.com",
      "  dokku config:set relay-ab RELAY_AUTH=... RELAY_DB_PATH=/data/relayab.db \\",
      "          RELAY_PUBLIC_URL=https://api.example.com \\",
      "          RELAY_CONSOLE_URL=https://platform.example.com",
      "  dokku letsencrypt:enable relay-ab",
      "",
      "域名要先加，letsencrypt:enable 只签发当前已绑定的域名。三个名字跑同一份代码：",
      "api 是用户填进客户端的地址，platform 是控制面板，agent 用来给套餐绑定上游",
      "（按请求的 Host 选，见「套餐」topic）。",
      "挂载卷的属主必须改成容器里应用用户的 uid，否则应用会 Permission denied：",
      "  CID=$(dokku ps:relay-ab web.1 -q) && docker exec $CID id -u",
      "  sudo chown -R <上一步输出的uid>:<gid> /home/dokku/data/relay-ab",
      "",
      "注意 app 名字是 relay-ab（带连字符），而 app.json 里写的 name 也要跟它一致。",
    ].join("\n"),
  },
  {
    topic: "nginx",
    keywords: ["nginx", "超时", "timeout", "body", "sse", "流式", "缓冲", "心跳", "长任务"],
    body: [
      "Dokku 的 nginx 默认值对长响应和图片编辑都不够，需要调：",
      "",
      "  dokku nginx:set relay-ab proxy-read-timeout 600s",
      "  dokku nginx:set relay-ab client-max-body-size 10m",
      "  dokku proxy:build-config relay-ab",
      "",
      "60 秒读超时会切断长回答，1m body 限制会拒绝 /v1/images/edits 里的 base64 图片。",
      "流式本身是正常的：应用侧已经带 Cache-Control: no-transform，实测 25 秒的流式回答是",
      "每 300-350 毫秒到达一块，没有被缓冲。",
      "",
      "**慢的媒体生成（图片 / 视频）不再受 nginx 读超时影响。** `proxy_read_timeout` 是",
      "**空闲**计时器：网关在等待上游时会先发一拍心跳，之后每 15 秒一次（JSON 前导空白，",
      "body 依然能解析），所以代理始终看得到流量。总时长由该模型 spec 的 `limits.timeoutMs`",
      "决定 —— 任何正整数都接受（3500000 毫秒只是笔误提示，不拒绝），不是 300 秒、也不是 nginx 的那个数。",
      "**不要告诉用户「网关有 300 秒上限」** —— 那个说法 2026-10-01 迁出 Vercel 之后就不成立了。",
    ].join("\n"),
  },
  {
    topic: "备份",
    keywords: ["备份", "backup", "恢复", "restore", "数据"],
    body: [
      "数据库就是一个文件，但正在写的时候直接 cp 可能拿到不一致的快照，用 SQLite 的在线备份：",
      "",
      "  sqlite3 /home/dokku/data/relay-ab/relayab.db \\",
      "    \".backup '/home/dokku/backups/relayab-$(date +%F).db'\"",
      "",
      "加一条日备 cron。备份文件里包含加密后的上游密钥，必须和主密钥（RELAY_AUTH）一起保管：",
      "只有文件没有主密钥是解不开的，只有主密钥没有文件也什么都没用。",
    ].join("\n"),
  },
  {
    topic: "排错",
    keywords: ["排错", "故障", "排查", "debug", "不对", "失败", "为什么"],
    body: [
      "常见问题与真实原因：",
      "",
      "  /healthz 说 ok 但功能全崩   → 早期版本只检查环境变量存在、从不打开数据库。",
      "                             现已改为真查库，失败会在 data.error 里给出原因。",
      "",
      "  限流静默失效                → login_throttle 表曾经用懒加载标志建表，数据库重置后标志没清。",
      "                             现已并入主 schema。",
      "",
      "  只填密钥建的服务商路由不出去 → 服务商不会报错，但 baseUrl 和模型映射是空的。",
      "                             跑补全脚本：dokku exec relay-ab web.1 pnpm configure-minimax",
      "",
      "  /healthz 的 revision 是 null  → Dokku 默认不注入 git SHA，需要：",
      "                             dokku git:set relay-ab rev-env-var DOKKU_GIT_REV",
      "",
      "  上游跨区域 401              → MiniMax 的密钥分区域，.io 和 .minimaxi.com 的密钥不能互换。",
      "                             用 probe_provider_host 探测，不要猜。",
    ].join("\n"),
  },
  {
    topic: "服务商",
    keywords: ["服务商", "provider", "上游", "minimax", "服务商", "添加"],
    body: [
      "添加一个服务商，最少需要这些：base URL、密钥、模型映射，以及协议模式与上游方言（protocolMode / upstreamDialects，默认 passthrough）。",
      "",
      "最容易出错的两点：",
      "",
      "  1. baseUrl 写错区域。MiniMax 有三个可用主机：",
      "       api.minimax.io      全球版，密钥来自 platform.minimax.io",
      "       api.minimaxi.com    中国大陆，密钥来自 platform.minimaxi.com",
      "       api.minimax.cn      旧域名，仍可用但官方文档已不再列出",
      "     三个主机对未认证请求返回一模一样的错误封套，光看报错分不出来，必须拿真密钥去探。",
      "",
      "  2. 模型映射。客户端看到的名字要映射到上游真实名字，推荐恒等映射。",
      "     同时要填 modelConfigs 的上下文窗口：填错会让网关以为模型能吃 1M，",
      "     实际上游只吃 200k，然后在超出时以一个很难看懂的方式失败。",
      "",
      "改这些可以让助手来做：propose_provider_update 会生成 before/after 对比，",
      "你确认之后才会真正生效，而且不会碰密钥。",
      "",
      "「其它服务商」支持两类：池型翻译服务把请求轮流转给本部署的服务商模型；",
      "LibreTranslate 类型接入自建 LibreTranslate 实例，对外提供原生接口",
      " /libretranslate/translate、/detect、/languages（RelayAB 密钥鉴权，上游 key 可选）。",
      "LibreTranslate 服务用独立的工作台条目配置 upstream baseUrl 与可选 API Key，",
      "不出现在 /v1/chat/completions 的模型列表里。",
      "",
      "单个模型的上下文、最大输出、积分价格、是否启用：propose_model_config_update。",
      "改的是网关真实生效的值，文档里显示的也是同一份。",
      "",
      "填价格和模型参数前先查：lookup_model_pricing 查 models.dev（上下文、最大输出、思考档位、",
      "美元/百万 token 价格），再按需查厂商官方定价页。本系统价格单位是「积分 / 百万 token」，",
      "1 元 = 100 积分；美元价按厂商人民币价或当前汇率折算后 × 100，并在提案 summary 写明换算。",
      "只有都查不到时才向用户确认，不要一上来就问价格，也不要用 0 价蒙混。",
      "",
      "模型用途（purpose）：chat / embedding / rerank / moderation。向量、重排、审核",
      "的模型和对话模型是同一张表里的行，只看名字分不出来 —— 管理员给账号授权时",
      "那一栏要靠它分组。默认是 chat，这一栏以前不存在，老的行都是对话模型。",
      "",
      "提示缓存的定价：同一个工具有两个额外字段，cachedInputCost（命中缓存的读）和",
      "cacheWriteCost（写入缓存）。两个都不填 = 按 inputCost 算，这是安全默认，",
      "老模型不会被改动；填 0 = 命中免费。读和写必须分开设，因为厂商的做法相反：",
      "OpenAI 写入免费、读取打折，Anthropic 写入要加价、读取打折。",
      "只有在上游确实报缓存时才值得设——管理后台的「最近请求」里有一列「缓存」，",
      "全是「—」说明这家厂商根本不上报，填了也只是把普通输入价换个名字。",
      "",
      "上游协议（这个服务商说什么协议、每个请求参数怎么处理）：",
      "先调 list_text_protocols 看可选的接口协议，绝大多数 OpenAI 兼容中转选 openai-chat 就够了，",
      "协议模式默认用 passthrough，并声明 upstreamDialects（厂商自己的 API 会说哪几种方言）：",
      "只服务声明的客户端协议，请求体原样转发、保留厂商特有参数，不转换协议。",
      "客户端协议确实与上游不一致、必须跨协议转换时，才用测试版的 preset 或 custom：",
      "preset（测试版）声明 upstreamDialects，其余客户端接口自动转换到第一个声明的协议；",
      "custom（测试版）一行一个接口写 surfaceRoutes，并在 propose_provider_update 里传 textSpecs（按 protocol 合并，漏掉的保留）。",
      "只有 custom 模式会执行 textSpecs；preset / passthrough 模式下规则会保存但不会执行。",
      "六种参数模式：passthrough（默认，没列出的参数一律转发）、drop、default、clamp、force、rename。",
      "",
      "接口路由：",
      "custom 的 surfaceRoutes 三个答案：不支持 / 原样透传 / 路由到某个方言；",
      "上游自己提供哪种形状，那个接口就填「原样透传」；其余接口填「路由到」它。",
      "",
      "用户文档的「参数指南」：**propose_doc_pages 默认按 id 合并** —— pages 里只放你要",
      "新增或修改的页面，没提到的页面原样保留（改两页就只发两页，不必重发整本）；",
      "删页面写进 removed。整份重排才传 mode=replace，那才是完整列表、没列出的页会被删，",
      "所以还要 confirmRemovals=true。改一页也可以用 propose_doc_page。",
      "模型目录已经实时列出价格、上下文窗口和最大输出，不要在参数指南里重复写这些；",
      "参数指南只写接口和参数的含义、取值范围与用法。",
      "一页只写一类，页面大了模型会读不动：索引里报的是真实行数，",
    ].join("\n"),
  },
  {
    topic: "套餐",
    keywords: ["套餐", "plan", "绑定域名", "host", "透传", "多上游"],
    body: [
      "套餐（plan）是一个带凭据的厂商订阅账号，网关**原样透传**：方法、路径、查询串、",
      "body、响应一个字都不改。它和「服务商」是两张表 —— 服务商按调用计费、按模型路由；",
      "套餐是一个已经付过费的订阅，按密钥选，不按模型选。",
      "",
      "哪个套餐由**密钥**决定，不由 URL 决定。用户在控制面板的 /dashboard/plans 上给自己",
      "铸一把绑定了该套餐的密钥，客户端填的地址里没有套餐标识。",
      "",
      "一个套餐可以有多个上游，**按请求的 Host 选**。厂商自己就是这么拆的：MiniMax 用",
      "agent.minimax.cn 给 Code 客户端、api.minimaxi.com 给普通 API 面，同一把密钥在两边",
      "不通用（一个 401、一个 200）。所以上游是一张 host → origin 的表，一行三个字段：",
      "",
      "  host       本站域名，只写主机名（如 agent.example.com）；留空是兜底行",
      "  baseUrl    该域名转发到的厂商地址，**含厂商自己的路径前缀**",
      "  probePath  读额度的路径；不填就用套餐级的",
      "",
      "选中顺序：先按 Host 精确匹配（忽略大小写、端口、末尾的点），匹配不到取兜底行，",
      "两者都没有就 400 invalid_path。选中之后仍然原样透传，网关不做任何翻译。",
      "",
      "客户端基址永远是 https://<本站域名>/v1 —— 网关只重写 /v1、/anthropic、/v1beta",
      "三个前缀，基址里带厂商前缀会在网关就 404。厂商前缀写进上游的 baseUrl。",
      "",
      "套餐表上的 baseUrl / probePath 是兜底行的镜像：PATCH 只改这两个字段等于改兜底行，",
      "绑定到具体域名的那几行不动。额度探测没有请求 Host 可用，读的也是兜底行。",
      "upstreams 传 [] 是不合法的，只有不传才表示「不动」。",
      "",
      "部署上三个域名分工：api 给用户填进客户端，platform 是控制面板，agent 用来给套餐",
      "绑定上游。登录 Cookie 是 host-only 的，所以没有 api → platform 的跳转，两边各自登录。",
      "完整说明在仓库的 docs/套餐透传协议/README.md。",
    ].join("\n"),
  },
];

/**
 * Pick the notes that match a topic, or return the overview when nothing does.
 *
 * A keyword match rather than an exact-topic match, because the model will
 * usually pass a free-form phrase like "nginx 超时怎么配" rather than a slug.
 */
export function DEPLOYMENT_NOTES(topic?: unknown): {
  matched: string[];
  notes: Array<{ topic: string; body: string }>;
} {
  const query = typeof topic === "string" ? topic.trim().toLowerCase() : "";
  if (!query) {
    return { matched: ["总览"], notes: NOTES.slice(0, 1) };
  }

  const scored = NOTES.map((note) => {
    let score = 0;
    const normalizedTopic = note.topic.toLowerCase();
    if (normalizedTopic === query) score += 100;
    for (const kw of note.keywords) {
      const k = kw.toLowerCase();
      if (query.includes(k)) score += 10;
      else if (k.includes(query)) score += 5;
    }
    return { note, score };
  })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) {
    return {
      matched: [],
      notes: NOTES.map((n) => ({
        topic: n.topic,
        body: n.body,
      })),
    };
  }

  return {
    matched: scored.map((s) => s.note.topic),
    notes: scored.map((s) => ({ topic: s.note.topic, body: s.note.body })),
  };
}
