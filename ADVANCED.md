# 高级用法与排障

安装、角色表和常用命令见 [README.md](README.md)。这里说明附件、委派简报、备用链、Team、模型目录、额度、统计和诊断的具体行为。

## 附件与看图

`/rg` 与 `/rolegroup work` 可附图片和文件，也可以只附附件而不写任务文本。原附件块按提交顺序随委派指令注入；附件清单列出显示名、类型元数据和经执行环境映射的宿主路径，主模型应把对应路径逐字写进子角色简报。纯附件调用会先依据附件内容澄清意图，必要时向用户提问，不猜测。

存储副本只读，修改前先复制到可写位置。只有共享此执行环境的子角色才能按清单路径读取，读不到时应报告限制。

local 附件后端的可配置默认值是：每消息 20 张图片、单张 50 MiB、图片合计 200 MiB，另有 64,000,000 像素和单边 65,535 上限；file 按原字节存储，没有 file 字节上限。`/rg` handler 不重复校验这些限额。

普通 prompt 带图会先预检主路由的图片能力，text-only 主路由会被拒绝；`/rg` 走命令注入，没有这段 prompt 预检。text-only 主路由收到的是 `sha8` 占位文本（图片 sha 的前 8 位），清单中的 mediaType、尺寸和映射路径仍可委派给具备看图能力的在册角色。读取图片的子角色，其生效路由必须声明 `image` 输入，否则 `read_image` 会报 `IMAGE_UNSUPPORTED_MODEL`。本机默认路由 `qwen4-max` 属于 text-only 形态；你的生效路由以 `/rolegroup doctor` 与模型目录为准。

在会话的 `context` 节点里，image/file 附件块目前显示为通用 JSON 块；这种展示形态不改变注入模型的内容。

`rolegroup` 注入的回合失败后没有 Retry 按钮；`UNSUPPORTED_CONTENT` 也不会自动重试，需要重新提交命令。其它错误码是否自动重试仍按上游策略。

## 委派质量

角色不继承父会话的对话历史或已加载的技能正文；项目 `AGENTS.md` 和技能目录由角色 preset 按子会话 cwd 重新组合，简报仍需自包含。插件在系统提示里给主模型一段固定模板：

- 简报至少写：背景、目标、约束、验收、已知事实（文件:行号）、待核验命题；
- 事实性结论必须有可核验依据：代码事实给文件:行号，运行结果给命令与输出，图片给区域/坐标，外部事实给原始来源；引用逐字，无法复现的按 UNVERIFIED 处理；
- 不要预设结论分布（不要写「应该全真/应该有问题」）；要求逐项判定并给出证据；
- 子任务结论是输入，不是裁决；主模型要抽查引用，重结论轻证据的回报不要直接采纳。

文档回填、报告、spec 维护也走 `coder`；纯文档任务以简报为规格，不要求独立计划文件，简报必须给目标文件、事实来源与风格要求。纯文档任务不改代码；混合任务只改计划或简报允许的文件。

委派不是默认动作。只有交付边界、写所有权、验收方法和角色收益都明确时才派子会话；无法说明收益就不用。主会话负责执行批次、依赖、集成、最终 diff 和止损。同一实现优先通过 `send_message` 续作，共享文件保持单写者，reviewer 在冻结的集成或高风险检查点介入。重复失败、传输异常或连续无新证据时停止，不自动重试；主会话读取磁盘现状后接管。用户质疑范围或耗时后，不再启动新子任务。

### 与规格驱动工作流配合

以下是使用约定，不是插件内置的 OpenSpec 集成。

- OpenSpec 的 checkbox 是验收项，不等于委派次数。主会话先组成可独立交付的执行批次；小改、同文件连续迭代或需要持续协调的实现可由主会话直接完成，只有确有模型收益才交给 `coder`；
- OpenSpec 示例：主会话把 `status` 返回的 `changeRoot`，以及 `instructions apply` 返回的 `contextFiles`、必需 context、任务的 `sourcePath` / `line` 等交给 `coder`，不要只给 change 名；
- 多个 `coder` 并行时，主会话独占任务状态文件的勾选，`coder` 只改代码和测试；串行使用单个 `coder` 时，可由它按 apply 技能勾选；
- `openspec validate <change> --strict` 只做结构检查，不替代 verify，也不能证明 specs 没被修改；specs 差异应看 `git diff`。

## 配置进阶

「恢复官方推荐」写入 `enabled=true` + `roles=[]`，即零覆盖并回落内置表；已经保存的显式整表不会被新版本自动迁移。

### 备用模型链

内置角色都带一条链，只指向 dsh 自带的两个 DeepSeek provider：**账号登录的 `deepseek-account` 优先**（普通用户更可能只有登录态），其次 API Key 的 `deepseek-official`：

```jsonc
"analyst": {
  "provider": "qwen-token-plan-cn",
  "model": "qwen4-max",
  "fallbackModels": ["deepseek-account/deepseek-flash", "deepseek-official/deepseek-flash", "deepseek-official/deepseek-v4-pro"]
}
```

备用链仅在角色配置提供 fallbackModels 时生效；显式配置的角色没写这个字段时，不继承内置链。降级与模型未广告预警可并存，预检风险使用实际备用路由。

主路由与 `fallbackModels` 在启动时、或面板变更触发重组装时解析；需要降级时会重挂角色工具与 preset。子任务开始执行后，429、timeout、流中断都不会自动换模型重试。

### Team 兼容（按角色开启）

`teamCompatible` 默认关闭，普通委派保持关闭。只有这个角色需要 Team 消息或共享任务时，才在「设置 → 角色配置」按角色勾选「Team 兼容」。保存后对新会话生效，不会自动开启根会话 Team mode。

共享任务工具（`team_task_*`）只在根会话 Team mode 下出现。开启角色的子会话可以通过消息继续协作，但角色仍不能再派生子会话。消息不能绕过写入约束；会话 permission preset 仍是写权限的硬边界。

默认 Agent 预设需包含 control；实测环境中 `standard` 可用、`minimal` 缺 control。缺失时仅该角色注册失败；日志给出具体原因，`/rolegroup doctor` 报告失败，其它角色继续。

## 设置面板细节

### 面板行为

- **布局**：默认页每张卡显示角色名、模型与备用链数；「‹ 全部角色」返回卡片墙。
- **概览**：列表标题下是「7 个角色 · 3 个提供方 · 4 个模型」与配置来源（官方推荐 / 面板自定义）；详情页不重复这些统计。
- **常用 / 高级**：详情页常用的是提供方、模型、推理档位（模型不支持时不渲染控件）、职责摘要；备用路由、Team 兼容、人格设定、工具名收在「高级设置」里，默认收起。
- **草稿与禁用态**：保存条在列表和详情都可用，干净时不占位；改任意字段后「放弃」「保存」才可用。设置不可写时仍可返回列表，关闭面板用右上角 X。
- **自定义角色**：新增后直接进入新角色详情；在详情页删除自定义角色后返回列表，内置角色没有删除入口。「恢复官方推荐」只在列表表尾、面板自定义时出现。
- **备用路由**：按配置顺序只读展示，空链有说明；它们表示保存的配置，不表示运行期实际采用了哪条。
- **Team 兼容**：按角色勾选；开启条件与限制见上文。
- **失败处理**：校验、写入或冲突失败时保留草稿，可修正后重试或显式放弃。

### 模型目录刷新与过期

模型目录由六类信号驱动：五类 Remote 事件 `llm/adapters-updated`、`llm/models-updated`、`settings/document-updated`、`credentials/record-updated`、`credentials/reference-updated`，以及连接重置 `connection/reset`。面板可见时，任一信号发起一次刷新；面板隐藏时只把目录标记为 stale，不发请求。重新打开面板时，fresh 不重拉；stale、冷/暖错误或没有上次成功目录时各重拉一次。手动「刷新目录」入口在 fresh、stale、error 始终可用，点击立即发起一次请求；没有 TTL、轮询或后台预取。

刷新期间继续展示上一次成功目录（SWR）。刷新失败时保留旧值并标「可能过期」；首次加载失败显示冷错误，不把空目录当成功。部分快照（partial）仍是成功：成功 provider 采用新值，失败的 provider 沿用上次信息并单独标「可能过期」，不算确认未注册。刷新与失败都不会改动未保存草稿、已存绑定、当前选择、主路由或备用链；目录外的旧引用保留并标不可用。目录 stale 或某 provider 可能过期时，「按当前可用模型补齐」保持可见但禁用，旧推理档位元数据只展示，不据其新增保存错误；fresh 且已确认的 provider 才恢复补齐和硬校验。

若宿主未提供某个目录信号或订阅失败，面板提示「自动刷新不可用」，其余事件、统计页、设置页和手动刷新仍可用。部分宿主版本的客户端事件投递尚未实测，以实际宿主行为为准。

### 额度与余额

「额度与余额」位于「角色配置」「使用统计」之后，是第三个 tab。总开关首次默认关闭；用户开启后，独立的 `usageEnabled` 布尔偏好经插件 settings Config 保存，Cmd+R、新建 controller 或插件重载后继续保留，直到主动关闭时清除。这个插件级字段与角色行分离，Web/Desktop 共用 Host settings 通道；不保存额度、余额、凭据或查询结果。只有开关开启且该 tab 激活时才读取；挂载、停留在其它 tab 或关闭时均不查询。关闭或离开会立即隐藏数值并使在飞结果失效，返回已开启的 tab 时发起新查询；开启且激活时可随时手动刷新。

页面只显示 OpenCode Go 套餐窗口与 DeepSeek 账号钱包两类卡片。内容区宽屏最大 720px，窄容器自然为 100%；rolling、weekly、monthly 三窗口自上而下排列。重置时间按 Asia/Shanghai（UTC+8）显示为 `yyyy年MM月dd日 HH:mm:ss`，悬浮提示保留原始 ISO。单个 provider 本轮失败时，其旧值与本轮安全错误同屏展示，下一次成功再清除错误。未配置项标「未配置」；通过官方 `settings.notice` 的 `openSettings` 导航桥，OpenCode 跳到 `models`，DeepSeek 账号跳到 `account`，导航面缺席时只显示配置说明。角色相关或已配置项留在主列表，只有无角色使用且未配置的 provider 才进入各自独立的「可接入」折叠区，摘要仍显示未配置。

Host 提供只读 `rolegroupUsage/read`（Typert 子 fiber），只接受 owner 调用，并在方法内先核对调用 principal；不注册非 owner 策略或 HTTP 路由，也不改动角色路由、草稿、绑定或备用链。返回值只列 `opencode-go` 与 `deepseek-account` 两个 provider，按 `usage-windows`、`wallets`、`unconfigured`、`unsupported`、`error` 判别；Qwen 与 `deepseek-official` 不产生条目。

OpenCode Go 每次读取都从 `opencode-go` 的配置 profile 找 `apiKeyEnv`；缺省只用 `OPENCODE_API_KEY`，经 credentials 服务逐次解析，显式引用缺失时不回退缺省 Key。Host 以固定 `GET https://opencode.ai/inference/go/v1/usage`、Host 侧 Bearer 头、`redirect:'error'` 和 AbortController 超时查询；缺失百分比或重置时间保持未知，不写 0 或伪造时间。DeepSeek 只复用 `deepseek-account` 的 `getBalance`，Remote 按充值/奖励钱包和币种保留原始金额字符串，页面用字符串舍入显示两位小数，完整原值可在金额的悬浮提示中查看；属于账号钱包而非 Token 额度，不执行登录、登出或充值。无配置或无凭据返回 `unconfigured` 且不发外部查询；单个 provider 失败不覆盖另一个成功结果，错误仅固定 code 与安全文案，凭据、脱敏值与路径不进入返回值或日志。OpenCode 实网响应与 401/403/429 语义、DeepSeek 实网多币种余额仍为 UNVERIFIED，需在授权凭据下单独做只读探针。

### 使用统计

「角色配置」页顶部有「角色配置 / 使用统计 / 额度与余额」三个分段 tab。统计页展示累计、真失败、活跃角色、最近委派四项总览；两行式角色行按调用次数降序，显示模型 chip、真失败、历史降级、最近使用和占比条。下方分别列出失败与噪音明细（真失败按 code/角色，用户取消、嵌套委派拒绝、未知工具、无 code 真失败单列；仅真失败计入总览）与生效路由分布（主路由、备用降级、unknown 及逐项明细）。

进入统计 tab 时读取一次，配置保存后重拉，也可点「刷新」。通道不可用、无权限和读取失败分别有提示；这些状态不影响配置 tab 的编辑和保存。角色从当前配置移除后，历史记录保留并灰显「已移除」。

统计自本特性启用时开始，起点为 `statsEpoch`。写盘有 1 秒防抖窗口；这是本机累计、非审计级计数。多个进程共用同一 `DSH_HOME` 同时运行时可能少计，这是已接受限制。文件位于 `~/.dsh/plugins/dsh-rolegroup/stats.json`，只保存角色名、计数、路由和时间戳，不保存任务文本或工具参数；损坏快照会从零开始累计。

设置页通过 Typert Remote 端点 `rolegroupStats/read` 读取：零参数、`src-json`、owner-only，不是 HTTP 路由。liveshare viewer 的固定动作清单不含该端点，按上游策略推导会自动拒绝；viewer 实机验证为 UNVERIFIED。主机过旧而没有 typert 面时，统计退化为 `/rolegroup stats` 命令，角色功能不受影响。

`/rolegroup stats` 与设置页统计 tab 读取同一份内存统计；命令不重新读取 `stats.json`。

## 诊断细节

如果某个角色的 provider 没有注册，表下面会多一段错误，并把这一行的 provider 标成 ❌。这个角色不会被注册。兜底角色尤其要注意：被跳过的兜底路由等于不存在。内置的 `fallback` 绑在 `deepseek-official` 上，就是因为这个 provider 一定会注册：

```text
❌ fallback：provider "example-provider" 当前未注册（在用：deepseek-official, kimi-coding, qwen-token-plan-cn）
   修复：① 检查该适配器的 key/额度；② 或在面板里把 fallback 改用已注册 provider。
```

快照超过 7 天或看起来被改过会标 ⚠️，表格照常输出；llm 服务不可用时可用性列标 ➖。
