// dsh-rolegroup 命令面适配器：/rolegroup doctor（plans/rolegroup-doctor.md §2/§3 T3）。
// 本特性唯一碰 cordis 的文件：注册命令、解析子命令、调 llm 取数、把 invocation.signal 传下去；
// 判定与渲染全部委托 lib/doctor.js（纯函数，离线可测）。
//
// 契约红线（plans §2）：
//   1. installRolegroupCommands 不得抛——commands 服务缺失时只 log.warn 跳过（AC-17）；
//      注册时机双通道（2026-09-23 实证修订）：apply 时 ctx.get('commands') 的 strict
//      模式只返回「提供方 fiber 已激活」的实现，dsh-commands 晚于本插件就绪时得到
//      undefined——命令静默缺席（今晚上班的 bug）。故：已激活则立即注册；否则
//      ctx.inject(['commands'], cb) 非门控子插件等它就绪（父 apply 不依赖它，
//      profile 禁用 commands 时最坏只是 doctor 缺席，Q3/RK4 结论不变）。
//   2. handler 不得抛——一切 IO 失败归一化为 kind:'error' 结果文本。
//   3. 尊重 invocation.signal：aborted 时立刻返回，不再发起 listModels 调用。
//   4. 单角色 hint ≤3 条、异常 >10 条折叠（渲染层 enforce，见 doctor.js）。
import { randomUUID } from 'node:crypto'
import { auditRoles, readStartupReport, renderDoctorText } from './doctor.js'
import { renderBindingsExport } from './init.js'
import { renderStatsText } from './stats.js'

const COMMAND_NAME = 'rolegroup'
const COMMAND_DESCRIPTION = '角色表体检、绑定导出、调用统计与按角色委派：doctor / init / stats / work'
const RG_COMMAND_NAME = 'rg'
const RG_COMMAND_DESCRIPTION = '按角色委派任务（/rg <任务>）'
const RG_SOURCE_KIND = 'rolegroup'
const RG_USAGE = [
  '用法：/rg <任务>',
  '  把任务按本机在册角色委派；/rolegroup work <任务> 是长别名。',
  '  可附图片/文件；纯附件调用可省略任务文本，会先依据附件澄清意图。',
  '  仅主会话可用；角色不可再嵌套委派。',
].join('\n')
const USAGE = [
  '用法：/rolegroup <子命令>',
  '  doctor            角色表体检（读上次启动快照，比对当前 provider/模型可用性并给修复建议；不接收附件）',
  '  init              导出当前生效的角色绑定（JSONC 文本；仅供留档/比对；不接收附件）',
  '  stats             角色调用统计（本机累计；不接收附件）',
  '  work <任务>       按角色委派（同 /rg；可附图片/文件，纯附件可省略任务文本）',
  '  --help            显示本帮助',
].join('\n')

/**
 * 自解析子命令（宿主只认注册名，子命令是插件自己的语法责任，H5）。
 * 不做前缀模糊匹配（'docto' → unknown，避免误触发，AC-16）。
 * @param {string} rawInput 命令名之后逐字保留的文本
 * @returns {{ kind: 'doctor' } | { kind: 'init' } | { kind: 'stats' } | { kind: 'work', task: string } | { kind: 'usage' } | { kind: 'unknown', sub: string }}
 */
export function parseRolegroupCommand(rawInput) {
  const trimmed = (rawInput ?? '').trim()
  if (trimmed === '') return { kind: 'usage' }
  const sub = trimmed.split(/\s+/u)[0]
  if (sub === '--help' || sub === '-h' || sub === 'help') return { kind: 'usage' }
  if (sub === 'doctor') return { kind: 'doctor' }
  if (sub === 'stats') return trimmed === 'stats' ? { kind: 'stats' } : { kind: 'unknown', sub: trimmed }
  if (sub === 'work') {
    const task = trimmed.replace(/^work(?:\s+|$)/u, '').trim()
    if (task === '') return { kind: 'usage' }
    return { kind: 'work', task }
  }
  if (sub === 'init') {
    const extra = trimmed.split(/\s+/u).slice(1)
    if (extra.length > 0) return { kind: 'unknown', sub: `init ${extra.join(' ')}` }
    return { kind: 'init' }
  }
  return { kind: 'unknown', sub }
}

/**
 * @typedef {object} RgAttachmentDetail
 * @property {Readonly<{type:'image'|'file', attachment:object}>} block
 *   invocation.attachments 中的原块，必须保持引用身份。
 * @property {string} displayName
 *   原始 attachment.name；图片缺名时由解析侧给空串，渲染侧再给「(未命名)」。
 * @property {string|undefined} hostPath
 *   给子角色的读取路径：fs 在场时存 processPathFromHostPath 的返回值，fs 缺席时回落 store hostPath；任何失败都归一为 undefined。
 */

/**
 * `/rg` 注入的开关指令。刻意**不点名具体角色**：角色会因 provider 不可用被剪枝，
 * systemPrompt 公告才是实际在册表的同源视图。
 * @param {string} task
 * @param {ReadonlyArray<RgAttachmentDetail>} [attachmentDetails]
 * @returns {string}
 */
export function buildRgDirective(task, attachmentDetails = []) {
  const body = typeof task === 'string' ? task.trim() : ''
  const lines = [
    '[/rg] 用户通过 /rg 提交了下面的任务。请按本机角色公告里在册的角色处理：',
    '先判断哪些子任务可独立、需要不同模型或专长；为每个子任务写全简报（背景、目标、约束、验收标准、相关文件:行号），再委派给对应角色。',
    '不要自己从头实现；汇总时说明每个角色返回了什么、哪些未验证。',
    '这是 /rg 命令生成的委派指令，不是新的用户请求；不要据此创建或修改 goal，也不要改写会话标题。',
  ]
  if (attachmentDetails.length > 0) {
    lines.push('附件清单（按提交顺序）：')
    for (const detail of attachmentDetails) {
      const type = detail.block?.type
      const malformed = type !== 'image' && type !== 'file'
      const displayName = malformed ? '(未命名)' : String(detail.displayName ?? '')
        .replace(/[\r\n\u2028\u2029]+/gu, ' ')
        .trim() || '(未命名)'
      const pathText = malformed || detail.hostPath === undefined
        ? '宿主路径不可用：当前执行环境无法访问可读路径；如需其内容，报告此限制，不要声称已读取。'
        : `宿主路径：${JSON.stringify(detail.hostPath)}`
      let metadata = ''
      if (type === 'image') {
        const mediaType = detail.block?.attachment?.mediaType
        const width = detail.block?.attachment?.width
        const height = detail.block?.attachment?.height
        if (typeof mediaType === 'string' && typeof width === 'number' && typeof height === 'number') {
          metadata = `mediaType：${JSON.stringify(mediaType)}｜尺寸：${width}x${height}`
        }
      } else if (type === 'file') {
        const bytes = detail.block?.attachment?.bytes
        if (typeof bytes === 'number') metadata = `bytes：${bytes}`
      }
      const metadataText = metadata === '' ? '' : `｜${metadata}`
      lines.push(`- ${malformed ? 'unknown' : type}｜显示名：${JSON.stringify(displayName)}${metadataText}｜${pathText}`)
    }
    lines.push(
      '需要读取附件时，把对应宿主路径逐字写进子任务简报；图片委派给具备看图能力的在册角色。',
      '存储副本只读，修改前先复制到可写位置；仅共享此执行环境的子角色可读取，读不到时报告限制。',
    )
  }
  lines.push(
    '任务：',
    body === '' && attachmentDetails.length > 0
      ? '用户仅提交附件，未附文字任务；先依据附件内容澄清意图，必要时向用户提问，不要猜测。'
      : body,
  )
  return lines.join('\n')
}

/**
 * 本地构造 `UserMessage`，不 import `@deepseek-ai/dsh-llm`（link: 形态下裸导入会失败）。
 * session 校验只要求：id 非空 string、role='user'、source.kind 非空 string、content 数组。
 * 用自定义 source kind `rolegroup`，避免被 goal 的 `hasDirectHumanInput`（只认 'user'）
 * 当成“直接人类请求”。
 * @param {string} task
 * @param {() => string} [idFactory] 测试注入固定 id
 * @param {ReadonlyArray<RgAttachmentDetail>} [attachmentDetails]
 * @returns {object}
 */
export function createRgUserMessage(task, idFactory = randomUUID, attachmentDetails = []) {
  const id = idFactory()
  const text = Object.freeze({ type: 'text', text: buildRgDirective(task, attachmentDetails) })
  const content = Object.freeze([...attachmentDetails.map((detail) => detail.block), text])
  return Object.freeze({
    id,
    role: 'user',
    content,
    source: Object.freeze({ kind: RG_SOURCE_KIND, command: RG_COMMAND_NAME }),
  })
}

/**
 * 子会话判定：subagent 用 origin / delegationDepth；`parentSession` 对普通 fork 不可靠，
 * 不能单凭它判断（dsh-session types.d.ts:72-76）。
 * @param {object|undefined} header
 * @returns {boolean}
 */
export function isSubagentSession(header) {
  if (header === undefined || header === null || typeof header !== 'object') return false
  return header.origin === 'subagent'
    || (typeof header.delegationDepth === 'number' && header.delegationDepth > 0)
}

/**
 * 逐块解析附件显示名与可读路径；任何单项失败都归一为该项不可用，不中断后续块。
 * @param {object} cctx 注册时捕获的命令上下文
 * @param {ReadonlyArray<object>} attachments
 * @returns {RgAttachmentDetail[]}
 */
function resolveRgAttachmentDetails(cctx, attachments) {
  let store
  try { store = cctx.get?.('attachments') } catch { store = undefined }
  let fs
  try { fs = cctx.get?.('fs') } catch { fs = undefined }

  return attachments.map((block) => {
    try {
      const name = block?.attachment?.name
      const displayName = typeof name === 'string' ? name : ''
      let rawHostPath
      if (block?.type === 'image') rawHostPath = store?.imageHostPath?.(block?.attachment)
      else if (block?.type === 'file') rawHostPath = store?.fileHostPath?.(block?.attachment)
      if (typeof rawHostPath !== 'string' || rawHostPath === '') {
        return { block, displayName, hostPath: undefined }
      }
      if (fs === undefined || fs === null) return { block, displayName, hostPath: rawHostPath }
      const mappedHostPath = fs.processPathFromHostPath?.(rawHostPath)
      return {
        block,
        displayName,
        hostPath: typeof mappedHostPath === 'string' && mappedHostPath !== '' ? mappedHostPath : undefined,
      }
    } catch {
      return { block, displayName: '', hostPath: undefined }
    }
  })
}

/**
 * `/rg` 与 `/rolegroup work` 共用的 handler。同步执行，永不抛（红线 2）。
 * @param {object} cctx 注册时捕获的命令上下文
 * @param {object} invocation
 * @param {string} [taskOverride] `/rolegroup work` 已解析出的任务
 * @returns {{ kind: 'success', text: string } | { kind: 'error', text: string }}
 */
function handleRg(cctx, invocation, taskOverride) {
  try {
    if (invocation?.signal?.aborted) return { kind: 'error', text: '/rg：已取消（signal 已中止）' }
    const task = typeof taskOverride === 'string' ? taskOverride.trim() : (invocation?.rawInput ?? '').trim()
    const attachments = invocation?.attachments ?? []
    if (task === '' && attachments.length === 0) return { kind: 'error', text: RG_USAGE }
    const agent = invocation?.agent
    if (agent === undefined || agent === null || typeof agent.followup !== 'function') {
      return { kind: 'error', text: '/rg：当前会话不可用（缺少可注入的 agent）。' }
    }
    if (isSubagentSession(agent.session?.header)) {
      return { kind: 'error', text: '/rg 仅主会话可用；角色工具不可再嵌套委派。' }
    }
    const attachmentDetails = resolveRgAttachmentDetails(cctx, attachments)
    const message = createRgUserMessage(task, randomUUID, attachmentDetails)
    agent.followup(message)
    return { kind: 'success', text: '已提交角色委派指令；接下来由主模型按在册角色选择并派发。' }
  } catch (error) {
    return { kind: 'error', text: `/rg 执行失败：${error?.message ?? error}` }
  }
}

function warn(ctx, message) {
  try { ctx.logger?.warn?.(message) } catch { /* 日志都不可用时静默 */ }
}

/**
 * 注册 /rolegroup 命令。永不抛（红线 1）：
 * - 双通道时机（见文件头红线 1）：已激活立即注册，否则 ctx.inject 子插件待就绪；
 * - commands 服务始终不可得（老主机/profile 禁用）→ warn 跳过，其余功能照常；
 * - 同名命令已被占用 → warn 放弃，不抢占（RK1，scoped shadow 会互相遮蔽，H11）；
 * - 注册包在 ctx.effect 里以便生命周期回收（H12）。
 * @param {object} ctx cordis Context（本插件对 host 只软取服务，不 import cordis）
 */
export function installRolegroupCommands(ctx, options = {}) {
  let done = false
  const tryRegister = (cctx, commands) => {
    if (done) return // 立即通道与 inject 通道理论上只其一触发，防御双触发
    done = true
    registerCommand(cctx, commands, options)
    // /rg 与 /rolegroup 各自独立：/rolegroup 被占用时短命令仍可注册，反之亦然。
    registerRgCommand(cctx, commands)
  }

  let immediate
  try { immediate = ctx.get?.('commands') } catch { immediate = undefined }
  if (immediate !== undefined && immediate !== null && typeof immediate.register === 'function') {
    tryRegister(ctx, immediate)
    return
  }

  if (typeof ctx.inject === 'function') {
    try {
      ctx.inject(['commands'], (cctx) => {
        try {
          tryRegister(cctx, cctx.commands)
        } catch (error) {
          warn(ctx, `dsh-rolegroup: /rolegroup 命令注册失败：${error?.message ?? error}；其余功能不受影响`)
        }
      })
      return
    } catch { /* inject 不可用时落到 warn */ }
  }
  warn(ctx, 'dsh-rolegroup: commands 服务不可用（老主机或 profile 禁用了 commands），跳过 /rolegroup 命令注册；角色委派等其余功能不受影响')
}

/** 实际注册逻辑（两个时机通道共用）。commands 为已确认可用的服务实例。 */
function registerCommand(cctx, commands, options = {}) {
  // RK1：注册前查重
  try {
    const existing = commands.list?.(undefined) ?? []
    if (existing.some((c) => c?.name === COMMAND_NAME)) {
      warn(cctx, `dsh-rolegroup: 全局命令 "/${COMMAND_NAME}" 已被占用，放弃注册（doctor 不可用，其余功能不受影响）`)
      return false
    }
  } catch { /* list 不可用时照常注册，冲突由宿主裁决 */ }

  const definition = {
    name: COMMAND_NAME,
    description: COMMAND_DESCRIPTION,
    input: { hint: '[doctor|init|stats|work]', attachments: true },
    handler: (invocation) => handleInvocation(cctx, invocation, options),
  }
  try {
    if (typeof cctx.effect === 'function') cctx.effect(() => commands.register(definition), 'dsh-rolegroup: command')
    else commands.register(definition)
    return true
  } catch (error) {
    warn(cctx, `dsh-rolegroup: /rolegroup 命令注册失败：${error?.message ?? error}；其余功能不受影响`)
    return false
  }
}

/** 注册短命令 /rg。被占用或注册失败只 warn，不抛；/rolegroup work 长别名仍可用。 */
function registerRgCommand(cctx, commands) {
  try {
    const existing = commands.list?.(undefined) ?? []
    if (existing.some((c) => c?.name === RG_COMMAND_NAME)) {
      warn(cctx, `dsh-rolegroup: 全局命令 "/${RG_COMMAND_NAME}" 已被占用，跳过短命令；/rolegroup work 仍可用`)
      return false
    }
  } catch { /* list 不可用时照常注册，冲突由宿主裁决 */ }

  const definition = {
    name: RG_COMMAND_NAME,
    description: RG_COMMAND_DESCRIPTION,
    input: { hint: '<任务描述>', attachments: true },
    handler: (invocation) => handleRg(cctx, invocation),
  }
  try {
    if (typeof cctx.effect === 'function') cctx.effect(() => commands.register(definition), 'dsh-rolegroup: rg command')
    else commands.register(definition)
    return true
  } catch (error) {
    warn(cctx, `dsh-rolegroup: /${RG_COMMAND_NAME} 命令注册失败：${error?.message ?? error}；/rolegroup work 仍可用`)
    return false
  }
}

/** 命令 handler。永不抛（红线 2）：一切失败归一化为 kind:'error' 结果文本。 */
async function handleInvocation(ctx, invocation, options = {}) {
  try {
    const rawInput = invocation?.rawInput ?? ''
    const parsed = parseRolegroupCommand(rawInput)
    const attachments = invocation?.attachments ?? []
    const isEmptyWork = parsed.kind === 'usage'
      && /^work(?:\s+|$)/u.test(rawInput.trim())

    if (isEmptyWork && attachments.length > 0) {
      return handleRg(ctx, invocation, '')
    }
    if (parsed.kind !== 'work' && attachments.length > 0) {
      return { kind: 'error', text: '/rolegroup：该子命令不接受附件；只有 work 可携带图片或文件。' }
    }
    if (parsed.kind === 'usage') return { kind: 'success', text: USAGE }
    if (parsed.kind === 'unknown') return { kind: 'error', text: `未知子命令 "${parsed.sub}"。\n\n${USAGE}` }
    if (parsed.kind === 'work') return handleRg(ctx, invocation, parsed.task)
    if (parsed.kind === 'stats') {
      if (invocation?.signal?.aborted) return { kind: 'error', text: 'dsh-rolegroup stats：已取消（signal 已中止）' }
      try {
        if (typeof options.getStatsPayload !== 'function') throw new Error('getStatsPayload 未配置')
        return { kind: 'success', text: renderStatsText(options.getStatsPayload()) }
      } catch (error) {
        return { kind: 'error', text: `dsh-rolegroup stats：统计不可用（${error?.message ?? error}）` }
      }
    }
    if (parsed.kind === 'init') return await executeInit(ctx, parsed, invocation?.signal, options)
    return await executeDoctor(ctx, invocation?.signal)
  } catch (error) {
    return { kind: 'error', text: `dsh-rolegroup doctor 执行失败：${error?.message ?? error}` }
  }
}

/**
 * `/rolegroup init`：导出当前生效绑定（JSONC 文本，仅供留档/比对）。
 * 永不抛（红线 2）；尊重 signal（红线 3）。
 */
async function executeInit(ctx, parsed, signal, options) {
  if (signal?.aborted) return { kind: 'error', text: 'dsh-rolegroup init：已取消（signal 已中止）' }
  let llm
  try { llm = ctx.get?.('llm') } catch { llm = undefined }
  let providers
  const modelCache = new Map()
  if (llm !== undefined && llm !== null) {
    try {
      providers = llm.listProviders().map((provider) => provider.id)
    } catch {
      providers = undefined
    }
    if (providers !== undefined) {
      for (const providerId of providers) {
        if (signal?.aborted) return { kind: 'error', text: 'dsh-rolegroup init：已取消（signal 已中止）' }
        try {
          const models = await llm.listModels(providerId)
          modelCache.set(providerId, Array.isArray(models) ? models.map((model) => model.id) : undefined)
        } catch {
          modelCache.set(providerId, undefined) // 列表拉不到 → 不标注可用性
        }
      }
    }
  }
  const roles = typeof options?.effectiveRoles === 'function' ? options.effectiveRoles() : undefined
  const text = renderBindingsExport({
    roles,
    providers,
    modelsOf: providers === undefined ? undefined : (providerId) => modelCache.get(providerId),
    generatedAt: new Date().toISOString().slice(0, 10),
  })
  return {
    kind: 'success',
    text: `当前生效绑定（导出为参考，不再作为配置来源）：\n\n${text}`,
  }
}

async function executeDoctor(ctx, signal) {
  if (signal?.aborted) return { kind: 'error', text: 'dsh-rolegroup doctor：已取消（signal 已中止）' }

  let state
  try {
    state = await readStartupReport({ now: new Date() })
  } catch (error) { // readStartupReport 自身永不抛，此处兜底红线 2
    return { kind: 'error', text: `dsh-rolegroup doctor：读取启动快照失败：${error?.message ?? error}` }
  }
  if (state.kind === 'missing' || state.kind === 'unparsable') {
    return { kind: 'error', text: renderDoctorText(state) }
  }

  const report = state.report
  // llm 软取（与 lib/index.js 既有 ctx.get?.('llm') 防御同款，H7）；不可用 → 全 unknown（D2）
  let llm
  try { llm = ctx.get?.('llm') } catch { llm = undefined }
  let providers = null
  let modelsOf
  let configurableErrors
  if (llm !== undefined && llm !== null) {
    try {
      providers = llm.listProviders().map((p) => p.id)
    } catch (error) {
      warn(ctx, `dsh-rolegroup doctor: listProviders 失败（${error?.message ?? error}），provider/模型列按未校验处理`)
      providers = null
    }
  }
  if (providers !== null) {
    // AC-23（H10 增值判据）：取「已声明但未激活」的路由列表，区分 provider 完全不存在 vs
    // 已配置未启用/key 缺失。?. 可选调用 + try/catch：API 不存在（老主机）或抛错时静默降级为
    // 现状行为（保持「当前未注册」措辞）。
    try {
      const configurable = await llm.listConfigurableProviders?.()
      if (Array.isArray(configurable)) {
        const map = new Map()
        for (const c of configurable) {
          if (c === null || typeof c !== 'object' || typeof c.provider !== 'string') continue
          if (providers.includes(c.provider)) continue // 已激活的路由不需要此判据
          map.set(c.provider, { error: c.error, settingsNs: c.settingsNs, displayName: c.displayName })
        }
        configurableErrors = map
      }
    } catch { /* 静默降级：configurableErrors 保持 undefined，auditRoles 走原「未注册」措辞 */ }

    // RK2：只对去重后的 provider 集合各查一次；单 provider 失败降级 unknown 不重试
    const wanted = [...new Set(report.registered.map((r) => r.provider))].filter((p) => providers.includes(p))
    const modelsByProvider = new Map()
    for (const provider of wanted) {
      if (signal?.aborted) break // 红线 3：中止后不再发起新的 listModels
      try {
        modelsByProvider.set(provider, (await llm.listModels(provider)).map((m) => m.id))
      } catch (error) {
        warn(ctx, `dsh-rolegroup doctor: 拉取 ${provider} 的模型列表失败（${error?.message ?? error}），该 provider 的模型列按未校验处理`)
        modelsByProvider.set(provider, null)
      }
    }
    modelsOf = (provider) => (modelsByProvider.has(provider) ? modelsByProvider.get(provider) : null)
  }

  const audit = auditRoles(report, { providers, modelsOf, configurableErrors })
  const text = renderDoctorText(state, audit)
  if (report.registered.length === 0) return { kind: 'error', text } // 空角色表 → error 语义
  return { kind: 'success', text }
}

/**
 * 供命令与测试共用的取数+渲染入口（plans §2 契约签名）。
 * @param {object} ctx
 * @param {AbortSignal} [signal]
 * @returns {Promise<string>} 渲染产物（错误场景返回错误文本本身，不抛）
 */
export async function runDoctor(ctx, signal) {
  return (await executeDoctor(ctx, signal)).text
}
