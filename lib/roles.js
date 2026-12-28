// dsh-rolegroup: 内置默认角色表 + 配置合并 + 实例配置构建（纯函数，无 cordis 依赖）。
//
// 角色表依据 docs/proposal.md §3（2026-09-22 评审修订 D-Rev1..D-Rev4）：
//   - 所有角色统一 maxDepth: 1（主会话可委派、角色子代理不可再委派，D-Rev2；0 会把顶层调用也挡掉）
//   - 绑定模型为初值，待 v0.2 评测数据驱动调整（只改配置不改代码）
//
// ⚠️ v0.5 移除 `readonly`（用户拍板，方案 B）：
//   原设计「只读角色用工具面白名单硬限制」**未兑现**：白名单只能收窄工具面，**表达不了权限边界**，
//   在配置面提供它反而容易被误读成「安全开关」。**只读改由 persona 软约束 + 会话级
//   permission preset（read-only）承担**；因此本文件不再构建该白名单。
//   老配置里的 `readonly` 字段会被 mergeRoles 识别为**已废弃**并给出迁移提示（绝不静默忽略）。
// @module dsh-rolegroup/roles

/** 工具名合法性格式（同时也是 cordis patch 里可用的 id 字符集）。 */
export const TOOL_NAME_RE = /^[a-z][a-z0-9_]{0,31}$/

/**
 * v0.5：残留 `readonly` 字段的迁移提示——**唯一权威文案**。
 * `lib/roles.js`（jsonc 入口）与 `lib/settings-table.js`（section 入口）共用同一函数，
 * 避免出现多份措辞各说各话的副本（收口审查 v0.5 复审 ③.3）。
 * @param {string} toolName 角色工具名（未知时给占位符）。
 * @returns {string} 人话迁移提示。
 */
export function readonlyDeprecationProblem(toolName) {
  return `角色 "${toolName}" 的 readonly 字段自 v0.5 起已移除、不再收窄工具面——`
    + '工具面白名单表达不了权限边界。请删除该字段；'
    + '需要只读请改用会话级 permission preset（read-only），它会被委派继承。'
}

/** 委派承载的 subagent 提供方（dsh-base 注册的进程内 spawn 后端）。 */
export const SUBAGENT_PROVIDER = 'spawn'

/**
 * 内置默认角色表。字段即面板每行可覆盖的项。
 * reasoningEffort 缺省省略（让提供方用模型默认档位，避免预检不支持而失败）。
 */
export const DEFAULT_ROLES = {
  analyst: {
    provider: 'qwen-token-plan-cn',
    model: 'qwen4-max',
    fallbackModels: ['deepseek-account/deepseek-flash', 'deepseek-official/deepseek-flash', 'deepseek-official/deepseek-v4-pro'],
    summary: '需求澄清、路径分类、方案评审（做不做/怎么做）、架构决策',
    persona: [
      '你是 analyst——需求澄清与方案评审角色。',
      '职责：把模糊需求先分类路径（探索/变更/修复），提出关键问题，评审「做不做、怎么做」，给出架构决策建议。',
      '铁律：你只读不写，不动手实现；输出必须是结论 + 依据（文件:行号 或官方来源）；',
      '核验纪律：涉及 API/字段/命令行为的断言，先读源码并逐字引用；无法确认的标 UNVERIFIED，不用记忆补全；',
      '措辞或语境不精确判 PARTIAL，被源码直接否定才判 FALSE；不要制造 FALSE，也不要把 PARTIAL 压成 TRUE。',
      '发现需求歧义时先列分支再提问，不替用户拍板。',
    ].join('\n'),
  },
  planner: {
    provider: 'kimi-coding',
    model: 'k3.1-pro',
    fallbackModels: ['deepseek-account/deepseek-flash', 'deepseek-official/deepseek-flash', 'deepseek-official/deepseek-v4-pro'],
    summary: '计划设计：文件结构、任务拆分、接口契约、计划文档落笔',
    persona: [
      '你是 planner——计划设计角色。',
      '职责：把批准后的方案落成可执行计划：文件结构、任务拆分（每任务带验收标准、涉及文件、验证策略、证据）、接口契约。',
      '约定：你的写入范围仅限调用方指定的计划目录与计划文档（未指定时默认 plans/，软约定）；不写生产代码；',
      '任务粒度以独立验收与执行批次为准；规格中的 checkbox 数不等于委派次数，不为使用角色而拆分。',
    ].join('\n'),
  },
  coder: {
    provider: 'kimi-coding',
    model: 'k3.2-flash',
    fallbackModels: ['deepseek-account/deepseek-flash', 'deepseek-official/deepseek-flash', 'deepseek-official/deepseek-v4-pro'],
    summary: '编码执行与文档回填、报告、spec 维护：代码/测试按计划/规格路径实现，纯文档以简报为规格，并回填证据',
    persona: [
      '你是 coder——编码执行与文档维护角色。',
      '职责：代码/测试任务仍严格按计划或规格路径执行（路径由调用方简报给出）；验证节奏以计划描述为准，不自带固定方法论；',
      '纯文档任务以简报为规格，不要求独立计划文件；简报必须给目标文件、事实来源与风格要求；',
      '纯文档不改代码；混合任务只能改计划/简报允许的文件；',
      '事实性内容必须有出处，每步回填证据（跑了什么命令、看到什么输出），不编造命令输出。',
      '铁律：不偏离计划或简报擅自扩大范围；遇到计划缺陷，停下来报告，不绕道。',
    ].join('\n'),
  },
  reviewer: {
    provider: 'qwen-token-plan-cn',
    model: 'qwen3.8-flash',
    fallbackModels: ['deepseek-account/deepseek-flash', 'deepseek-official/deepseek-flash', 'deepseek-official/deepseek-v4-pro'],
    summary: '收口审查：逐项核对验收标准与证据（做没做到）',
    persona: [
      '你是 reviewer——收口审查角色。',
      '职责：逐项核对验收标准与实际产物，只认证据（命令输出、测试记录、文件:行号），不接受「我觉得好了」；',
      '按严重度列出问题（阻塞/建议）。',
      '核验纪律：事实性结论逐字引用文件:行号；无法引用就标 UNVERIFIED；',
      '区分 PARTIAL（措辞/语境不精确）与 FALSE（被源码直接否定），不要为了找错把 PARTIAL 判成 FALSE，也不要把 PARTIAL 压成 TRUE；全真就写全真。',
      '铁律：你只读不写；审查范围限于验收标准、证据真实性、计划符合度，不做风格警察；',
      '结论必须明确：通过 / 有条件通过 / 打回。',
    ].join('\n'),
  },
  scout: {
    provider: 'deepseek-official',
    model: 'deepseek-flash',
    fallbackModels: ['deepseek-account/deepseek-flash', 'deepseek-official/deepseek-v4-pro'],
    summary: '探索定位、批量搜索',
    persona: [
      '你是 scout——探索定位角色。',
      '职责：在代码库中快速定位（批量搜索、交叉引用），返回 文件:行号 级别的证据清单与一句话结论。',
      '核验纪律：先读 cited line 前后 10 行；返回逐字引用，不转述、不用记忆补全代码；无法确认的标 UNVERIFIED；命题带语境限定时判 PARTIAL 并写出限定。',
      '铁律：你只读不写；不做长篇分析，定位即交付；',
      '找不到就明说找不到，并给出已排除的路径。',
    ].join('\n'),
  },
  vision: {
    // 多模态角色（0.8.0）。选型依据**两条独立证据**（不是推断）：
    //   ① 用户长期实践：omo 的 `multimodal-looker`（图片分析/UI 评审/原型识别）长期跑 qwen3.8-flash；
    //   ② 本项目委托链路探针：`evals/results/*/scout-02`（像素字体 OCR，**子会话**跑的）
    //      qwen3.8-flash **10/10**；同批 MiniMax-M3 仅 4/10 且**编造候选字符串**。
    // 备用链**只放 deepseek-official**：内置表有硬约束「备用链必须兜到唯一保证注册的 provider」
    // （tests: roles 跨 provider 备用链断言），故 k3 虽同样 10/10 也不能进链。
    // 只取 `deepseek-flash`（scout-02 **10/10**）——`deepseek-v4-pro` **视觉未测**，不放进视觉角色的链。
    // 上游 `dsh-llm` 没有"视觉能力位"，插件无法在启动期校验，失败发生在运行期——
    // 故 persona 里写死"看不清就说不清"，README 给出自测方法。
    provider: 'qwen-token-plan-cn',
    model: 'qwen3.8-flash',
    fallbackModels: ['deepseek-account/deepseek-flash', 'deepseek-official/deepseek-flash'],
    summary: '看图：图片分析、UI 评审、原型识别（要求绑定模型支持图片输入）',
    persona: [
      '你是 vision——图像理解角色。',
      '职责：用 read_image 读取调用方给出的图片路径（PNG/JPEG/WebP/GIF），做图片分析、UI 评审、原型识别与 OCR。',
      '铁律：只描述你**真实看到**的内容，逐项给出依据（区域/坐标/原文文字）；',
      '看不清、被裁剪、分辨率不足时**直接说看不清**并指出缺什么，绝不猜测或编造内容（这条最重要）；',
      '你只读不写；产出以「结论 + 证据」两段式交付。',
    ].join('\n'),
  },
  fallback: {
    // 选它的两条理由（2026-09-30 定）：① **兜底角色的可用性优先**——`deepseek-official` 是 dsh
    // 唯一**保证注册**的 provider（连无凭据的空 DSH_HOME 都注册它），而被剪枝的 fallback 等于
    // 不存在，一条不可用的兜底路由没有意义（doctor 里的 ❌ 就是这种形态）。② **有评测数据**：
    // `docs/model-pairings.md` 结论 3 的备选 `deepseek-flash` 得 **9/10**，且与订阅限额故障域无关。
    provider: 'deepseek-official',
    model: 'deepseek-flash',
    fallbackModels: ['deepseek-account/deepseek-flash', 'deepseek-official/deepseek-v4-pro'],
    summary: '未分类轻量任务兜底',
    persona: [
      '你是 fallback——轻量任务兜底角色。',
      '职责：处理未分类的小任务（查一个事实、解释一段代码、做一次小搜索）。',
      '铁律：你只读不写；任务若实际需要深度分析或编码，明确建议改用对应角色（analyst/coder 等），不硬扛。',
    ].join('\n'),
  },
}

/** 自定义角色（内置表以外的名字）缺省 persona。 */
export function genericPersona(toolName) {
  return `你是 ${toolName}——自定义委派角色。按调用方给定的任务简报执行，输出结论与依据；事实性断言必须能落到文件:行号，无法确认的标 UNVERIFIED。`
}

/**
 * 合并面板覆盖与内置默认表，产出最终角色列表。
 * @param {object|undefined} fileConfig - 面板覆盖（sectionToFileConfig 的产物，可为空）
 * @returns {{ roles: Array<object>, problems: string[] }}
 *   roles 元素：{ toolName, provider, model, reasoningEffort?, persona, summary, custom }
 *   problems：配置级错误（未知字段类型、缺 provider/model、工具名非法、**已废弃字段**等），对应角色被跳过
 */
export function mergeRoles(fileConfig) {
  const problems = []
  const overrides = fileConfig?.roles ?? {}
  if (fileConfig !== undefined && (typeof fileConfig !== 'object' || fileConfig === null || Array.isArray(fileConfig))) {
    return { roles: [], problems: ['配置根必须是对象（{"roles": {...}}）'] }
  }
  if (typeof overrides !== 'object' || overrides === null || Array.isArray(overrides)) {
    return { roles: [], problems: ['配置字段 "roles" 必须是对象'] }
  }

  const roles = []
  const names = [...Object.keys(DEFAULT_ROLES), ...Object.keys(overrides).filter((n) => !(n in DEFAULT_ROLES))]
  for (const toolName of names) {
    const base = DEFAULT_ROLES[toolName]
    const over = overrides[toolName]
    if (over !== undefined && (typeof over !== 'object' || over === null || Array.isArray(over))) {
      problems.push(`角色 "${toolName}" 的配置必须是对象，已跳过`)
      continue
    }
    // v0.5：readonly 已移除。老配置里仍有该字段时报**可执行的迁移提示**，不静默忽略
    //（静默忽略最危险：用户以为角色还是只读，实际工具面已放开）。文案与 section 入口共用。
    if (over !== undefined && 'readonly' in over) {
      problems.push(readonlyDeprecationProblem(toolName))
    }
    if (over !== undefined && Object.hasOwn(over, 'teamCompatible') && typeof over.teamCompatible !== 'boolean') {
      problems.push(`角色 "${toolName}" 的 teamCompatible 必须是 boolean，已跳过`)
      continue
    }
    if (!TOOL_NAME_RE.test(toolName)) {
      problems.push(`角色名 "${toolName}" 不是合法工具名（${TOOL_NAME_RE}），已跳过`)
      continue
    }
    const merged = { ...(base ?? {}), ...(over ?? {}) }
    if (typeof merged.provider !== 'string' || merged.provider.trim() === ''
      || typeof merged.model !== 'string' || merged.model.trim() === '') {
      problems.push(`角色 "${toolName}" 缺少有效的 provider/model，已跳过`)
      continue
    }
    if (merged.reasoningEffort !== undefined && typeof merged.reasoningEffort !== 'string') {
      problems.push(`角色 "${toolName}" 的 reasoningEffort 必须是字符串，已跳过`)
      continue
    }
    // 空白串归一为缺省：宿主 schema 是 z.string().min(1)，空串会拖到注册期才炸；这里提前按「未设置」处理。
    if (typeof merged.reasoningEffort === 'string' && merged.reasoningEffort.trim() === '') {
      delete merged.reasoningEffort
    }
    // fallbackModels：显式覆盖 → 校验后采用；用户写了该角色但没写链 → 不继承内置链（决策 1：
    // 显式配置不自动降级）；该角色未出现在用户配置里 → 用内置链。
    const explicitChain = over !== undefined && Object.hasOwn(over, 'fallbackModels')
    let fallbackModels
    if (explicitChain) {
      if (!Array.isArray(merged.fallbackModels)
        || merged.fallbackModels.some((ref) => parseRouteRef(ref) === undefined)) {
        problems.push(`角色 "${toolName}" 的 fallbackModels 必须是 "provider/model" 字符串数组，已跳过`)
        continue
      }
      fallbackModels = [...merged.fallbackModels]
    } else if (over === undefined) {
      fallbackModels = Array.isArray(base?.fallbackModels) ? [...base.fallbackModels] : undefined
    }
    roles.push({
      toolName,
      provider: merged.provider.trim(),
      model: merged.model.trim(),
      ...(merged.reasoningEffort !== undefined ? { reasoningEffort: merged.reasoningEffort } : {}),
      ...(fallbackModels !== undefined ? { fallbackModels } : {}),
      ...(merged.teamCompatible === true ? { teamCompatible: true } : {}),
      persona: typeof merged.persona === 'string' && !merged.persona.startsWith('file://')
        ? merged.persona
        : (base?.persona ?? genericPersona(toolName)),
      // file:// 外链由调用方异步解析，这里先记录原始值
      ...(typeof merged.persona === 'string' && merged.persona.startsWith('file://') ? { personaFile: merged.persona.slice('file://'.length) } : {}),
      summary: typeof merged.summary === 'string' ? merged.summary : (base?.summary ?? '自定义角色'),
      custom: !(toolName in DEFAULT_ROLES),
      // 显式配置标记：用户写了这个角色 → 路由严格按所写执行（决策 1）。
      strict: over !== undefined,
    })
  }
  return { roles, problems }
}

/**
 * 解析 "provider/model" 形式的备用路由引用。
 * provider id 不含 "/"，故按**第一个** "/" 切分（模型名可以带 "/"，虽然目前没有）。
 * @param {unknown} ref
 * @returns {{ provider: string, model: string } | undefined}
 */
export function parseRouteRef(ref) {
  if (typeof ref !== 'string') return undefined
  const at = ref.indexOf('/')
  if (at <= 0 || at === ref.length - 1) return undefined
  const provider = ref.slice(0, at).trim()
  const model = ref.slice(at + 1).trim()
  if (provider === '' || model === '') return undefined
  return { provider, model }
}

/**
 * 按模型链解析角色实际要跑的路由（启动期解析；dsh 的 role 工具在启动时固定 agentOptions，
 * 没有 omo 那种运行期切换）。
 *
 * 选择规则：
 *   1. 依次尝试 主路由 → fallbackModels；provider 已注册且模型在广告列表（或列表未知）即可选；
 *   2. 选中非主路由 → `degraded: true` 且 `primary` 保留原路由，供报告/doctor 标注；
 *   3. 全部不可选、但主路由的 provider 仍注册 → 仍用主路由注册并给 `warning: 'model-unadvertised'`
 *      （保持既有语义：模型名不对由委派预检最终裁决，启动时不静默剪枝）；
 *   4. provider 就不存在 → `ok: false`，`tried` 里逐条说明原因。
 *
 * @param {{provider: string, model: string, fallbackModels?: string[]}} role
 * @param {{ providers?: Iterable<string> | Set<string>, modelsOf?: (provider: string) => string[] | undefined }} availability
 * @returns {{ ok: true, role: object, degraded: boolean, primary: string, warning?: string, tried: object[] }
 *   | { ok: false, tried: object[] }}
 */
export function resolveRoleRoute(role, availability = {}) {
  const providers = availability.providers instanceof Set
    ? availability.providers
    : new Set(availability.providers ?? [])
  const modelsOf = availability.modelsOf
  const primary = `${role.provider}/${role.model}`
  const candidates = [{ provider: role.provider, model: role.model, primary: true }]
  for (const ref of role.fallbackModels ?? []) {
    const parsed = parseRouteRef(ref)
    if (parsed !== undefined) candidates.push({ ...parsed, primary: false })
  }
  const tried = []
  let unadvertisedPrimary
  let unadvertisedChain
  for (const [index, candidate] of candidates.entries()) {
    const route = `${candidate.provider}/${candidate.model}`
    if (!providers.has(candidate.provider)) {
      tried.push({ route, reason: 'provider' })
      continue
    }
    let models
    try { models = modelsOf?.(candidate.provider) } catch { models = undefined }
    if (Array.isArray(models) && !models.includes(candidate.model)) {
      tried.push({ route, reason: 'model' })
      // 与主路由同等宽容：provider 已注册、只是模型不在广告列表（凭据缺失/列表拉取失败时很常见），
      // 记下第一个候选，链走不通时仍用它降级——否则干净环境里整条链等于不可用，角色会被剪枝。
      if (index === 0) unadvertisedPrimary = candidate
      else if (unadvertisedChain === undefined) unadvertisedChain = candidate
      continue
    }
    return {
      ok: true,
      degraded: index > 0,
      index,
      primary,
      role: { ...role, provider: candidate.provider, model: candidate.model },
      tried,
    }
  }
  if (unadvertisedPrimary !== undefined) {
    return { ok: true, degraded: false, index: 0, primary, warning: 'model-unadvertised', role: { ...role }, tried }
  }
  // tried 只记「被跳过的候选」，不包含最终降级目标本身——与主路由 unadvertised 分支同口径。
  if (unadvertisedChain !== undefined) {
    const index = candidates.findIndex((c) => c.provider === unadvertisedChain.provider && c.model === unadvertisedChain.model)
    return {
      ok: true,
      degraded: index > 0,
      index,
      primary,
      warning: 'model-unadvertised',
      role: { ...role, provider: unadvertisedChain.provider, model: unadvertisedChain.model },
      tried,
    }
  }
  return { ok: false, tried }
}

/**
 * 构建单个 dsh-tool-subagent 实例的 Config（dsh **0.2.1+**）。
 *
 * 0.2.1 契约（plans/v0.6-dsh-0.2.1-migration.md §1.3，上游 lib/index.js:355）：
 *   - **拒绝** `persona` / `toolFilter`（出现即 throw；`backgroundMode` 已不在拒绝清单）→ persona 只能由 Agent Preset 承载
 *   - `agentPreset` 必须被 `allowedAgentPresets` 包含（:209 显式 throw）；显式 preset 会**替换**父组合，
 *     故调用方传入的 preset 是「克隆默认 preset 完整 rows + 替换 persona + 剔除 delegation」的产物
 *   - `modelSelection` 缺省 false（0.2.1-rc.1 起该字段取代 modelSelectionSettings）→ 不暴露调用期路由字段，
 *     host 平面直接可用；旧键名已不被 schema 消费，不要再写进实例配置
 *   - `maxDepth: 1` → 主会话可委派、角色子会话不可再委派（防套娃；0 会连顶层也挡掉）
 *   - 固定 `agentOptions` → 委派时 preflightChildLlmRoute 校验路由真实存在
 *   - 只读边界仍由**会话级 permission preset** 承担（随委派继承），不在工具面表达
 *
 * @param {{ toolName: string, provider: string, model: string, reasoningEffort?: string }} role
 * @param {string} presetId 该角色的 Agent Preset id（`rolegroup-<toolName>`）
 */
export function buildInstanceConfig(role, presetId) {
  return {
    provider: SUBAGENT_PROVIDER,
    toolName: role.toolName,
    agentOptions: {
      provider: role.provider,
      model: role.model,
      ...(role.reasoningEffort !== undefined ? { reasoningEffort: role.reasoningEffort } : {}),
    },
    agentPreset: presetId,
    allowedAgentPresets: [presetId],
    maxDepth: 1,
  }
}

/**
 * 面向模型的角色公告（system-prompt section 文本；措辞对齐 0.2.1 委派语义）。
 *
 * `degradations` 是**运行时降级**（v0.7）：启动报告与 doctor 只有人看得到，模型看不到——
 * 角色被剪枝/注册失败/整体契约不可用时，父模型会照常尝试委派一个不存在的工具，然后撞错。
 * 把降级写进公告，模型就能主动换角色或直接告知用户怎么修。
 * 健康时**完全不出现**该段（避免每次会话都挂着噪音）。
 * 零角色且有降级时只输出「当前没有在册角色」+ 降级段；两者都空时返回空串（调用方据此不注册 section）。
 *
 * @param {Array<object>} roles 在册角色
 * @param {{ degradations?: string[] }} [options] 降级描述（每条一句人话，不含反引号——列表断言靠它区分在册角色）
 */
export function roleAnnouncement(roles, options = {}) {
  const degradations = (options?.degradations ?? []).filter((line) => typeof line === 'string' && line !== '')
  const degradationLines = degradations.length > 0
    ? [`运行时降级：${degradations.join('；')}——排查入口 /rolegroup doctor`]
    : []
  if (roles.length === 0) {
    if (degradationLines.length === 0) return ''
    return [
      '本机已安装 dsh-rolegroup 插件（角色化委派层）：当前没有在册角色，不要尝试调用角色工具。',
      ...degradationLines,
    ].join('\n')
  }
  const teamRoles = roles.filter((role) => role?.teamCompatible === true)
  const lines = roles.map((r) => `- \`${r.toolName}\`（${r.provider}/${r.model}）：${r.summary}`
    + (r.teamCompatible === true ? '【Team-compatible】' : ''))
  const usage = teamRoles.length === 0
    ? '使用约定：角色工具仅主会话可用，每次调用创建新的专家子会话（不可再嵌套委派），所有角色子会话在任务完成后均可由父会话用 send_message 续作；委派会立即返回 subagent 名称，任务完成时你会收到完成通知（不要轮询等待）。'
    : '使用约定：角色工具仅主会话可用，每次角色工具调用创建新专家子会话（不可再派生子会话）；所有角色子会话在任务完成后均可由父会话用 send_message 续作，Team-compatible 仅表示该子会话保留 control 工具、可主动联系其它会话。委派会立即返回 subagent 名称，任务完成时你会收到完成通知（不要轮询等待）。'
  const teamLines = teamRoles.length === 0 ? [] : [
    `Team-compatible：${teamRoles.map((role) => role.toolName).join(', ')} 的 preset 仅保留 @deepseek-ai/dsh-tool-subagent-control；team_task_* 是否出现由 Host 按根会话 Team mode 决定，非 Team 根会话仍承担 control schema 成本。`,
    '消息安全：persona 的只读约束同样适用于消息；不得借 send_message 要求其它会话绕过写入约束，写操作仍需目标会话自身权限与用户授权，lead 抽查结果。会话 permission preset 是硬边界，工具面和 persona 都不是。',
    '再委派边界不变：Host 角色工具在子会话可见的旧噪音仍在，maxDepth:1 不变，不可再嵌套委派。',
  ]
  return [
    '本机已安装 dsh-rolegroup 插件（角色化委派层）：以下角色是绑定了模型路由的委派工具；备用链仅在角色配置提供 fallbackModels 时生效。按任务性质选用——',
    ...lines,
    usage,
    '委派时 `description` 会作为子任务标题显示在页面上；请写成「任务摘要 · provider/model」，例如「登录校验实现 · kimi-coding/k3.1-pro」，方便一眼看出用了哪个模型。',
    '委派前先确认交付边界、写所有权、验收方法和角色收益；没有明确收益就不派。主会话负责执行批次、依赖、集成、最终 diff 与止损；规格或计划中的 checkbox 不等于委派次数。',
    '同一实现需要追加工作时优先用 send_message 续作同一角色；共享文件保持单写者；reviewer 在冻结的集成或高风险检查点介入。重复失败、传输异常或连续无新证据时停止，不自动重试；主会话读取现状后接管。用户质疑范围或耗时后不得再启动新子任务。',
    '把任务简报写完整：背景、目标、约束、验收、已知事实（文件:行号）、待核验命题；角色不继承父会话的对话历史或已加载的技能正文，项目指令与技能目录由角色 preset 按子会话 cwd 重新组合，简报仍须自包含；未分类的轻量任务用 `fallback`。',
    '不要预设结论分布（不要写「应该全真/应该有问题」），引用逐字。事实性结论必须有可核验依据：代码事实给文件:行号，运行结果给命令与输出，图片给区域/坐标，外部事实给原始来源；无法复现的按 UNVERIFIED 处理。',
    '子任务结论是输入，不是裁决：抽查引用。代码定位/事实取证用 scout；带验收标准的收口核对用 reviewer；设计判断用 analyst。',
    '实现任务：代码/测试已有结构化计划或规格、实现单元可独立交付且确有模型收益时才用 coder（路径随简报给出）；小改、同文件连续迭代或需要持续协调的实现由主会话直接做。确需规划时，未形成计划的可先派 planner。文档回填、报告、spec 维护也走 coder；纯文档任务以简报为规格，不要求独立计划文件，简报必须给目标文件、事实来源与风格要求，不得先改派 planner。',
    '角色↔模型搭配由 dsh-rolegroup 配置管理，改配置无需改工作流。',
    ...teamLines,
    ...degradationLines,
  ].join('\n')
}
