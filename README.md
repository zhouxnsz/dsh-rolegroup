<p align="center">
  <img src="assets/banners/rolegroup-zh.webp" alt="dsh-rolegroup：把这类活固化成角色，按角色名委派" width="100%">
</p>

<p align="center">
  <a href="README.en.md">English</a> ·
  <a href="#目录">目录</a> ·
  <a href="CHANGELOG.md">更新日志</a> ·
  <a href="MODELS.md">模型表</a> ·
  <a href="LICENSE">MIT</a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-rolegroup"><img src="https://img.shields.io/badge/version-0.21.0-4D6BFE" alt="version 0.21.0"></a>
  <a href="https://www.npmjs.com/package/dsh-rolegroup"><img src="https://img.shields.io/npm/dm/dsh-rolegroup?label=downloads" alt="npm downloads"></a>
  <a href="LICENSE"><img src="https://img.shields.io/npm/l/dsh-rolegroup" alt="MIT"></a>
  <img src="https://img.shields.io/badge/dsh-%E2%89%A50.4.0--rc.1-4D6BFE" alt="dsh >= 0.4.0-rc.1">
  <img src="https://img.shields.io/badge/roles-7-0f766e" alt="7 roles">
</p>

> 社区维护的 DeepSeek Harness（dsh）插件，不是 DeepSeek 官方产品。
>
> 本文描述 **0.21.0**。要求 dsh **≥ 0.4.0-rc.1**（实测 0.4.0-rc.1）。

## 目录

- [1. 功能概览](#1-功能概览)
- [2. 快速开始](#2-快速开始)
- [3. 内置角色](#3-内置角色)
- [4. 配置](#4-配置)
- [5. 设置面板](#5-设置面板)
- [6. 诊断](#6-诊断)
- [7. 开发](#7-开发)
- [8. 参考与致谢](#8-参考与致谢)
- [9. License](#9-license)

## 1. 功能概览

dsh-rolegroup 能快速落地「什么类型工作该交给什么模型」。对于实际工程开发，按照任务类型选择模型，通常比所有任务一律使用一个模型更有潜力。尤其是分析、规划、编码、审查、视觉理解等工作具有明显不同的能力要求。

- **角色即工具名**：内置 `analyst` / `planner` / `coder` / `reviewer` / `scout` / `vision` / `fallback` 共 7 个角色，委派时不用重写路由。
- **两层配置**：内置表加可选的面板覆盖；角色可携带主路由、推理档位、DeepSeek 备用链和 persona，面板保存对新会话生效。
- **可诊断**：`/rolegroup doctor` 列出实际路由、可用性和修复建议。
- **不负责编排**：DAG、多轮协作和状态交给官方智能体团队或其它插件。
- **委派判据**：交付边界、写所有权、验收方法和模型收益明确才委派；规格中的 checkbox 不等于委派次数。主会话负责执行批次、依赖、集成、最终 diff 与止损；同任务优先续作，共享文件保持单写者，异常不自动重试。

## 2. 快速开始

要求 dsh ≥ 0.4.0-rc.1；命令使用 `web` profile，按实际环境替换。
0.20.0 起客户端关联服务键使用 dsh 0.4 的冒号形式；0.3.x 请保留 0.19.x。

```sh
dsh plugin --profile web add dsh-rolegroup
```

<details>
<summary>从源码安装（开发或本地修改）</summary>

```sh
git clone https://github.com/zhouxnsz/dsh-rolegroup.git
cd dsh-rolegroup
npm install --omit=peer
npm run link:deps
dsh plugin --profile web add "link:$PWD"
```

先装 esbuild，再软链部署树的 schemastery，不要颠倒顺序；依赖排障见 [CONTRIBUTING.md](CONTRIBUTING.md)。

</details>

```sh
dsh --profile web --dump-config | grep -A1 dsh-rolegroup   # 应出现 - id: dsh-rolegroup
```

重启 `dsh web` 并开新会话，工具列表应出现 7 个角色工具；也可运行 `/rolegroup doctor`。

```sh
/rg <任务>
```

`/rg` 把任务和按角色委派的指令注入主会话，由主模型选择在册角色、写简报并派发；`/rolegroup work <任务>` 是长别名。它们仅主会话可用，是否派发仍由主模型判断。

两个命令都可附图片和文件，也可只附附件。附件清单包含显示名、元数据和映射后的宿主路径；存储副本只读，只有共享执行环境的子角色才能按路径读取。附件限额、text-only 主路由与失败处理见 [ADVANCED.md](ADVANCED.md#附件与看图)。

## 3. 内置角色

没有覆盖时注册以下 7 个角色。表中只写模型名称；provider 由本机配置决定，实际生效路由以 `/rolegroup doctor` 为准。

| 角色 | 内置绑定模型 | 职责 |
|---|---|---|
| `analyst` | Qwen4 Max | 需求澄清、路径分类、方案评审（做不做/怎么做）、架构决策 |
| `planner` | Kimi K3.1 Pro | 计划设计：文件结构、任务拆分、接口契约、计划文档落笔 |
| `coder` | Kimi K3.2 Flash | 编码执行，以及文档回填、报告、spec 维护：代码/测试按计划/规格路径执行，纯文档以简报为规格 |
| `reviewer` | Qwen3.8 Flash | 收口审查：逐项核对验收标准与证据（做没做到） |
| `scout` | DeepSeek V4.1 Flash | 探索定位、批量搜索（返回 `文件:行号` 证据） |
| `vision` | Qwen3.8 Flash | 看图：图片分析、UI 评审、原型识别、OCR（**要求绑定模型支持图片输入**） |
| `fallback` | DeepSeek V4.1 Flash | 未分类的轻量任务兜底 |

各角色的内置默认模型与改绑方法见 [MODELS.md](./MODELS.md)。

### 委派质量

角色不继承父会话历史或已加载的技能正文，简报要自包含。至少写背景、目标、约束、验收、已知事实（文件:行号）与待核验命题；事实要有出处，无法复现的按 UNVERIFIED 处理。子任务结论是输入，主模型应抽查引用。

文档回填、报告、spec 维护也走 `coder`；纯文档任务以简报为规格，不要求独立计划文件，简报必须给目标文件、事实来源与风格要求，不要先改派 `planner`。纯文档任务不改代码；混合任务只改计划或简报允许的文件。

完整证据约定与 OpenSpec 配合方式见 [ADVANCED.md](ADVANCED.md#委派质量)。

## 4. 配置

配置只有两层：内置表（出厂默认）和「设置 → 角色配置」保存的面板覆盖。没有覆盖，或「恢复官方推荐」写入 `enabled=true` + `roles=[]` 时，生效的是 7 个内置角色；旧整表不会自动迁移。`rolegroup.jsonc` 不再是配置来源。

### 备用模型链

内置角色带备用链，只指向 dsh 自带的 `deepseek-account`（账号登录，优先）与 `deepseek-official`（API Key）。显式配置、降级时点和运行期限制见 [ADVANCED.md](ADVANCED.md#备用模型链)。

### Team 兼容（按角色开启）

`teamCompatible` 默认关闭。只有角色需要 Team 消息或共享任务时，才在面板按角色开启；保存不影响进行中的会话，也不会开启根会话 Team mode。前提与权限边界见 [ADVANCED.md](ADVANCED.md#team-兼容按角色开启)。

## 5. 设置面板

- **入口与布局**：设置 → 角色配置。默认页是按 provider 分组的两列角色卡片；点卡片进入独立编辑页，返回列表不丢草稿，窄容器降为单列。
- **编辑**：常用字段是 provider、模型、推理档位和职责摘要；备用路由、Team 兼容、persona、工具名收在默认收起的「高级设置」。保存条只在有未保存修改或保存反馈时出现。
- **角色管理**：自定义角色可新增、改名和删除；内置角色没有删除入口。「恢复官方推荐」只在面板自定义时出现。
- **失败处理**：校验、写入或冲突失败时保留草稿，可修正后重试或显式放弃。

### 模型目录刷新与过期

模型目录由六类信号驱动：五类 Remote 事件 `llm/adapters-updated`、`llm/models-updated`、`settings/document-updated`、`credentials/record-updated`、`credentials/reference-updated`，以及连接重置 `connection/reset`。面板可见时，任一信号发起一次刷新；面板隐藏时只把目录标记为 stale，不发请求。重新打开面板时，fresh 不重拉；stale、冷/暖错误或没有上次成功目录时各重拉一次。手动「刷新目录」入口在 fresh、stale、error 始终可用，点击立即发起一次请求；没有 TTL、轮询或后台预取。

刷新期间继续展示上一次成功目录（SWR）。刷新失败时保留旧值并标「可能过期」；首次加载失败显示冷错误，不把空目录当成功。部分快照（partial）仍是成功：成功 provider 采用新值，失败的 provider 沿用上次信息并单独标「可能过期」，不算确认未注册。刷新与失败都不会改动未保存草稿、已存绑定、当前选择、主路由或备用链；目录外的旧引用保留并标不可用。目录 stale 或某 provider 可能过期时，「按当前可用模型补齐」保持可见但禁用，旧推理档位元数据只展示，不据其新增保存错误；fresh 且已确认的 provider 才恢复补齐和硬校验。

若宿主未提供某个目录信号或订阅失败，面板提示「自动刷新不可用」，其余事件、统计页、设置页和手动刷新仍可用。部分宿主版本的客户端事件投递尚未实测，以实际宿主行为为准。

### 额度与余额只读数据

「额度与余额」位于「角色配置」「使用统计」之后，是第三个 tab。总开关首次默认关闭；用户开启后，独立的 `usageEnabled` 布尔偏好经插件 settings Config 保存，Cmd+R、新建 controller 或插件重载后继续保留，直到主动关闭时清除。这个插件级字段与角色行分离，Web/Desktop 共用 Host settings 通道；不保存额度、余额、凭据或查询结果。只有开关开启且该 tab 激活时才读取；挂载、停留在其它 tab 或关闭时均不查询。关闭或离开会立即隐藏数值并使在飞结果失效，返回已开启的 tab 时发起新查询；开启且激活时可随时手动刷新。

页面只显示 OpenCode Go 套餐窗口与 DeepSeek 账号钱包两类卡片。内容区宽屏最大 720px，窄容器自然为 100%；rolling、weekly、monthly 三窗口自上而下排列。重置时间按 Asia/Shanghai（UTC+8）显示为 `yyyy年MM月dd日 HH:mm:ss`，悬浮提示保留原始 ISO。单个 provider 本轮失败时，其旧值与本轮安全错误同屏展示，下一次成功再清除错误。未配置项标「未配置」；通过官方 `settings.notice` 的 `openSettings` 导航桥，OpenCode 跳到 `models`，DeepSeek 账号跳到 `account`，导航面缺席时只显示配置说明。角色相关或已配置项留在主列表，只有无角色使用且未配置的 provider 才进入各自独立的「可接入」折叠区，摘要仍显示未配置。

Host 提供只读 `rolegroupUsage/read`（Typert 子 fiber），只接受 owner 调用，并在方法内先核对调用 principal；不注册非 owner 策略或 HTTP 路由，也不改动角色路由、草稿、绑定或备用链。返回值只列 `opencode-go` 与 `deepseek-account` 两个 provider，按 `usage-windows`、`wallets`、`unconfigured`、`unsupported`、`error` 判别；Qwen 与 `deepseek-official` 不产生条目。

OpenCode Go 每次读取都从 `opencode-go` 的配置 profile 找 `apiKeyEnv`；缺省只用 `OPENCODE_API_KEY`，经 credentials 服务逐次解析，显式引用缺失时不回退缺省 Key。Host 以固定 `GET https://opencode.ai/inference/go/v1/usage`、Host 侧 Bearer 头、`redirect:'error'` 和 AbortController 超时查询；缺失百分比或重置时间保持未知，不写 0 或伪造时间。DeepSeek 只复用 `deepseek-account` 的 `getBalance`，Remote 按充值/奖励钱包和币种保留原始金额字符串，页面用字符串舍入显示两位小数，完整原值可在金额的悬浮提示中查看；属于账号钱包而非 Token 额度，不执行登录、登出或充值。无配置或无凭据返回 `unconfigured` 且不发外部查询；单个 provider 失败不覆盖另一个成功结果，错误仅固定 code 与安全文案，凭据、脱敏值与路径不进入返回值或日志。OpenCode 实网响应与 401/403/429 语义、DeepSeek 实网多币种余额仍为 UNVERIFIED，需在授权凭据下单独做只读探针。

### 使用统计

「使用统计」tab 显示累计调用、真失败、活跃角色、最近委派，以及按角色和生效路由的分布。进入 tab、保存配置或点「刷新」会读取；统计不可用时仍可编辑配置。

统计写在本机 `~/.dsh/plugins/dsh-rolegroup/stats.json`，不保存任务文本或工具参数。防抖、多进程限制、权限和旧主机降级见 [ADVANCED.md](ADVANCED.md#使用统计)。

## 6. 诊断

`/rolegroup doctor` 读取 `$DSH_HOME/plugins/dsh-rolegroup/last-startup.json`，与运行时 llm 服务比对，列出角色、路由、可用性和修复建议；内置备用档生效时会标明主路由与实际备用路由。

| 命令 | 作用 |
|---|---|
| `/rolegroup doctor` | 诊断当前绑定与可用性；不接收附件 |
| `/rolegroup stats` | 本机累计角色调用统计；不接收附件 |
| `/rg <任务>` | 注入按角色委派指令；可附图片/文件 |
| `/rolegroup work <任务>` | `/rg` 的长别名 |

健康输出示例首行是 `dsh-rolegroup doctor — 7 个在册角色`，末行是 `✅ 无异常`。

provider 未注册的修复示例与快照警告见 [ADVANCED.md](ADVANCED.md#诊断细节)。

## 7. 开发

```sh
npm install --omit=peer  # 装 esbuild，不把 schemastery 装成真实副本
npm run link:deps        # 软链部署树的 schemastery
npm test                 # 离线 smoke suite；pretest 自动跑 link:deps
npm run build:client     # 改了 src/client/** 或 lib/roles.js 后重建产物
```

缺 `npm install` 会报 `ERR_MODULE_NOT_FOUND: esbuild`；缺 `link:deps` 时插件降级为 host-only，设置页那一节缺席。详见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 8. 参考与致谢

角色到模型的绑定方式、persona 约定和角色子代理不能再委派的约束参考了 [oh-my-openagent](https://github.com/code-yeongyu/oh-my-openagent)；模型搭配按本插件自己的配置和评测决定。更多 dsh 插件见 [Awesome DSH Plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)。

## 9. License

MIT © Zhou.XiaoNing。见 [LICENSE](LICENSE)。
