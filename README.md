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
  <a href="https://www.npmjs.com/package/dsh-rolegroup"><img src="https://img.shields.io/badge/version-0.16.0-4D6BFE" alt="version 0.16.0"></a>
  <a href="https://www.npmjs.com/package/dsh-rolegroup"><img src="https://img.shields.io/npm/dm/dsh-rolegroup?label=downloads" alt="npm downloads"></a>
  <a href="LICENSE"><img src="https://img.shields.io/npm/l/dsh-rolegroup" alt="MIT"></a>
  <img src="https://img.shields.io/badge/dsh-%E2%89%A50.2.1--rc.1-4D6BFE" alt="dsh >= 0.2.1-rc.1">
  <img src="https://img.shields.io/badge/roles-7-0f766e" alt="7 roles">
</p>

> 社区维护的 DeepSeek Harness（dsh）插件，不是 DeepSeek 官方产品。
>
> 本文描述 **0.16.0**。要求 dsh **≥ 0.2.1-rc.1**（实测 0.2.2-rc.5）；设置页导航图标只在 dsh ≥ 0.2.2-rc.5 上显示，其余功能不受影响。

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

dsh-rolegroup 把「这类活该用哪个模型」从每次委派里拿出来，固化成一个角色：名字、provider/model、persona 写一次，之后按角色名调用。

- **角色即工具名**：内置 7 个角色，`analyst` / `planner` / `coder` / `reviewer` / `scout` / `vision` / `fallback`；委派时直接调用角色名，不用再写 `provider`/`model`。
- **一次绑定，多处复用**：角色配置包含主路由、推理档位、备用链和 persona；换模型只改配置，不用改调用方。
- **两层配置**：内置表（出厂默认）+ 设置面板覆盖；面板保存只对新会话生效，进行中的会话不受影响。
- **可降级、可诊断**：内置角色带 DeepSeek 备用链；`/rolegroup doctor` 逐项列出实际路由、可用性和修复建议。
- **只做委派，不抢编排**：角色委派不负责编排；DAG、多轮协作、状态仍交给官方智能体团队或其它插件。

| | 输入 | 它负责 | 限制 |
|---|---|---|---|
| 裸 `subagent` | 默认继承父路由，也可手写 provider/model | 无 | 每次自定义都要重新选择路由 |
| **智能体团队**（Agent Teams，官方） | 任务 DAG / 名单 | 分工、依赖、多轮协作 | 逐成员指定 provider/model 需开启 Subagent 模型选择并配置会话允许路由 |
| **dsh-rolegroup** | 一次定义角色 | 这类活交给哪个模型 | 角色委派，不负责编排 |

两者可以在同一部署里共存。常见分工是 `reviewer` 用便宜模型、`coder` 用强模型，智能体团队负责编排。

<details>
<summary><b>边界：我们明确不做什么</b></summary>

| 不做 | 为什么 |
|---|---|
| **不注册 MCP server** | 几十个工具会把工具列表、权限面、prompt 预算一起撑大 |
| **不写项目级状态目录**（`.rolegroup/`） | 我们做的是「路由」，不是「运行时状态机」；状态属于编排层 |
| **不接管主会话的会话模式（Agent Preset）** | 显式 preset 会替换父组合，接管等于替用户做选择 |

需要编排、状态、MCP 工具链时，请组合其它插件——它们与本插件互不替代。

</details>

## 2. 快速开始

要求 dsh ≥ 0.2.1-rc.1；下面的命令使用 `web` profile，按实际环境替换。

### 官方插件管理器

```sh
dsh plugin --profile web add dsh-rolegroup
```

也可以在「插件」页 →「添加插件」→「安装第三方插件」，填 `dsh-rolegroup`，点「安装」。装好后重启 `dsh web`。

<details>
<summary>从源码安装（开发或本地修改）</summary>

```sh
git clone https://github.com/zhouxnsz/dsh-rolegroup.git
cd dsh-rolegroup
npm install --omit=peer
npm run link:deps
dsh plugin --profile web add "link:$PWD"
```

先 `npm install --omit=peer` 安装 esbuild，再 `npm run link:deps` 软链部署树的 schemastery，不要颠倒顺序；依赖细节与排障见 [CONTRIBUTING.md](CONTRIBUTING.md)。

</details>

### 验证

```sh
dsh --profile web --dump-config | grep -A1 dsh-rolegroup   # 应出现 - id: dsh-rolegroup
```

重启 `dsh web`，开一个新会话。工具列表里应该出现 7 个角色工具；也可以在新会话里跑 `/rolegroup doctor`。

### 按角色委派

在会话里输入：

```
/rg <任务>
```

插件会把任务和一段“按角色委派”的指令注入主会话；主模型据此从本机在册角色中选择、写简报并派发。`/rolegroup work <任务>` 是长别名。`/rg` 只主会话可用，子会话调用会被拒绝；它只负责触发，是否派发仍由主模型判断。

`/rg` 与 `/rolegroup work` 都可附图片和文件，也可以只附附件而不写任务文本。原附件块按提交顺序随委派指令注入；指令中的附件清单列出显示名、类型元数据和经执行环境映射的宿主路径，主模型应把对应路径逐字写进子角色简报。纯附件调用会先依据附件内容澄清意图，必要时向用户提问，不猜测。存储副本只读，修改前先复制到可写位置；只有共享此执行环境的子角色才能按清单路径读取，读不到时应报告限制。

local 附件后端的可配置默认值是：每消息 20 张图片、单张 50 MiB、图片合计 200 MiB，另有 64,000,000 像素和单边 65,535 上限；file 按原字节存储，没有 file 字节上限。`/rg` handler 不重复校验这些限额。

普通 prompt 带图会先预检主路由的图片能力，text-only 主路由会被拒绝；`/rg` 走命令注入，没有这段 prompt 预检。text-only 主路由收到的是 `sha8` 占位文本（图片 sha 的前 8 位），清单中的 mediaType、尺寸和映射路径仍可委派给具备看图能力的在册角色。读取图片的子角色，其生效路由必须声明 `image` 输入，否则 `read_image` 会报 `IMAGE_UNSUPPORTED_MODEL`。本机默认路由 `qwen4-max` 属于 text-only 形态；你的生效路由以 `/rolegroup doctor` 与模型目录为准。

在会话的 `context` 节点里，image/file 附件块目前显示为通用 JSON 块；这种展示形态不改变注入模型的内容。

`rolegroup` 注入的回合失败后没有 Retry 按钮；`UNSUPPORTED_CONTENT` 也不会自动重试，需要重新提交命令。其它错误码是否自动重试仍按上游策略。

改代码后需要重启并开新会话。面板保存怎么生效，见 §5。

## 3. 内置角色

没有任何覆盖时，插件会注册这 7 个角色。下表是内置初值，可以在面板里覆盖。

表里只写**模型名称**：同一个模型往往有多条路由（订阅套餐、按量计费、聚合网关），具体 provider 由你的配置决定。内置默认绑定指向内置表里的 provider（作者的订阅），可以在面板里按本机路由调整。模型 ID 与实际生效路由以 `/rolegroup doctor` 为准。

| 角色 | 内置绑定模型 | 职责 |
|---|---|---|
| `analyst` | Qwen4 Max | 需求澄清、路径分类、方案评审（做不做/怎么做）、架构决策 |
| `planner` | Kimi K3.1 Pro | 计划设计：文件结构、任务拆分、接口契约、计划文档落笔 |
| `coder` | Kimi K3.1 Pro | 编码执行，以及文档回填、报告、spec 维护：代码/测试按计划/规格路径执行，纯文档以简报为规格 |
| `reviewer` | Qwen3.8 Flash | 收口审查：逐项核对验收标准与证据（做没做到） |
| `scout` | DeepSeek V4.1 Flash | 探索定位、批量搜索（返回 `文件:行号` 证据） |
| `vision` | Qwen3.8 Flash | 看图：图片分析、UI 评审、原型识别、OCR（**要求绑定模型支持图片输入**） |
| `fallback` | DeepSeek V4.1 Flash | 未分类的轻量任务兜底 |

### 推荐绑定

各角色的内置默认模型见 **[MODELS.md](./MODELS.md)**。

### 委派质量

角色不继承父会话的对话历史或已加载的技能正文；项目 `AGENTS.md` 和技能目录由角色 preset 按子会话 cwd 重新组合，简报仍需自包含。简报越具体，返回越可用。插件在系统提示里给主模型一段固定模板：

- 简报至少写：背景、目标、约束、验收、已知事实（文件:行号）、待核验命题；
- 事实性结论必须有可核验依据：代码事实给文件:行号，运行结果给命令与输出，图片给区域/坐标，外部事实给原始来源；引用逐字，无法复现的按 UNVERIFIED 处理；
- 不要预设结论分布（不要写「应该全真/应该有问题」）；要求逐项判定并给出证据。
- 子任务结论是输入，不是裁决；主模型要抽查引用，重结论轻证据的回报不要直接采纳。

文档回填、报告、spec 维护也走 `coder`；纯文档任务以简报为规格，不要求独立计划文件，简报必须给目标文件、事实来源与风格要求，不要先改派 `planner`。纯文档任务不改代码；混合任务只改计划或简报允许的文件。

<details>
<summary><b>与规格驱动工作流配合</b></summary>

以下是使用约定，不是插件内置的 OpenSpec 集成。

- OpenSpec 示例：主会话把 `status` 返回的 `changeRoot`，以及 `instructions apply` 返回的 `contextFiles`、必需 context、任务的 `sourcePath` / `line` 等交给 `coder`，不要只给 change 名；
- 多个 `coder` 并行时，主会话独占任务状态文件的勾选，`coder` 只改代码和测试；串行使用单个 `coder` 时，可由它按 apply 技能勾选；
- `openspec validate <change> --strict` 只做结构检查，不替代 verify，也不能证明 specs 没被修改；specs 差异应看 `git diff`。

</details>

## 4. 配置

配置有两层：内置表（出厂默认）和面板覆盖（可选）。面板覆盖保存后对新会话生效；`rolegroup.jsonc` 不再是配置来源。

| 层 | 内容 | 什么时候用 |
|---|---|---|
| 内置表 | 7 个角色的出厂绑定 | 不配置时直接可用 |
| 面板覆盖 | 「设置 → 角色配置」保存的整张表 | 改 provider/model/persona |

没有覆盖，或点「恢复官方推荐」写入 `enabled=true` + `roles=[]` 时，当前内置表是 7 个角色。已经保存的旧整表不会自动迁移。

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

## 5. 设置面板

- **入口**：设置 → 角色配置。
- **布局**：默认页是按 provider 分组的两列角色卡片，每张卡显示角色名、模型与备用链数；点卡片进入独立编辑页，「‹ 全部角色」返回卡片墙。窄容器降为单列。
- **概览**：列表标题下是「7 个角色 · 3 个提供方 · 4 个模型」与配置来源（官方推荐 / 面板自定义）；详情页不重复这些统计。
- **常用 / 高级**：详情页常用的是提供方、模型、推理档位（模型不支持时不渲染控件）、职责摘要；备用路由、Team 兼容、人格设定、工具名收在「高级设置」里，默认收起。
- **草稿**：从详情返回列表不丢草稿；保存条在列表和详情都可用，只在有未保存修改或保存反馈时出现，干净时不占位。
- **禁用态**：没有草稿时没有保存条；改任意字段后「放弃」「保存」才可用。设置不可写时仍可返回列表。关闭面板用右上角 X。
- **自定义角色**：新增后直接进入新角色详情；在详情页删除自定义角色后返回列表，内置角色没有删除入口。「恢复官方推荐」只在列表表尾、面板自定义时出现。
- **备用路由**：按配置顺序只读展示，空链有说明；它们表示保存的配置，不表示运行期实际采用了哪条。
- **Team 兼容**：按角色勾选；开启条件与限制见 [§4](#4-配置)。
- **失败处理**：校验、写入或冲突失败时保留草稿，可修正后重试或显式放弃。

### 使用统计

「角色配置」页顶部有「角色配置 / 使用统计」两个分段 tab。统计页展示累计、真失败、活跃角色、最近委派四项总览；两行式角色行按调用次数降序，显示模型 chip、真失败、历史降级、最近使用和占比条。下方分别列出失败与噪音明细（真失败按 code/角色，用户取消、嵌套委派拒绝、未知工具、无 code 真失败单列；仅真失败计入总览）与生效路由分布（主路由、备用降级、unknown 及逐项明细）。

进入统计 tab 时读取一次，配置保存后重拉，也可点「刷新」。通道不可用、无权限和读取失败分别有提示；这些状态不影响配置 tab 的编辑和保存。角色从当前配置移除后，历史记录保留并灰显「已移除」。

统计自本特性启用时开始，起点为 `statsEpoch`。写盘有数秒防抖窗口；这是本机累计、非审计级计数。多个进程共用同一 `DSH_HOME` 同时运行时可能少计，这是已接受限制。文件位于 `~/.dsh/plugins/dsh-rolegroup/stats.json`，只保存角色名、计数、路由和时间戳，不保存任务文本或工具参数；损坏快照会从零开始累计。

设置页通过 Typert Remote 端点 `rolegroupStats/read` 读取：零参数、`src-json`、owner-only，不是 HTTP 路由。liveshare viewer 的固定动作清单不含该端点，按上游策略推导会自动拒绝；viewer 实机验证为 UNVERIFIED。主机过旧而没有 typert 面时，统计退化为 `/rolegroup stats` 命令，角色功能不受影响。

<p align="center">
  <img src="assets/screenshots/rolegroup-settings-panel.png" alt="设置 → 角色配置：按 provider 分组的角色卡片墙" width="820">
</p>

<sub><i>设置 → 角色配置：7 张角色卡片按 provider 分组；点卡片进入独立编辑页，返回列表保留草稿，保存条只在有未保存修改或保存反馈时出现。</i></sub>

## 6. 诊断

`/rolegroup doctor` 会读取 `$DSH_HOME/plugins/dsh-rolegroup/last-startup.json` 快照，再和运行时的 llm 服务比对，逐项列出角色名、绑定模型、provider 和模型是否可用；有异常时附上修复建议。内置备用档生效时，doctor 会写明「主路由 X 不可用，已用内置备用档 Y」。

| 命令 | 作用 |
|---|---|
| `/rolegroup doctor` | 诊断当前绑定与可用性；不接收附件 |
| `/rolegroup init` | 打印当前生效绑定（JSONC，不写文件）；不接收附件 |
| `/rolegroup stats` | 本机累计角色调用统计；不接收附件 |
| `/rg <任务>` | 注入按角色委派指令（主会话）；可附图片/文件，纯附件可省略任务文本 |
| `/rolegroup work <任务>` | `/rg` 的长别名；同样可附图片/文件 |

`/rolegroup stats` 与设置页统计 tab 读取同一份内存统计；命令不重新读取 `stats.json`。

安装后先跑 `/rolegroup doctor`：主路由健康就直接用；显示「已用内置备用档」表示角色可用但已降级，可以按需决定是否去面板重绑；路由无效或角色被剪枝时，才去「设置 → 角色配置」修绑定。

`/rolegroup init` 打印当前生效绑定的 JSONC 快照，供留档或比对，不写文件。显式 `teamCompatible:true` 会导出；缺省或 `false` 省略该键。

示例：

> 如果某个角色的 provider 没有注册，表下面会多一段错误，并把这一行的 provider 标成 ❌。这个角色不会被注册。兜底角色尤其要注意：被跳过的兜底路由等于不存在。内置的 `fallback` 绑在 `deepseek-official` 上，就是因为这个 provider 一定会注册：

```
❌ fallback：provider "example-provider" 当前未注册（在用：deepseek-official, kimi-coding, qwen-token-plan-cn）
   修复：① 检查该适配器的 key/额度；② 或在面板里把 fallback 改用已注册 provider。
```

```
dsh-rolegroup doctor — 7 个在册角色
analyst  qwen-token-plan-cn/qwen4-max    ✅  ✅
planner  kimi-coding/k3.1-pro              ✅  ✅
…
✅ 无异常
```

另外：快照超过 7 天或看起来被改过会标 ⚠️，表格照常输出；llm 服务不可用时可用性列标 ➖。

## 7. 开发

```sh
npm install --omit=peer  # 装 devDependency esbuild，不把 schemastery 装成真实副本
npm run link:deps        # 把部署树的 schemastery 软链进来
npm test                 # 离线 smoke suite（Node 直跑）；pretest 会自动跑 link:deps
npm run build:client     # 改了 src/client/** 或 lib/roles.js 后重建 lib/client.js
```

安装顺序和原因见 §2。不跑 `npm install`，`npm test` 会报 `ERR_MODULE_NOT_FOUND: esbuild`。不跑 `link:deps`，dsh 启动时会打印 `无法使用部署树的 @deepseek-ai/schemastery …`，插件降级成 host-only：角色工具还能用，设置页那一节会缺席。`pretest` 虽然自动跑 `link:deps`，但同样不会覆盖已存在的真实副本。

目录：

| 路径 | 内容 |
|---|---|
| `lib/` | 宿主侧：`index.js`（装配/重组装）、`roles.js`（角色表与合并）、`config.js`（settings `Config`）、`settings-table.js`（覆盖表 ↔ section）、`init.js`（`/rolegroup init` 导出）、`doctor.js`、`command.js` |
| `src/client/` | 客户端源码（`controller.js` / `card.jsx` / `locales.js` / `meta.js`）；`lib/client.js` 是 esbuild 产物，改完要重建 |
| `tests/` | 离线 smoke suite（Node 直跑，不需要浏览器） |
| `scripts/` | `build-client.mjs`（esbuild 打包，注入 `package.json` 的版本号）、`link-deployment-deps.mjs`（环境软链） |
| `locale/` | 插件元数据：`en.json` / `zh.json` 里的 `meta.title` 与 `meta.description`，供插件页与插件市场显示本地化名称和说明 |

## 8. 参考与致谢

角色（类别）到模型的绑定方式、persona 约定，以及角色子代理不能再委派这条约束，参考了 [oh-my-openagent](https://github.com/code-yeongyu/oh-my-openagent)（omo）。模型搭配没有照搬 omo 的结论；本插件的绑定按自己的配置和评测决定。

更多 dsh 插件见 [Awesome DSH Plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)。

## 9. License

MIT © Zhou.XiaoNing。见 [LICENSE](LICENSE)。
