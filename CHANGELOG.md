# Changelog

本项目遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)。
版本纪律见 `AGENTS.md`「提交与发布」。

## [0.21.1] — 2026-12-28

### Fixed

- 精简双语 README：从 184 行降为 149 行，中文减少约 41% 字符、英文减少约 50%。模型目录刷新、额度与余额、委派简报和证据细则移到 ADVANCED；安装、角色表、两层配置、统计与诊断入口保留。仅调整文档，插件行为不变。

### 验证

- `npm test` 390 passed；文档契约改从 ADVANCED 核对已迁移内容，双语文档链接与章节编号检查通过。`git diff --check` 通过。

The bilingual READMEs are streamlined from 184 to 149 lines, removing roughly 41% of Chinese and 50% of English characters. Catalog freshness, balances, delegation briefs, and evidence details now live in ADVANCED, while installation, roles, configuration, statistics, and diagnostics remain in the README. No plugin behavior changes. Verification: 390 passing tests and a clean diff.

---

## [0.21.0] — 2026-12-28

### Changed

- 内置 `coder` 的推荐路由从 `kimi-coding/k3.1-pro` 改为 `kimi-coding/k3.2-flash`。`planner` 仍推荐 k3.1-pro，coder 的 DeepSeek 三级备用链不变。已有显式面板覆盖不会被自动改写；零覆盖或「恢复官方推荐」后使用新默认值。

### 验证

- 当前部署的 pi-ai 1.12.0 同时收录 k3.1-pro 与 k3.2-flash，两者都声明文本/图片输入、推理与 1,048,576 上下文。此次是按用户指定调整推荐，没有做两模型的对比评测。
- `npm test` 390 passed；coder 默认值断言先在旧实现上以 k3.1-pro / k3.2-flash 的实际差异验红。`npm run build:client` 已重建产物，`git diff --check` 通过。

The built-in coder recommendation is now `kimi-coding/k3.2-flash`; planner remains on k3.1-pro and coder's fallback chain is unchanged. Existing explicit panel overrides are not rewritten, while zero overrides and "Restore official defaults" use the new value. Both model IDs exist in the installed pi-ai 1.12.0 catalog; no comparative quality evaluation is claimed. Verification: 390 passing tests, a rebuilt client bundle, and a clean diff check.

---

## [0.20.0] — 2026-12-28

### Breaking

- 最低 dsh 从 `0.3.0-rc.1` 提升到 `0.4.0-rc.1`。`src/client/index.js` 的三处关联服务键改用 0.4 的冒号形式；dsh 0.3 随附的 Cordis 4.2 仍按点号组织关联服务，本版本不保留双形态分支。0.3.x 请保留 dsh-rolegroup 0.19.x。

### Changed

- 模型目录的 `inject` 改为 `remote:models`，统计与额度的 `ctx.get()` 分别改为 `remote:rolegroupStats`、`remote:rolegroupUsage`。业务调用仍走 `ctx.remote.models.catalog()` 属性访问；角色表、备用链、Agent Preset 和保存语义不变。

### 验证

- 在本机 dsh 0.4.0-rc.1 部署树上 `npm test` 390 passed；新增契约先在旧实现上以 `remote.models` / `remote:models` 的实际差异验红。版本边界断言精确拒绝 0.3.x 与 0.4.0-alpha.3，接受 0.4.0-rc.1。
- `npm run build:client` 已重建 `lib/client.js`，`git diff --check` 通过。0.20.0 的真实设置页、统计读取与额度实网查询需随重启后复验，不把离线全绿写成这些通道已经实测。

The minimum DSH version is now `0.4.0-rc.1`; DSH 0.3.x users should stay on 0.19.x. The Client now uses colon-form associated-service keys for model catalogs, role statistics, and usage balances, while `ctx.remote.models.catalog()` property access and all role/preset behavior remain unchanged. Verification: 390 passing tests on DSH 0.4.0-rc.1, a rebuilt client bundle, and a clean diff check. Live panel, statistics reads, and provider balance queries still require post-restart verification.

---

## [0.19.0] — 2026-12-22

### Added

- 模型目录支持五类失效事件与连接重置、可见时刷新、隐藏只标 stale、重进恢复、SWR、latest-wins、partial 单 provider 过期和常驻手动刷新；刷新中也可显式启动新一代请求。目录变化不改角色草稿、已存绑定、当前选择、主路由或备用链，stale 元数据只展示而不新增保存错误。
- 设置 → 角色配置新增「额度与余额」tab。owner-only Typert Remote 提供 OpenCode rolling / weekly / monthly 窗口与 DeepSeek 充值/奖励钱包；401、403、429、超时和畸形响应使用固定安全错误，不伪造 0 或成功结果，未配置 provider 可经官方设置导航桥到达对应页面。
- 新增独立 `usageEnabled` Config 布尔偏好，首次默认关闭，开启后跨 Cmd+R、插件重载和新 controller 保留，直到主动关闭；只有开启且额度 tab 激活时才查询，关闭或离开立即隐藏并作废在飞结果，写入失败回退本地切换。
- OpenCode 重置时间按 Asia/Shanghai 显示为 `yyyy年MM月dd日 HH:mm:ss`；DeepSeek 金额正文用字符串舍入显示两位小数，完整原始字符串保留在悬浮提示，Host / Remote 不改写精度。

### Changed

- 「刷新目录」归入摘要与详情操作组，保留加载状态和 12px 间距，不再独占一行。委派说明进一步明确独立交付、写所有权、验收、主会话集成/止损、同角色续作与共享文件单写者。
- 单个 provider 本轮失败时，旧额度值与本轮安全错误同屏；下一次成功再清除错误。README / MODELS / ADVANCED 与 OpenSpec 主 specs 已同步。

### Fixed

- 隐藏期失效且旧请求在飞时，重进按 invalidation 覆盖范围补一次尾随请求，旧请求成功或失败均不会卡在 stale。
- 保存成功提示不再跨设置节会期残留；usage Client metadata 改为自包含 strict parser + JSON Schema，真实 Client `$mount` 可注册并清理 stats 与 usage 两条通道。
- 修复未配置入口的生产接线：OpenCode 导航到 `models`，DeepSeek 账号导航到 `account`；槽位或导航面缺席时只显示配置说明，不拼接未经验证的 URL。

### 验证

- `npm test` 390 passed；`npm run build:client` 重建且重复构建产物一致；`openspec validate --specs` 2 passed；`git diff --check` 通过。
- 实机抽查三个 tab、格式化时间与钱包、新开页面/controller 后开关保持开启、连续手动刷新正常。OpenSpec 变更已归档到 `openspec/changes/archive/2026-12-22-refresh-model-catalog-and-add-balances/`。
- UNVERIFIED：真实五类事件投递与 connection/reset、未配置状态下的真实导航点击、Desktop/CLI、实网 provider 响应及 401/403/429、真实非 owner 拒绝与秘密扫描、精确 720px/窄容器/暗色主题。

Model catalogs now refresh from invalidation signals with visibility gating, SWR, latest-wins, partial-provider freshness, and in-flight manual refreshes. A new owner-only Usage and balances tab exposes OpenCode plan windows and DeepSeek wallets through Host-held credentials, safe error mapping, and model/account navigation. The independent `usageEnabled` Config preference persists across reloads until manually disabled, while queries still require an active tab. This release also fixes hidden invalidation follow-ups, stale save feedback, visible provider errors over last-good values, and production settings navigation. Offline verification reports 390 passing tests, reproducible client builds, two validated main specs, and a clean diff check. Real event delivery, unconfigured navigation clicks, Desktop/CLI, live provider responses, and exact responsive/theme behavior remain UNVERIFIED.

---

## [0.18.0] — 2026-12-16

### Breaking

- 删除 `/rolegroup init` 与 `lib/init.js` 的只读 JSONC 导出器。`rolegroup.jsonc` 自 0.11 起已不被装配读取，继续提供快照容易让人误以为它可以回灌；`init` 及 `--write` 等旧调用现在与其它未知子命令一样返回错误，帮助、description 和 hint 只列 `doctor / stats / work`。
- 没有 export 替代。内置表继续提供零配置默认角色；主路由不可用时仍由启动期备用链解析，`doctor` 显示实际路由；设置 → 角色配置继续展示整张生效表并保存面板覆盖。需要机器可读 JSONC 留档或比对时，本版本不再提供生成入口。

### Fixed

- Host 同值判断把遗留 `readonly` 是否存在纳入比较，`true` / `null` 的单独变化不再被吞掉迁移提示；相同角色表从内置切到 settings 时也会更新 `configSource`，composing 尾随使用同一套「同表且同来源」判断。
- `doctor` 读取快照时保留 `normalizeReport` 已发现的缺字段、非对象条目异常，再追加文件级提示；这些提示经文本渲染可见，不额外增加 unhealthy 计数。
- `link:deps` 可安全改指悬空或异目标软链，真实目录仍不覆盖；失败计入汇总且不再误报「无需改动」。模块只在直接执行时运行 `main()`，import 不改链接、不打印汇总。
- 设置面板未接管时忽略残留 roles；冲突但非 dirty 的草稿可以放弃，且本地放弃不受 writable 限制。修正状态点 tone、provider 缺口颜色、统计 tab 的 mount/unmount 复位，并在 client scope 回收时 dispose controller，避免监听器与迟到统计读取残留。
- 统计 Remote 在独立子 fiber 中创建 service 并注册 endpoint，等待激活结果；清理幂等回收同一 fiber。构造或注册失败、同 context 重装与父 fiber 卸载均不遗留自有 service/endpoint，也不删除预先存在的外部 endpoint。

### Changed

- 中英品牌 banner 更新为 analyst / planner / coder / reviewer / scout / vision / fallback 七角色版本，不含 scribe；两张均为 1600×520 WebP。
- 删除 README 中过期的设置面板截图，不再随 npm 包发布；中英品牌 banner 保留。
- README 中英版本号、badge URL 与 alt 统一到 0.18.0，测试改为读取 `package.json` 的版本，避免下次发布漂移。
- 统计写盘防抖文案按实际 `1000ms` 改为「1 秒 / one-second」；中文设置页词典同步，英文词典维持不带时长的原表述。

### 验证

- `npm test` 303 passed（本轮审计施工前为 288）。新增/反转回归做了 24 个单点破坏，均以 exit 1 验红；恢复实现后 `npm test` exit 0。Stats Remote 另用本机 Cordis 4.2.0、TypertRemoteService 与 TypertRegistry 跑真实所有权回归。
- `npm run build:client` 已重建 `lib/client.js`，产物包含本轮 client 行为、样式与词典变更，不再只是版本号变化；`git diff --check` 通过。
- 2026-12-17 浏览器实机使用 `dsh-browser-playwright-codex@0.9.1` 携带的 Playwright，在现有 `http://127.0.0.1:3080` 登录并打开设置 → 角色配置：DOM 显示 v0.18.0 与 analyst / planner / coder / reviewer / scout / vision / fallback 七角色，无 scribe；统计 tab 可打开并显示真实累计 51、真失败 1、活跃 6/7，随后返回角色配置。
- UNVERIFIED：真实宿主命令面板、故障注入、其它宿主/浏览器版本。上述浏览器实机只覆盖当前宿主版本的设置与统计路径。

`/rolegroup init` and its JSONC exporter are removed with no export replacement. Built-in defaults still cover zero-configuration use, startup fallback resolution and `doctor` still expose actual fallback routes, and the settings panel still shows and edits the effective table; `stats`, `work`, and `/rg` are unchanged.

The audit fixes legacy-`readonly` warnings and config-source-only updates, preserves normalization anomalies in `doctor`, and makes `link:deps` safe for dangling links and side-effect-free on import. The settings panel now ignores inactive leftover roles, allows local discard of non-dirty conflicts, clears statistics state on unmount, and disposes its controller with the client scope. Statistics Remote owns its service and endpoint through an awaited child fiber with idempotent cleanup. Both banners show the seven current roles, README version badges follow `package.json`, and the documented write debounce is one second. The stale settings-panel screenshot is removed from both READMEs and the npm package. 303 tests pass; 24 targeted mutations were confirmed red and restored. A live check of the existing 3080 host used Playwright from `dsh-browser-playwright-codex@0.9.1`: the v0.18.0 settings DOM listed the seven current roles without scribe, and Usage stats showed 51 cumulative calls, 1 true failure, and 6/7 active roles. The real Host command palette, fault injection, and other Host/browser versions remain UNVERIFIED.

---

## [0.17.0] — 2026-12-15

### Breaking

- 最低 dsh 提升到 `0.3.0-rc.1`；`0.2.x` 不再支持。

### Fixed

- 模型目录改用 `remote.models.catalog()`，修复 dsh 0.3.0-rc.1 上设置页「角色配置」的目录拉取失败；不再调用已移除的 `remote.session.modelCatalog()`。
- 角色公告明确所有角色子会话均可由父会话用 `send_message` 续作，Team-compatible 仅表示保留 control 工具并能主动联系其它会话；persona、agentPresets 与默认 preset 的诊断不再归因旧版本。

The minimum DSH version is now `0.3.0-rc.1`; `0.2.x` is no longer supported. The settings panel loads its model catalog through `remote.models.catalog()`, fixing catalog fetch failures on DSH `0.3.0-rc.1`. Role announcements now state that every role child can be continued by its parent via `send_message`; Team-compatible only retains the control tool for proactive messages. Runtime diagnostics no longer blame older DSH versions for persona, agentPresets, or base-preset failures.

---

## [0.16.0] — 2026-12-09

### Added

- `/rg` 与 `/rolegroup work` 接收 composer 图片与文件附件：原附件块按提交顺序随委派指令注入主会话；指令新增附件清单（显示名、类型元数据、经执行环境映射的宿主路径），主模型可把路径逐字写进子角色简报，text-only 主路由下清单是图片元数据与地址的唯一来源。纯附件调用可省略任务文本，先依据附件澄清意图。doctor/init/stats 等子命令不接收附件，handler 自拒且 composer 保留原件。
- 角色调用统计：装配期经 `tools/result` 分桶计数（成功/真失败/用户取消/嵌套委派拒绝/未知工具，嵌套按调用方深度判定、不靠错误码），记录生效路由分布（主路由/备用降级/重组装未知）与首次/最近使用时间；`~/.dsh/plugins/dsh-rolegroup/stats.json` 本机持久化（防抖+串行+原子写，写失败降级内存继续），重载与重启保留 statsEpoch 与计数。`/rolegroup stats` 输出同一份内存统计。
- 设置页「角色配置」新增「角色配置｜使用统计」分段 tab：四项总览、按次数降序的两行式角色行（模型 chip/真失败/历史降级/相对时间/占比条）、失败与噪音分桶明细、主路由与备用降级分布；进入拉取一次、保存后重拉、可手动刷新；已移除角色灰显历史；草稿跨 tab 保留，保存条只在配置 tab；宿主 token 双主题自适应，560px 内容区零横向溢出。数据经零参 `src-json` Typert Remote `rolegroupStats/read`（owner-only，非 HTTP 路由）读取，旧主机无 typert 面时退化为命令面。

### Changed

- `/rolegroup` 注册元数据 `input.hint` 改为 `[doctor|init|stats|work]`，description 加入「调用统计」。

### 验证

- `npm test` 288 passed（基线 241）；附件与统计的新增断言逐项定点破坏验红后恢复；probe 临时件（fixture 端点/面板）全部移除，连续两次构建产物哈希一致。
- 附件实机：视觉主路由（k3.1-pro）与 text-only 主路由（qwen4-max）各跑通「/rg 带图委派」；text-only 下主模型逐字收到 sha8 占位、清单路径委派 vision 读无扩展名存储对象成功；文件委派 coder 读标记成功；doctor/init 带附件统一错误且原件保留；纯附件短/长两路径均放行；注入消息 context 节点附件块显示为通用 JSON 块（不影响模型输入）。
- 统计实机：Typert 手写通道经 cordis 白名单失败→`ctx.get` 修复→复验 `formal.ok=true / fixtureEqual=true`；真实委派计数与 stats.json、`/rolegroup stats` 一致；插件停用/启用后 statsEpoch 与计数保留；实机嵌套委派拒绝计入嵌套桶且真失败为零；草稿跨 tab 保留；浅/暗双主题截图。
- UNVERIFIED：liveshare viewer 实机拒绝（按上游固定动作清单推导自动拒绝）、其它 DSH 版本、取消/未知工具/uncoded 失败的实机构造（离线已验）、engines 精确下限 0.2.1-rc.1 的附件能力（0.2.0-rc.2 与 0.2.1-rc.2 tarball 夹逼证据）。

`/rg` and `/rolegroup work` accept composer images and files: original blocks are injected with the delegation directive, which now carries an attachment manifest (display names, type metadata, execution-environment-mapped host paths) so child roles receive verbatim paths in their briefs — the only metadata/address channel on text-only main routes. Attachment-only calls are allowed and clarify intent first; other subcommands refuse attachments without dropping the composer draft. New per-role usage stats: tools/result bucketing (success/true failure/cancelled/nested-by-caller-depth/unknown tool), route distribution with fallback tracking, durable stats.json (debounced serial atomic writes), `/rolegroup stats`, and a segmented "Usage stats" tab in Role Settings fed by a zero-arg src-json Typert Remote (`rolegroupStats/read`, owner-only, no HTTP route), degrading to the command on older hosts. 288 tests pass with per-assertion break-and-restore falsification; attachment and stats flows verified live on both vision and text-only routes.

---

## [0.15.2] — 2026-12-04

### Fixed

- 设置页导航图标恢复为插件图标：`settings.section.icon` 改为 `slots.inject` 等 shell 声明后再注册，此前直接注册未声明槽会 throw、整个运行期回退成默认齿轮。
- 已保存自定义角色改名后详情页跟随新名字，不再弹回卡片墙；草稿被丢弃时仍回列表。
- 卸载撞上在飞注册不再留孤儿 preset（early effect 置 disposed，注册链在 await 后自检回收）；剪枝终验与重组装共用串行锁，终验期间到达的变更只记账、不与 finalize 并发。
- 「恢复官方推荐」补 revision 栅栏，提示文案明示会丢弃未保存修改；`/rolegroup init` 改为导出面板生效表而非内置表。
- 零推理档位模型带存量非法 effort 时，档位字段可见可清，不再「保存被拦却无处修改」。
- 模型目录拉取失败的 provider 视为「未知」而非「未注册」，一键补齐不会误改其绑定。
- 自定义角色 personaFile 读取失败回退通用 persona（不再变 undefined）；空白串 reasoningEffort 归一为缺省，不再拖到注册期才报错。

### Changed

- 路由下拉改自绘 chevron（关闭原生箭头、固定右侧 12px），两列间距 12→16px，箭头不再贴着相邻列标签。
- 进/退详情焦点落到可见元素（详情标题/原卡片），新增角色先展开高级区再聚焦工具名；卡片可访问名并入「自定义/已修改/需修正/目录外」状态，卡片容器加 role=group。

### 验证

- `npm test` 241 passed；新增接线锁（真 controller face）、pendingAdd 中间帧、catalog 异常态渲染、save/discard/restore 闭环、M1、fill-failures、空白 effort、词典反向锁，逐条在旧实现上验红。
- 真机 800×800 亮/暗：导航图标恢复、卡片→详情→返回、改名跟随；`lib/client.js` 已重建。
- UNVERIFIED：其它 DSH 版本、≤460px 真机、焦点落点的读屏实测。

The nav icon registers through slots.inject so it no longer falls back to a gear; renaming a saved custom role keeps the detail open; teardown reclaims in-flight presets and prune serializes with recompose; restore gains a revision fence and init exports the effective panel table; a zero-effort model with a stale effort value now shows a clearable field; providers that failed to fetch are not auto-rewritten; selects use a custom chevron and navigation moves focus to visible elements.

---

## [0.15.1] — 2026-12-03

### Changed

- 设置页「角色配置」改为按 provider 分组的两列角色卡片墙；点卡片进入独立编辑页，返回列表保留草稿。
- 保存条在列表与详情共用，贴底显示，只在有未保存修改或保存反馈时出现；新增角色直达详情，放弃未保存的新角色回到列表。

### Added

- 卡片展示 provider 色头像、角色名、模型与备用链数；详情页显示完整主路由、分节表单与默认收起的高级设置。
- 窄容器（≤460px）卡片墙降为单列；暗色沿用 dsh 主题 token。

### Fixed

- 保存条不再用 absolute 钉在卡片末端（短页面会悬空），改为 sticky 贴底，并用卡片最小高度铺满设置页。
- 放弃新增角色后回到卡片墙，不再落到上一个内置角色的详情。

### 验证

- `npm test` 228 passed（基线 220）；连续两次 `npm run build:client` 产物一致。
- 真机 800×800 亮/暗验证：卡片墙、进入详情、返回保留草稿、列表与详情脏态保存条、新增→详情、放弃→列表；README 截图同步。
- UNVERIFIED：其它 DSH 版本、460px 以下真机截图。

Cards are grouped by provider on the settings page; clicking one opens a standalone editor and returning keeps drafts. The save bar is shared by both views, sticks to the bottom, and appears only with unsaved changes. Adding a role opens its editor, discarding it returns to the list, and the panel no longer anchors the save bar to the card bottom.

---

## [0.15.0] — 2026-12-01

### Added

- 新增按角色开启的 `teamCompatible`，默认关闭；设置面板可按角色勾选，保存后对新会话生效。需要 Team 消息或共享任务的角色可开启，角色仍不能再派生子会话。
- `/rolegroup init` 的 JSONC 快照导出显式 `teamCompatible:true`；缺省或 `false` 省略该键。

### Changed

- 开启 Team 兼容的角色使用 control-only 委派配置；`team_task_*` 是否出现由 Host 按根会话 Team mode 决定，插件不会自动开启根会话 Team mode。

### Fixed

- 默认 Agent 预设缺 control 时仅该角色注册失败，日志给出具体原因，`/rolegroup doctor` 报告该角色失败，其它角色继续；非法 `teamCompatible` 值不再被面板投影静默丢弃，仅跳过对应角色。
- 角色标签省略「角色：」前缀以减少模型名截断，委派标题与完整路由语义不变。

### 验证

- `npm test` 220 passed；连续两次 `npm run build:client` 产物一致；`git diff --check` 与 `npm pack --dry-run` 通过。
- DSH 0.2.2-rc.5 隔离实例验证 Team 核心链路：共享任务 claim/complete、lead reassign、child→lead 消息、角色不能再派生子会话，以及 `minimal` 失败与 `standard` 恢复；面板保存/刷新和中英帮助通过。
- UNVERIFIED：其它 DSH 版本、headless/SDK、浏览器 console。

Adds opt-in per-role Team compatibility, a settings checkbox, and init export of explicit `teamCompatible:true`. Enabled roles use control-only delegation with Host-gated shared-task tools; missing control or invalid values fail at role scope with diagnostics instead of silent loss or partial registration.

---

## [0.14.0] — 2026-11-30

### Breaking

- 内置 `scribe` 并入 `coder`，默认角色从 8 个降为 7 个；`coder` 的 `kimi-coding/k3.1-pro` 主路由与原备用链不变。文档回填、报告、spec 维护也走 `coder`；纯文档任务以简报为规格，简报须给目标文件、事实来源与风格要求，不再要求独立计划文件。
- 升级到本变更后，零覆盖与「恢复官方推荐」回落到 7 个内置角色。已保存的旧整表不会被自动改写：其中的 `scribe` 作为自定义角色保留，路由、persona、summary 与备用链不变；旧 coder persona 不自动更新。本次不新增 `scribe` 永久废弃警告，也不自动迁移配置。

Built-in `scribe` is merged into `coder`, reducing the default roster from eight roles to seven while keeping coder's model route and fallback chain unchanged. Documentation work now uses `coder`; a documentation-only brief is the spec. Saved legacy tables are not rewritten: their `scribe` rows remain custom roles, and old coder personas stay intact.

---

## [0.13.0] — 2026-11-26

### Changed

- 设置页改为「角色列表 + 单角色编辑区 + 常显保存栏」，切换角色保留整张草稿；配置来源、角色来源和未保存修改分开显示。
- 备用路由按配置顺序只读展示，空链有说明；主路由仍保留目录外的旧值。
- 新增角色后选中并聚焦工具名；逐行标记修改，自定义角色可从列表或编辑器删除，内置角色没有删除入口。
- `analyst` 内置绑定从 `qwen3.8-max` 更新为 `qwen4-max`；在本机 harness 完成事实核验与设计评审对照后换绑，未观察到质量回退。
- README 中英两版改用本地化品牌 banner + 徽章 + 目录 + 功能概览；设置面板截图裁掉左侧导航后放进 §5，`assets/banners` 与 `assets/screenshots` 随 npm 包发布。

### Fixed

- 保存或恢复官方推荐失败时保留草稿并退出保存中状态；显式空 `fallbackModels` 在面板与 section 映射间不再被补成内置链。
- 设置面板 clean 状态的禁用保存/放弃增加高特异度 `not-allowed` 光标（不再被通用 `cursor: default` 覆盖）与悬停说明，提示改为「没有未保存修改；改任意字段后可保存」，避免把禁用误判为按钮失效。
- 新增、删除、重命名、外部快照更新后的选中项始终指向可见角色；补齐字段标签、错误关联、键盘焦点和窄屏布局。
- summary 使用独立阅读高度并保留纵向 resize 与滚动条 gutter；主路由按容器 auto-fit，避免窄右栏固定三列截断完整值。禁用保存按钮不再叠 50% 透明，修改徽标正文与 warn 边框分开使用宿主 token。
- 布局断点改为按**卡片容器宽度**（容器查询）而不是视口宽度。设置弹层正文只有约 600px，而视口约 1400px，原先按视口写的窄屏规则永不触发，编辑器被挤到约 290px。现在窄容器下改为「角色条在上、全宽编辑器在下」，角色标签隐藏冗余的「内置角色」chips、摘要按内容自适应高度（`field-sizing`，不支持时回落 140px）。

### 验证

- `npm test` 200 passed（新增 README 图片引用断言）；`npm run build:client` 在 UI 改动后成功，`git diff --check` 通过。新增 4 组行为回归，并在既有用例中补充 restore guard、嵌套 button 和真实 bundle 视觉结构断言。
- 2026-11-27 analyst 换绑门槛：`qwen3.8-max` / `qwen4-max` 各跑事实核验 1 次、设计评审 1 次；启动报告确认候选实际走 `qwen4-max`、无降级。两版判定与引用均合格，候选额外完成只读运行时复核，并识别零覆盖跟随与 `reasoningEffort` 清理路径。
- 24 个临时副本 mutation 均被对应断言拒绝，无 surviving。archive 旧实现复核在 T1-1 首个失败即终止，只作为 T1-1 证据；T2/T3/T4 的红来自此前分阶段运行。
- 现有 3080 / dsh 0.2.2-rc.5 验证了 8 角色切换、跨角色草稿与放弃、新增/聚焦样式/本地校验/重命名/删除、备用链、模型切回、中英和 light/dark；全程未做有效配置保存。
- 修复后 2891×1450 真机图确认 analyst/vision 摘要不再截成半行，provider 与模型标签完整显示；新增校验和 light/dark 保存栏的按钮、徽标可读性改善。测试后已放弃草稿并恢复 Light + 中文。
- 容器查询落地后，在 3080 真实设置弹层（正文约 600px）复核：8 个角色一行铺开、编辑器全宽，`qwen-token-plan-cn` / `Qwen3.8 Max` 完整可见，analyst 与 vision 摘要均完整无裁切；证据见内部验收档案（不随仓库公开）。
- UNVERIFIED：1280/768/390 视口与 DOM 几何测量、console、对比度数值、真实保存/恢复成功及真实写入失败/冲突；离线用例覆盖这些状态机路径。

The settings section now uses a role list, a single-role editor, and an always-visible save bar. Drafts survive
role switches and failed writes; source and modified states are separate. Fallback chains are read-only in
configuration order, explicit empty chains round-trip, and legacy routes remain available. Selection repair,
field accessibility, keyboard focus, and narrow layouts are covered by offline render tests. Summaries have
room to read, route fields wrap by container width, and disabled actions and modified badges stay legible.
The bilingual READMEs now use a localized hero banner, badges, a table of contents, and a cropped settings-panel screenshot in §5. Disabled Save/Discard actions now explain that an edit is required. The analyst built-in binding moves from qwen3.8-max to qwen4-max after a same-role fact and design comparison; the startup report confirms qwen4-max ran without fallback.

---

## [0.12.2] — 2026-11-20

### Fixed

- 角色公告此前写「角色不继承你的上下文」，容易把「不继承父会话对话」误读成「没有 AGENTS.md 和技能目录」。
  现明确：角色不继承父会话的对话历史或已加载的技能正文；项目指令与技能目录由角色 preset 按子会话 cwd
  重新组合，简报仍须自包含。README 中英同步澄清。

### Added

- 新增两条离线回归断言：① 角色 preset 保留 `agent-instructions`、`skill-filesystem` 和 `tool-skill`，只剔除
  delegation 组；② 公告逐字保留上述上下文边界。
- README 中英新增「与规格驱动工作流配合」用法：OpenSpec 的 `status` / `instructions apply` 输入如何交给
  coder、并行 coder 时主会话独占任务状态勾选、`validate` 不能替代 verify 或 specs diff。这里记录的是使用约定，
  不是新增 OpenSpec 集成功能。

### 验证

- `npm test` 160 passed；`npm run build:client` 重建成功；`git diff --check` 通过。
- 证伪：临时过滤 `tool-skill` → preset 断言变红；临时改回公告旧句 → 公告断言变红；恢复后全绿。
- 独立 reviewer 核对无阻塞项；其指出的 `changeRoot`（来自 `status`）与 `contextFiles` / 任务位置（来自
  `instructions apply`）归属问题已修正。

Clarifies that role children do not inherit parent conversation history or loaded skill bodies, while project
instructions and skill catalogs are recomposed from the role preset for the child cwd. Adds regression coverage and
bilingual guidance for specification-driven workflows.

---

## [0.12.1] — 2026-11-19

### Fixed

- **实例配置不再携带已退役键 `modelSelectionSettings`**（dsh 0.2.2-rc.5 核对，2026-11-19）。该键在
  0.2.1-rc.1 起被上游改名为 `modelSelection`（升级指南
  `docs/upgrade-guide/v0.2.1-rc.1/subagent-control-tools/guide.md:12`），
  rc.5 的 schema 对旧键名**不消费也不报错**——传 `true` 也不会开启调用期路由字段。此前它一直躺在
  `buildInstanceConfig` 里，靠 schemastery「未知键原样保留」侥幸无害；现删除，行为不变（缺省即 false）。
- 注释与文档同步：`lib/index.js` / `lib/roles.js` 头注中关于 `install(ctx, undefined)` 站立式组合、
  `assertAllowedModelSelection` 白名单的说法改为按 rc.5 契约措辞（`modelSelection` 缺省 false → 不暴露
  调用期路由字段）。

### Changed

- README 中英「本机实测」版本改为 0.2.2-rc.5（`engines.dsh` 保持 `>=0.2.1-rc.1`）。
- **设置页导航图标改用官方 `settings.section.icon` 槽位注册**（rc.5 新增，contract/slots.d.ts:85），
  替换旧的「data 属性 + scoped CSS mask」装饰 hack；registration id = section id（`rolegroup`）。
  组件是 settings-nav-icon.js 导出的真 React 组件（顶层 `import * as React from 'react'`——client
  环境不存在全局 React 注入点，第一版那么取导致图标渲染为空，2026-11-19 截图实证后修复）；
  `index.js` 经动态 import 取 NavGlyph 并 catch 兜底。**低版本 dsh（< rc.5）上该注册无消费方 =
  静默 no-op**，其余功能不受影响，故 engines.dsh 维持 `>=0.2.1-rc.1`；README 中英头部各加一行说明。
  浏览器验收通过（2026-11-19 用户确认图标出现）。
- 新增两条部署树断言（`tests/smoke.mjs`）：① `buildInstanceConfig` 的输出经 rc.5 真实 Config schema
  逐字段解析通过且不含退役键；② 旧键名即使传 `true` 也不改变 `modelSelection` 缺省语义（no-op 锁定）。
  证伪：把 `modelSelectionSettings: false` 塞回实现 → 第 ① 条红。
- 图标迁移的断言：svg 描述 + size 回落、createElement 展开计数、退役字符串卫生检查、
  gating 用例改按槽位名分流 + __dshRgStubImport 桩通道（node 不加载 react 依赖模块）。AGENTS.md 坑清单同步改写。

### 验证（0.2.2-rc.5 真机）

- 启动报告 8/8 注册，`failed` / `invalid` / `problems` 全空（`~/.dsh/plugins/dsh-rolegroup/last-startup.json`，2026-11-19T02:37:33Z）；
- schemastery 软链指向部署树 3.19.0，`npm run link:deps` 输出「无需改动」；
- `npm test` 158 passed；`npm run build:client` 重建产物含 `require("react")` 与 icon 槽位注册；
  浏览器实测图标出现（2026-11-19）。

### 核对过的升级项（均不适用）

`v0.2.2-rc.4/web-search-deepseek-model-default`（只改 web 搜索默认提供方）、
`v0.2.2-rc.3/deepseek-refusal-code`（错误码改名，插件不消费）。委派、Agent Preset、settings、
manifest、schemastery 五个依赖面逐项对照 rc.5 安装版源码核验，契约全部存活。

Removes the retired `modelSelectionSettings` key from instance configs (renamed to `modelSelection`
upstream since 0.2.1-rc.1; rc.5's schema ignores it silently). Behavior unchanged — the default is
already false. Adds two deployment-tree assertions that parse our instance config through the real
rc.5 Config schema and pin the retired key as a no-op. Updates the verified-on version in both READMEs
to 0.2.2-rc.5.

---

## [0.12.0] — 2026-11-16

### Added

- 新增 `/rg <任务>` 命令（`/rolegroup work <任务>` 长别名）：向主会话注入一条
  `source.kind='rolegroup'` 的委派指令；只主会话可用，子会话拒绝；不点名具体角色，按在册公告选择。

### Changed

- 角色委派方法论：`analyst` / `reviewer` / `scout` 的 persona 增加核验纪律（逐字引用、`UNVERIFIED`、
  `PARTIAL` 与 `FALSE` 的区分）；`roleAnnouncement` 增加简报模板、父 agent 规范（子任务结论是输入不是裁决）
  和角色分流（代码定位/事实取证 → scout，带验收标准的收口核对 → reviewer，设计判断 → analyst；
  实现任务已有结构化计划或规格才派 coder，未形成计划的可先派 planner）。
- 依据：2026-11-16 的四臂对照。同一 `analyst` 下，中性简报逐字准确；加了“如果全真就说 5/5 TRUE”的简报
  把 5 条部分成立的命题全判 `TRUE` 并编造引用。完整记录在内部评测档案，不随仓库公开。
- 角色公告明确备用链只在配置提供 `fallbackModels` 时生效，示例路由改为 `kimi-coding/k3.1-pro`，并明确角色工具仅主会话可用。
- coder/planner 去方法论化：内置 persona 不再写死 TDD 与 plans.md；计划/规格路径由调用方简报给出（兼容 openspec
  的 tasks.md、superpowers 的 docs/plans/*.md、changeflow 的 plans/<change>.md），验证节奏以计划描述为准。
  注意传播断点：已在面板保存过角色的用户，其内联 persona 不受内置表变更影响，需「恢复官方推荐」或手动编辑才能切换到新默认。

### Fixed

- 启动期改用备用档后，末次角色公告会按实际路由重发，并列出「已改用备用档」的角色；重挂失败或被 preset
  健康审计剔除的角色不会再同时出现在这条备用档提示里。
- 零在册角色且有降级时，公告只说明当前无角色、列出降级并给出 `/rolegroup doctor`，不再输出空角色列表、
  `fallback` 分流或简报模板；降级段也删去了并不总成立的「其余角色不受影响」。零角色且无降级时公告返回空串。
- provider 已注册但模型未在广告列表的角色，除了启动日志，现在也会在公告中列出「模型未在广告列表」及
  「委派预检可能失败」；降级与该预警可并存，风险条目使用 resolved 实际备用路由，不再错写主路由。
- 修复路由解析返回角色副本后按对象 key 回收导致的 fiber/preset 残留；重挂失败立即按 toolName 从有效角色
  剔除并回收资源，后续审计 reject/timeout 不再把它留在 registered，也不影响其他健康角色。
- 修正公告的备用链与证据要求：不再声称所有角色都有备用链；代码、运行、图片与外部事实分别要求文件:行号、
  命令与输出、区域/坐标和原始来源，无法复现的按 UNVERIFIED 处理。
- 文档修正与精简：源码首装改为 `npm install --omit=peer` → `link:deps`，analyst 示例回到
  `qwen3.8-max`，vision 备用链说明补齐账号档；删除过期的测试数量，合并重复安装说明并压缩 doctor 正常示例。

### 验证

- `npm test` 154 passed；
- `npm run build:client` 连跑两次，产物 hash 一致（构建确定性）；
- 真实 DSH 中 `/rolegroup doctor`：重载前后均 8 个角色在册，`failed` / `invalid` / `problems` 为空；
- 一次 `/rg` 实际委派：命中 `fallback`，返回了包名与版本；
- 插件停用再启用后，启动报告的时间字段有更新。

截至定版时尚未执行 `npm publish`。

### English summary

Adds `/rg` for role-based delegation from the main session. Changes delegation verification discipline
(verbatim citations, evidence requirements per fact type) and makes coder/planner methodology-neutral so
callers pass their own plan or spec paths. Fixes lifecycle cleanup (no leftover fiber/preset when
re-registration fails), warnings that now report the actual fallback route, and role announcement text that
no longer overclaims fallback chains or hides degradation states. Also corrects and trims the bilingual
installation, model, and diagnostics documentation.

---

## [0.11.7] — 2026-11-13

发布前把文档过了一遍，清掉最后几处"旧世界"残留（都不影响行为）。

### Changed

- README 中英的致谢段不再提"JSONC 配置格式"（配置文件层已删）；
- AGENTS 架构地图把 `settings-table.js` 的职责从"section ↔ 文件配置"改为"section ↔ 面板覆盖表"；
- AGENTS 的剪枝说明改为"沿链降级到 `deepseek-account` / `deepseek-official`"（链首已是账号）；
- 删掉测试文件里一段描述已删除测试的孤儿注释（还在讲"整层择一"）。

---

## [0.11.6] — 2026-11-13

第一次用 `dsh-browser-playwright-codex` 在真浏览器里点了一遍设置页（隔离 profile，不动用户配置）。

### Fixed

- **「推理档位」把"模型不可用"说成"该模型不支持"**：目录里没有该模型（凭据缺失 / provider 未注册）时
  `modelInfo` 存在但 `available === false`，代码却断言它不支持推理档位。现在分两种：`available === false`
  显示「模型不可用」，只有目录明确声明无档位时才说「该模型不支持推理档位」。

### 验证（浏览器实测，dsh 0.2.2-rc.3 + dsh-browser-playwright-codex 0.8.3）

- 官方推荐态：状态行「当前生效：官方推荐（内置表）」、8 行、`保存`/`放弃` 禁用、`恢复官方推荐` 不渲染；
- 新增角色 → 「未保存」+ 两个按钮可用；带空 provider 保存 → 页内「保存失败：请检查标红字段后重试」，
  **未发起写入**；删除该行 → 标记消失；
- 改一行后保存 → 状态变「面板自定义（8 行覆盖）」，`恢复官方推荐` 出现；
- 点「恢复官方推荐」→ 回到官方推荐态，行内容回到出厂值，按钮消失；profile patch 落盘为
  `enabled: true` + `roles: []`；
- 改一行后点「放弃」→ 值回到生效值，「未保存」消失；
- 内层滚动生效：头部与状态行固定、列表独立滚动、动作区固定在底部。

---

## [0.11.5] — 2026-11-13

dsh 升到 **0.2.2-rc.3**（跨了 `0.2.1-rc.3` → `0.2.2-rc.1` 四个升级目录）。按升级文档逐条核对，只命中
两个 subagent 相关变更，都不影响本插件；真机实测也通过。

### Changed

- README 中英的"本机实测"版本改为 0.2.2-rc.3（`engines.dsh` 保持 `>=0.2.1-rc.1`）。
- AGENTS 补充一条坑：dsh 升级后 `link:deps` 若报「已存在且不是软链」，说明本地留着一份旧版 schemastery
  真实副本（这次是 3.18.5 vs 部署树 3.19.0），两边不一致会让 settings 表单行为异常。删掉重跑即可。

### 验证（0.2.2-rc.3 真机）

- 启动报告 8/8 注册，`failed` / `invalid` / `problems` 全空；
- 委派链路实测：`scout` 子会话 header `agentPreset=rolegroup-scout`、depth 1，正常调用 `glob` + `read`
  并返回正确结果，`turn/end: completed`；
- `npm test` 138 passed（含 engines 覆盖断言）。

### 核对过的升级项（均不适用）

`subagent-names`（改的是调用参数与 `list_agents` 行格式，我们不消费）、`subagent-explicit-reasoning`
（要求调用时 provider/model 同时给出；我们把两者写在实例 Config 里，且 `modelSelectionSettings: false`）、
`model-listing-refresh`（我们没有自建列表缓存）、`context-menu` / `css-anchored-menus`（不使用菜单）。

---

## [0.11.4] — 2026-11-13

发布前的干净环境实测：在隔离 DSH_HOME、没有任何 qwen/kimi 凭据的机器上装 0.11.3，**8 个角色只注册了
2 个**，6 个被剪枝。市场审核装的大概率就是这种环境。

### Fixed

- **备用链比主路由严格**：主路由「provider 在册、模型不在广告列表」是宽容的（照用 + 警告），但链上的
  候选会被直接跳过。凭据缺失时模型列表为空，于是整条链不可用 → 角色被剪枝。现在链与主路由同口径：
  记下第一个"provider 在册、模型未广告"的候选并降级过去（带 `warning: 'model-unadvertised'`）。
  同一环境修复后 **8/8 注册、6 个标降级到 `deepseek-account/deepseek-flash`**。
- 剪枝原因、doctor 的修复建议、面板层级说明仍在让用户去改 `rolegroup.jsonc`（v0.11 起已不生效），
  并复述旧的三层优先级。统统改为指向「设置 → 角色配置」/ 两层模型。
- README 的目录表还列着已删除的 `config-info.js`、`config-file.js`。

### Changed

- 官方推荐态下不再渲染灰着的「恢复官方推荐」——与「补齐」按钮同一条规则：没活干就不显示。

### Added

- compose 级断言：干净环境（仅两个 DeepSeek provider、`listModels` 恒空）必须 8/8 在册、`invalid` 为空、
  恰 6 条带 `primary` 的降级记录。证伪：去掉链宽容 → 「2 !== 8」红。
- 断言：剪枝原因不得出现 `rolegroup.jsonc` 且必须指向设置面板；自定义态才渲染「恢复官方推荐」。

---

## [0.11.3] — 2026-11-13

README 大扫除。用户逐条指出哪几段该删：中文从 422 行降到 205 行，英文同比。

### Changed

- 删掉：角色/doctor 那两条卖点、边界段的引导句、"不为旧 dsh 线保留分支"一行、vision 选型依据整块、
  Agent Preset 那段解释、推荐绑定末尾的 provider 提示、§4 的状态表与字段清单、链后的两段说明、
  整个「运行时」块、§5 的全部正文（只留一句指路）、"裸 /rolegroup"与 GUI 粘贴提示、§8 兼容性、§9 常见问题。
- 章节重编号为 1–9（中英同步）。
- 顺手把 doctor 示例里的旧绑定（`k3` / `qwen3.8-max`）改成当前的 `k3.1-pro` / `qwen3.8-flash`。

### Fixed

- `package.json` 的 `files` 原先没有 `MODELS.md`：README 链着它，但 npm 包里没有这个文件。已补
  `MODELS.md` / `MODELS.en.md` / `CHANGELOG.md`。

---

## [0.11.2] — 2026-11-13

`MODELS.md` 收尾。两处因为 v0.11 变成假话的地方（"`rolegroup.jsonc` 会覆盖它"、"`init` 生成配置"），
外加用户要求补的两个场景。

### Changed

- `MODELS.md` / `MODELS.en.md` 重写为：一句说明 + 推荐表 + 两段场景说明——**只有 DeepSeek 时**会降级到
  哪（`deepseek-account/deepseek-flash`，以及怎么把 analyst/reviewer 改到 v4-pro）、**换用自己的
  provider** 时下拉为何只列已注册的（要重启）、以及怎么新增角色、怎么导出留档。
- 删掉"文档镜像"的说法：它现在就是内置默认值的说明，和代码里的表逐字一致。

### Removed

- 行数断言（原来锁 30 行）。用户说得对：行数不是问题，废话才是。改为锁「不得出现内部实现细节」
  （`lib/`、`src/client/`、`mergeRoles`、`fillBuiltinRows` 等）——文档是给用户看的，写源码路径说明
  写错了对象。证伪：往文档里塞一句 `lib/roles.js` → 红。

---

## [0.11.1] — 2026-11-13

用户截图指出：角色一多，顶部那行「当前生效：官方推荐」会被整页滚动带走，看不到。这是我 10-21 做的
反向决策（"滚动交给设置页"），当时角色少，没暴露问题。

### Fixed

- 面板改成官方设置页同款布局：根容器 `display:flex; flex-direction:column; height:100%`，内容区
  `.dsh-rg-scroll{flex:1; min-height:0; overflow-y:auto}` 自己滚，头部与状态行固定，动作区固定在底部。
  不用固定像素高度——换屏幕或调字号都会坏。

### Changed

- `layout/AC-1` 断言反转：从"列表不得设固定高度/不得套滚动"改成"必须有独立滚动容器 + `min-height:0`
  + 动作区在容器外 + 不得用像素 max-height"。证伪：改名去掉容器 → 红；删 `min-height:0` → 红。

---

## [0.11.0] — 2026-11-13

用户说了一句"我们是不是搞复杂了"。复盘之后确认：复杂度来自**两个文件、两套真相**——配置既可以是
`rolegroup.jsonc`，也可以是设置面板写进 profile patch 的那份。这版把文件层整个删掉。

### Breaking

- **`rolegroup.jsonc` 不再是配置来源。** 只保留两层：内置表 + 面板覆盖。存量文件不会报错，但也不会
  被读取；需要的话用 `/rolegroup init` 导出当前绑定留档，再在面板里改。
- **`/rolegroup init` 变成导出器**：只打印当前生效绑定的 JSONC 文本，不写文件。`--write` / `--project` /
  `--diff` / `--force` 一律当作未知子命令报错（不静默忽略）。
- **`/api/dsh-rolegroup/config` 路由已删除**，连同「配置文件」按钮与右侧栏预览。插件现在**不注册任何
  HTTP 路由**，暴露面归零。
- 启动报告的 `configSource` 只剩两态：settings 面板 或 `null`（内置表）；`configError` / `configMtimeMs`
  恒为 `null`（键保留，红线 3「仅加性」）。

### Changed

- 面板状态行两态：**官方推荐（内置表）** / **面板自定义（N 行覆盖）**。未接管时直接用客户端打包的
  `DEFAULT_ROLES` 渲染，不再请求宿主（之前那次"重置后显示旧表"就是因为预填请求被跳过）。
- 动作收敛为三个：保存 / 放弃 / 恢复官方推荐。「回到文件配置」删除——它解决的问题（两个真相）已经不存在。
- **备用链改为账号优先**：`deepseek-account/deepseek-flash` → `deepseek-official/deepseek-flash` →
  `deepseek-official/deepseek-v4-pro`。原来的链只指向 `deepseek-official`（API Key），而多数用户是
  **账号登录**（`dsh-llm-deepseek-account`，dsh-base 自带，目录里还有 v4-pro）。链只允许这两个 provider。
- 「按当前可用模型补齐」在没有缺口时不渲染（以前是灰着，用户会问"为什么点不了"）。

### Added

- 断言：账号 provider 存在时链能降级到它、链上 provider 全不可用仍 fail-loud；未接管时面板不发请求；
  两态投影；`init` 不写文件且旧标志报错。

---

## [0.10.0] — 2026-11-13

设置页的"重置"让人以为回出厂，实际只是退出接管。这版把三个概念在界面上拆开。

### Changed

- 面板顶部状态行改成**三态**，一句话说清现在生效的是谁：`官方推荐（内置表）` / `文件配置` /
  `面板自定义（N 行覆盖）`。原来那句「rolegroup.jsonc / 内置表」斜杠并列，用户分不清命中的是哪层。
- 「重置为文件配置」改名为**「回到文件配置」**，并且只在接管态可用；按钮下方预告落点——有 jsonc 就显示
  路径，没有就写"将回落到内置表"。这个动作的结果本来就取决于用户机器上有没有文件，必须提前说。
- 新增**「恢复官方推荐」**：写 `enabled=true` + `roles=[]`，也就是零覆盖接管。不写任何模型名，
  所以插件以后改内置默认时会自动跟上；比"把 8 行模型名抄进草稿"更不易过期。
- `MODELS.md` / `MODELS.en.md` 重新定位：它们是**内置表（出厂默认）的文档镜像**，不是你当前生效的配置；
  首段明说这一点，并给出"回到这张表"的路径（点「恢复官方推荐」）。面板的层级说明里加了链接。

### Fixed

- 点重置后面板仍显示旧表：`resetToBase` 用 `isTakeover()` 做刷新 guard，而重置瞬间客户端快照还是
  `enabled=true`，于是跳过了重新拉取。改成无条件刷新（2026-11-13 用户实测踩到）。

### Added

- 四条断言（v0.10/AC-1..4）：`restoreOfficial` 只写两个字段且不抄模型名；`exitToFile` 非接管态拒绝、
  接管态**必定**刷新预填（用"mutate 不更新快照"的竞态模拟，证伪时能红）；`projection.mode` 三态正确；
  两个动作的文案不得互相冒充（`exitToFile` 禁止出现默认/推荐/出厂/恢复字样）。
- 状态点只在「面板自定义」态点亮：跟随状态不该看起来像待处理。

---

## [0.9.0] — 2026-11-13

用户问："官方推荐不该就是内置默认吗？为什么不一样？"问得对。我当初把内置默认当成"作者订阅原样"、推荐
另按评测挑，等于让文档去纠正代码。这版把两者合成一个。

### Changed

- 内置默认与官方推荐统一：
  - `planner` / `coder`：`k3` → `k3.1-pro`
  - `reviewer`：`qwen3.8-max` → `qwen3.8-flash`（与 max 同分，取便宜的）
- `MODELS.md` / `MODELS.en.md` 只剩一列「推荐模型」，不再出现 provider 名（同一个模型有多条路由，
  provider 由各人配置决定；`/rolegroup doctor` 看实际值）。
- README 中英 §3 的内置角色表同步成 Kimi K3.1 Pro / Qwen3.8 Flash。

### Added

- 断言：两份 MODELS 的推荐模型必须**逐字等于** `lib/roles.js` 的内置默认；且表里不得出现 `/`
  （写 provider 就算错）。证伪：写回 `k3` 红，写成 `kimi-coding/k3.1-pro` 也红。

---

## [0.8.5] — 2026-11-13

用户读了 `MODELS.md` 之后的反馈：太长，没人会看。他说得对——一份查表用的文档被我写成了评测报告。

### Changed

- `MODELS.md` 从 159 行砍到 17 行：标题、一句说明、三列表格（角色 / 官方推荐 / 内置默认）、两行
  provider 提示。删掉的是开场故事、一句话依据列、测过谁、怎么测的、分数矩阵、暂不推荐、可信度、
  重测触发、英文摘要——这些留在私有档案里，需要时查得到。
- 英文不再塞在同一份文档末尾，单独建 `MODELS.en.md`；`README.en.md` 指向它。
- README 中英的「推荐绑定」段同步压到两句。

### Fixed

- `STYLE.md` 从仓库移除（内容并入本机 `AGENTS.local.md`，已 gitignore）。它是维护者自己的写作笔记，
  没必要公开。注意：v0.8.3 的历史提交里仍有它，按用户决定不重写历史。

### Added

- 断言：两份 MODELS 的角色集合与「内置默认」列必须逐字等于 `DEFAULT_ROLES`；中英推荐值必须一致；
  **单个文档不得超过 30 行**（防止它再长回去）；README 各链各语言版本；仓库里不得再出现 `STYLE.md`。

---

## [0.8.4] — 2026-11-13

文档巡查。起因是改 `MODELS.md` 时顺手数了一下 README，发现它还在说"内置 7 个角色"——vision 加进来已经
好几版了。

### Fixed

- README 中英：doctor 示例只有 7 行（漏了 vision）、"空覆盖表回到内置 7 个角色"、"Agent 预设里多出 7 个"
  三处旧数字；测试项数还写着 156（实际 158）。
- README 中英：删掉「想加一个看图角色」一节——vision 已经内置，那节的示例反而在教用户加一个重复的角色。
  换成了「看图任务怎么用」：把图片路径写进简报、它自己调 `read_image`、换模型时别用纯文本模型、
  换完拿一张有字的图试一下。

### Changed

- 「边界」一段的引导句改成说人话（原来那句"专注是一种选择，也是一条红线"太像宣言）。
- `CONTRIBUTING.md` 补上 `STYLE.md` 的引用，并去掉几处宣言腔。

### Added

- 断言 `models-doc/AC-6`：README 的 doctor 示例角色数必须等于 `DEFAULT_ROLES` 的键数，
  且不得残留「7 个角色」「156 项」这类旧数字。证伪过——把示例改回 7 个，测试红。

---

## [0.8.3] — 2026-11-13

文档改写。用户读完 `MODELS.md` 的反馈是"塑料味有点重"，指的是那种一眼能看出 AI 写的整齐感。

### Changed

- `MODELS.md` 重写：从具体的事讲起（几周前推荐表和代码对不上），而不是先给结论摘要。加粗减到只留
  判据，删掉"三条比表格更有用"这类模板框架，把"我原以为 kimi 会翻车，结果没有"这种真实判断写进去。
- README 中英「推荐绑定」段落同步改写，长度减半；`AGENTS.md` 的版本纪律从命令式清单改成叙述。
- 新增 `STYLE.md`：写作规则与交稿自检。核心是六条——先具体后结论、禁用套话清单、每段至少一个可核
  事实、允许写不确定、句子长短要乱、别把每段收尾成总结。

### Why

同一批内容，结构越整齐越像模板填充。指标是"读完能不能记住一个具体的东西"，不是"看起来专不专业"。

---

## [0.8.2] — 2026-11-13

新增 **`MODELS.md`**：角色绑定模型的权威说明。

### Added

- `MODELS.md`：结论先行表（**官方推荐** vs **内置默认**两列分开）、测过的模型清单、测试方法与样本量
  （105 格 + 8 格 vision）、全量矩阵、在你的机器上怎么用、**暂不推荐清单**、局限与重测触发、英文摘要。
- 明确把 `opencode-go/deepseek-v4-pro` 列入「暂不推荐」：105 格唯一全满分，但属第三方网关且
  **当前性价比不足**（用户 2026-11-13 决定不纳入推荐）。

### Changed

- README 中英 §3 的长表**移入 `MODELS.md`**，只保留三条结论 + 指针——避免同一张表维护两份。

### Fixed

- 新增 4 条防漂移断言（`models-doc/AC-1..4`）：`MODELS.md` 的角色集合与「内置默认」列必须逐字匹配
  `lib/roles.js`、README 中英必须链接它、文档不得链接私有目录、必须记录 v4-pro 的暂缓决定。
  证伪：改错一个内置默认 → 红；删掉 README 链接 → 红。

---

## [0.8.1] — 2026-11-13

文档版：发布**官方推荐绑定表**，依据两轮实测。

### Added

- README（中英）§3 新增「推荐绑定（官方建议）」：8 个角色 × 两档（能力优先 / 内置默认）+ 逐条依据；
  并给出三条比表格更实用的结论——四个角色已到能力天花板（按成本选）、`vision` 不需要旗舰、
  两个要避开的坑（qwen3.7-plus 的结论自相矛盾、Kimi 不写指定产物）。
- 第六轮评测（vision 专项，4 模型 × 2 图像任务 = 8 格）：四模型全对，旗舰无增益；新增事实
  「Kimi K3 也具备视觉」。方法用自写 SVG → PNG 作夹具、逐字匹配，ground truth 不落被测可读目录。

### Notes

- 评测与结论档案仍只保存在本机私有档案库（`zhouxnsz/dsh-rolegroup-archive`，本日已建立异地备份），
  公开面只给结论与依据摘要，不链接私有目录。
- 内置默认绑定本版**不变**：能力优先档依赖第三方网关 `opencode-go`，不适合作为公共默认。

---

## [0.8.0] — 2026-11-13

面板模型统一：**所有角色都显示成普通行**，并顺带修好一个静默丢降级的缺陷。

### Added

- **接管态面板显示整张生效表**：内置表里有、你的覆盖表里没有的角色（例如后来版本新增的 `vision`）
  会自动补成普通行（带内置路由 + 备用链 + persona/摘要），可像其它行一样编辑。
  内置行没有删除按钮（`mergeRoles` 恒以内置为底，删了只会回落内置）；自定义行可删。

### Fixed

- **面板保存不再丢失 `fallbackModels`**：此前面板层刻意不带链，而"显式配置不继承内置链"，
  于是**面板接管后所有面板内的角色都静默失去了降级能力**（主路由不可用 → 直接剪枝）。
  现在 `rolesToSection` / `sectionToFileConfig` / `SECTION_FIELDS` / 客户端 `normalizeRow` 全程携带，
  并用 `parseRouteRef` 校验格式；**历史遗留的无链旧行会在打开面板时自动补回内置链**（面板从不提供链
  的编辑入口，故"缺失"只可能是历史遗留），保存一次即写回。
- 移除了 0.7.0 引入的「继承自内置」只读清单——用户实测两次找不到，等于没做；改为普通行后不再有特例。

### Changed

- 测试标签 `v0.7/AC-*` 与本版新增的 `v0.8/AC-*` 并存（前者是面板可见性方案的首版，后者是统一后的口径）。

---

## [0.7.0] — 2026-11-13

`0.6.1` 之后的下一版本（含新功能与一处 dsh 兼容性破坏）。要求 **dsh ≥ 0.2.1-rc.1**。

### Added

- **角色化委派**：一次定义角色（名字 + 绑定模型 + persona），委派时用角色名，工具名即角色名。
  每个角色 = 一个 `dsh-tool-subagent` 实例 + 一个自动生成的 Agent Preset。
- **内置 8 个角色**：`analyst` / `planner` / `coder` / `reviewer` / `scout` / `scribe` /
  **`vision`（多模态，看图）** / `fallback`。
- **多模态 `vision` 角色**：绑定 `qwen3.8-flash`（依据：作者在 omo 的长期实践 + 项目内 `scout-02`
  子会话 OCR 探针 10/10）。备用链只放 `deepseek-flash`（同样 10/10 且唯一保证注册）；
  明确排除 `MiniMax-M3`（同批 4/10 且编造内容）。persona 内写死「看不清就说看不清，绝不猜测」。
- **模型备用链 `fallbackModels`**：按「主路由 → 备用链」在**启动期**挑第一个可用路由；
  provider 全部不可用时才剪枝。显式配置的角色**不继承**内置链（决策：显式配置不自动降级）。
- **`/rolegroup init`**：按本机**实际可用**路由生成起始 `rolegroup.jsonc`；
  支持 `--write` / `--project` / `--diff` / `--force`（覆盖前备份 `.bak-<时间戳>`），
  写入前做层检查（面板接管 / 项目文件存在时拒绝，避免「写成功但不生效」）。
- **`/rolegroup doctor`**：读启动快照，逐项报告角色绑定与模型可用性，异常给修复建议；
  支持备用档标注、配置年龄提示、模型名近似建议。
- **设置页「角色配置」面板**：可视化增删角色、改 provider/model/persona/摘要/推理档位；
  支持接管/重置、`reasoningEffort` 按模型目录渲染、provider 未注册提示与「按可用模型补齐」、
  **接管态下未覆盖的内置角色以只读清单列出**（不会写进覆盖表，避免丢备用链）。
- **「配置文件」查看器**：loopback 只读路由 `GET|HEAD /api/dsh-rolegroup/config`，
  返回启动时读入的内存快照（不按请求参数读盘）；响应带 `nosniff`。
- **运行时降级可见**：角色被剪枝/注册失败/契约不可用时，系统提示里追加一行「运行时降级」，
  让模型也知道该换角色或告诉用户怎么修（健康时不出现）。
- 中英双语 README/词典；`/rolegroup` 命令帮助。

### Changed

- 配置层语义明确为**整层择一**：settings 面板 > 项目 `rolegroup.jsonc` > 用户 `rolegroup.jsonc` >
  内置表；胜出层 + 内置表补底（「零角色」不可表达）。
- 角色子会话**不可再委派**（`maxDepth: 1`）。实现上剔除的是委派组（`subagent`/`workflow` 等）；
  角色工具因注册在 host 平面仍在子会话工具列表可见，调用会被 `maxDepth` 在运行期拒绝（已知噪音）。
- 面板注册在**设置页一节**（`settings.section`），不再作为插件页卡片——避免被错误归入「官方」组。

### Fixed

- 「配置文件」查看器在面板保存后少报行（快照数据源误用了「客户端原始 section」）。
- doctor 的「配置年龄提示」把已被面板接管的 jsonc 文件年龄算到面板头上。
- dsh 约定缺失时热重组装会清空 `failed[]`，丢失 fail-loud 信号。
- 层语义文档与实现不一致（曾写成「未列出的照旧沿用下层」）。

### Breaking

- **不再支持 dsh < 0.2.1**：0.2.1 起 `dsh-tool-subagent` 拒绝内联 `persona`/`toolFilter`，
  persona 必须由 Agent Preset 承载。旧版本宿主上插件仍加载，但**角色不注册**并打明确警告。
- **`readonly` 字段已移除**（v0.5 起）：工具面白名单表达不了权限边界。
  老配置里残留该字段会得到**迁移提示**；只读请用会话级 permission preset（随委派继承）。

---

## English summary

Next release after the published `0.6.1`, requires dsh ≥ 0.2.1-rc.1. Each role = one delegation-tool instance plus an
auto-generated Agent Preset (persona lives there). Eight built-in roles including a multimodal `vision`
role (qwen3.8-flash; fallback chain limited to deepseek-flash; MiniMax-M3 excluded). Adds startup-time
model fallback chains, `/rolegroup init`, `/rolegroup doctor`, a settings-page panel (with a read-only
"inherited built-in roles" list), a loopback-only config viewer route, and runtime-degradation visibility
in the system prompt. Breaking: dsh < 0.2.1 is no longer supported (upstream rejects inline `persona`),
and the `readonly` field was removed in favour of session-level permission presets.
