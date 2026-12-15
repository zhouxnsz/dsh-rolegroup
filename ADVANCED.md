# 高级用法与排障

安装、角色表和常用命令见 [README.md](README.md)。这里说明附件、委派简报、备用链、Team、统计和诊断的具体行为。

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

### 与规格驱动工作流配合

以下是使用约定，不是插件内置的 OpenSpec 集成。

- OpenSpec 示例：主会话把 `status` 返回的 `changeRoot`，以及 `instructions apply` 返回的 `contextFiles`、必需 context、任务的 `sourcePath` / `line` 等交给 `coder`，不要只给 change 名；
- 多个 `coder` 并行时，主会话独占任务状态文件的勾选，`coder` 只改代码和测试；串行使用单个 `coder` 时，可由它按 apply 技能勾选；
- `openspec validate <change> --strict` 只做结构检查，不替代 verify，也不能证明 specs 没被修改；specs 差异应看 `git diff`。

## 配置进阶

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

### 使用统计

「角色配置」页顶部有「角色配置 / 使用统计」两个分段 tab。统计页展示累计、真失败、活跃角色、最近委派四项总览；两行式角色行按调用次数降序，显示模型 chip、真失败、历史降级、最近使用和占比条。下方分别列出失败与噪音明细（真失败按 code/角色，用户取消、嵌套委派拒绝、未知工具、无 code 真失败单列；仅真失败计入总览）与生效路由分布（主路由、备用降级、unknown 及逐项明细）。

进入统计 tab 时读取一次，配置保存后重拉，也可点「刷新」。通道不可用、无权限和读取失败分别有提示；这些状态不影响配置 tab 的编辑和保存。角色从当前配置移除后，历史记录保留并灰显「已移除」。

统计自本特性启用时开始，起点为 `statsEpoch`。写盘有数秒防抖窗口；这是本机累计、非审计级计数。多个进程共用同一 `DSH_HOME` 同时运行时可能少计，这是已接受限制。文件位于 `~/.dsh/plugins/dsh-rolegroup/stats.json`，只保存角色名、计数、路由和时间戳，不保存任务文本或工具参数；损坏快照会从零开始累计。

设置页通过 Typert Remote 端点 `rolegroupStats/read` 读取：零参数、`src-json`、owner-only，不是 HTTP 路由。liveshare viewer 的固定动作清单不含该端点，按上游策略推导会自动拒绝；viewer 实机验证为 UNVERIFIED。主机过旧而没有 typert 面时，统计退化为 `/rolegroup stats` 命令，角色功能不受影响。

`/rolegroup stats` 与设置页统计 tab 读取同一份内存统计；命令不重新读取 `stats.json`。

## 诊断细节

`/rolegroup init` 打印当前生效绑定的 JSONC 快照，供留档或比对，不写文件。显式 `teamCompatible:true` 会导出；缺省或 `false` 省略该键。

如果某个角色的 provider 没有注册，表下面会多一段错误，并把这一行的 provider 标成 ❌。这个角色不会被注册。兜底角色尤其要注意：被跳过的兜底路由等于不存在。内置的 `fallback` 绑在 `deepseek-official` 上，就是因为这个 provider 一定会注册：

```text
❌ fallback：provider "example-provider" 当前未注册（在用：deepseek-official, kimi-coding, qwen-token-plan-cn）
   修复：① 检查该适配器的 key/额度；② 或在面板里把 fallback 改用已注册 provider。
```

快照超过 7 天或看起来被改过会标 ⚠️，表格照常输出；llm 服务不可用时可用性列标 ➖。
