# 角色与推荐模型

本文档介绍各角色的官方推荐模型。

| 角色 | 推荐模型 |
|---|---|
| `analyst` | `qwen4-max` |
| `planner` | `k3.1-pro` |
| `coder` | `k3.2-flash` |
| `reviewer` | `qwen3.8-flash` |
| `scout` | `deepseek-flash` |
| `vision` | `qwen3.8-flash` |
| `fallback` | `deepseek-flash` |

这张表就是插件的内置默认值；面板里没有覆盖时，生效的就是它。想回到这张表的值，点面板的「恢复官方推荐」。

同一个模型可能有多条路由（订阅套餐、按量计费、聚合网关），provider 由你的配置决定；`/rolegroup doctor`
显示本机实际用的是哪条。

## 只有 DeepSeek 时

没有 qwen / kimi 订阅时，上面这些模型都用不到，内置角色会沿备用链落到
`deepseek-account/deepseek-flash`（账号登录；没有登录态则用 `deepseek-official`）。`doctor` 会把每一行
标成「已用内置备用档」——不是出错，是降级。

想让 analyst / reviewer 用更强的 `deepseek-v4-pro`，在面板里把这两行的**提供方**改成
`deepseek-account`、**模型**改成 `deepseek-v4-pro`，保存即可。

## 换用自己的 provider

面板的「提供方」下拉只列**本机已注册**的 provider。配好新的 provider（自带 key 或登录）并重启
`dsh web` 后，它会出现在下拉里：选中它、再选模型，保存即对新会话生效。

要加内置表里没有的角色，点「+ 新增角色」，工具名就是角色名。

## 模型目录刷新与过期

模型目录跟随六类信号更新：`llm/adapters-updated`、`llm/models-updated`、`settings/document-updated`、`credentials/record-updated`、`credentials/reference-updated`，以及连接重置 `connection/reset`。角色配置面板可见时收到信号才刷新；隐藏时只标记 stale，不发请求。重新打开时，fresh 不重拉；stale、加载失败或没有上次成功目录时重拉一次；「刷新目录」按钮在 fresh、stale、error 都可用。

刷新期间和失败后继续显示上次成功结果（SWR），并标「可能过期」；首次加载失败显示错误，不显示空成功。部分失败快照仍是成功：成功的 provider 使用新值，失败的 provider 保留旧信息并单独标「可能过期」，不视为确认未注册。目录刷新、失败或补齐都不改未保存草稿、已存绑定、当前选择、主路由或备用链；目录外旧引用保留并标不可用。stale 时「按当前可用模型补齐」可见但禁用；旧推理档位只展示，不据此报保存错误。没有 TTL、轮询或后台预取。事件订阅失败时提示「自动刷新不可用」，保留手动刷新。

## 额度与余额支持范围

| provider | 数据 | 来源与边界 |
|---|---|---|
| opencode-go | 套餐窗口 `rolling` / `weekly` / `monthly` | 官方只读 usage；Host 经配置 profile 与 credentials 逐次解析 Key；重置时间按 UTC+8 显示并在悬浮提示保留 ISO，缺失值保持未知 |
| deepseek-account | 账号钱包：充值余额、奖励余额 | 复用账号 `getBalance`；Remote 按币种原样保留金额字符串，页面显示两位小数并在悬浮提示保留原值；属于账号资金而非 Token 额度 |
| qwen-token-plan-cn、deepseek-official、未知 provider | 无条目 | 本版不接入，不显示占位或 0 |

接口只供 owner 只读调用，不新增 HTTP 路由，也不改动角色路由或备用链；凭据只在 Host 处理。OpenCode 实网响应与 401/403/429 语义、DeepSeek 实网多币种余额在授权只读探针前均为 UNVERIFIED。

额度页的总开关首次默认关闭；开启后仅把独立 `usageEnabled` 布尔偏好写入插件 settings Config，Web/Desktop 共用 Host 通道，刷新或插件重载后保留，主动关闭时清除。只有开启并停留在该 tab 时才查询，数据与凭据不持久化。页面只有上述两类卡片，宽屏内容上限 720px；未配置项不显示 0，角色无关且未配置的项才进入独立折叠区。
