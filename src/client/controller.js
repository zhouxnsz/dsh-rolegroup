// dsh-rolegroup client —— RolegroupCardController（plans/v0.3-gui-panel.md §2.4，纯 JS，node 可测）。
// 对齐官方 SubagentModelSelectionCard controller 先例（§0.2 C8）：
//   草稿 Map<toolName, SectionRole> + draftRevision 栅栏 + scope.mutate([{op:'set',...}], draftRevision)
//   整段写回；revision 漂移（他处保存）→ conflicted:true 且拒发 mutate。
// scope 契约 = 0.1.7 的 ConfigFormController（`ctx.configForms.get(entryId)` 的返回面）：
//   getSnapshot() → {status, value, base, user, revision, writable, mode}；subscribe(cb) → 退订函数；
//   mutate(ops, expectedRevision)；unset(field) = 清字段回落组合层（客户端无 clear，resetToBase 走 unset）。
// 零浏览器依赖：不触 DOM、不引 UI 框架；文案一律走 locales.js 的 key，本文件不含用户可见文案。
// @module dsh-rolegroup/client-controller

import { DEFAULT_ROLES, TOOL_NAME_RE, parseRouteRef } from '../../lib/roles.js'
import { USAGE_KINDS, USAGE_PROVIDER_IDS } from '../../lib/usage-contract.js'
import { projectStatsView } from './stats-view.js'

/** 可经 editRole 文本编辑的字段（toolName 走专门的重命名路径）。v0.5：readonly 已移除。 */
const TEXT_FIELDS = ['provider', 'model', 'reasoningEffort', 'persona', 'summary']
const USAGE_PROVIDER_ORDER = USAGE_PROVIDER_IDS
const USAGE_ACCEPTED_KINDS = new Set(USAGE_KINDS.filter((kind) => kind !== 'error'))
const USAGE_SAFE_MESSAGES = Object.freeze({
  'channel-unavailable': 'usage channel unavailable',
  'mount-unavailable': 'usage channel unavailable',
  'mount-failed': 'usage channel unavailable',
  'metadata-unavailable': 'usage client metadata unavailable',
  'read-error': 'usage read failed',
  'invalid-key': 'usage credential is invalid',
  'no-entitlement': 'usage is not available for this account',
  'query-rate-limited': 'usage query is rate-limited',
  timeout: 'usage query timed out',
  'invalid-response': 'usage response was invalid',
  network: 'usage network request failed',
  unavailable: 'usage data is unavailable',
})

function usageSafeError(code, fallbackCode = 'read-error') {
  const safeCode = typeof code === 'string' && code !== '' ? code : fallbackCode
  const message = Object.hasOwn(USAGE_SAFE_MESSAGES, safeCode)
    ? USAGE_SAFE_MESSAGES[safeCode]
    : USAGE_SAFE_MESSAGES[fallbackCode] ?? 'usage read failed'
  return Object.freeze({ code: safeCode, message })
}

/** 序列化一行为 settings section 形状：必填恒写，可选字段（reasoningEffort/persona/summary）有值才写。 */
function normalizeRow(row) {
  const out = {
    toolName: row.toolName,
    provider: String(row.provider ?? '').trim(),
    model: String(row.model ?? '').trim(),
  }
  for (const field of ['reasoningEffort', 'persona', 'summary']) {
    const value = row[field]
    if (typeof value === 'string' && value.trim() !== '') out[field] = value.trim()
  }
  // 备用链：原样随行写回（面板保存 = 显式配置，丢链就再也降不了级）
  if (Array.isArray(row.fallbackModels)) {
    out.fallbackModels = [...row.fallbackModels]
  }
  if (row.teamCompatible === true) out.teamCompatible = true
  return out
}

/** 纯 JSON 数据的深拷贝，避免把调用方/响应对象引用直接收进不可变 last-good。 */
function clonePlainCatalog(value) {
  if (Array.isArray(value)) return value.map(clonePlainCatalog)
  if (value !== null && typeof value === 'object') {
    const out = {}
    for (const [key, child] of Object.entries(value)) out[key] = clonePlainCatalog(child)
    return out
  }
  return value
}

function deepFreezeCatalog(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) deepFreezeCatalog(child)
  return Object.freeze(value)
}

function catalogFailureId(failure) {
  if (typeof failure === 'string') return failure
  return typeof failure?.id === 'string' ? failure.id : undefined
}

/**
 * 规范化一次成功的目录响应为不可变 last-good 快照（design D1/D3/D4）。
 * - 同代响应的 groups/default/failures/partial 一次性构造并冻结，不留下跨代混合字段；
 * - partial 是成功：响应 groups 是新确认值，failures 中的 provider 仅沿用 prior 旧 group
 *   并进入 staleProviders（不改绑、不算确认未注册）；其它已确认缺失的 provider 不再保留。
 */
function makeCatalogSnapshot(response, prior) {
  const value = response?.value ?? {}
  const confirmedGroups = clonePlainCatalog(Array.isArray(value.groups) ? value.groups : [])
  const failures = clonePlainCatalog(Array.isArray(value.failures) ? value.failures : [])
  const seen = new Set(confirmedGroups.map((group) => group?.id))
  const carried = []
  for (const failure of failures) {
    const id = catalogFailureId(failure)
    if (id === undefined || seen.has(id)) continue
    const priorGroup = prior?.groups?.find((group) => group.id === id)
    if (priorGroup === undefined) continue
    seen.add(id)
    carried.push(clonePlainCatalog(priorGroup))
  }
  return deepFreezeCatalog({
    groups: [...confirmedGroups, ...carried],
    default: value.default === undefined ? undefined : clonePlainCatalog(value.default),
    failures,
    partial: failures.length > 0,
    updatedAt: new Date().toISOString(),
  })
}

/** 接管态补全：按内置顺序返回整张表（覆盖行优先，缺的用内置默认值补，自定义行追加在后）。 */
function fillBuiltinRows(panelRows) {
  const remaining = new Map(panelRows.map((row) => [row.toolName, row]))
  const out = []
  for (const [toolName, role] of Object.entries(DEFAULT_ROLES)) {
    const existing = remaining.get(toolName)
    if (existing !== undefined) {
      remaining.delete(toolName)
      // 老数据补链：早期面板表里的内置角色行没有 `fallbackModels`（面板保存=显式配置→丢降级）。
      // 面板层从来不提供链的编辑入口，所以「缺失」只可能是历史遗留，补回内置链是安全的；
      // 只有字段缺失才走历史迁移；显式 [] 已被 Array.isArray 判为已有链，不补。
      // 不补的话，历史行会在主路由不可用时因没有备用链而被剪枝。
      const hasChain = Array.isArray(existing.fallbackModels)
      const builtinChain = Array.isArray(role.fallbackModels) ? role.fallbackModels : []
      out.push(!hasChain && builtinChain.length > 0
        ? { ...existing, fallbackModels: [...builtinChain] }
        : existing)
      continue
    }
    out.push({
      toolName,
      provider: role.provider,
      model: role.model,
      ...(Array.isArray(role.fallbackModels) && role.fallbackModels.length > 0
        ? { fallbackModels: [...role.fallbackModels] }
        : {}),
      persona: role.persona,
      summary: role.summary,
    })
  }
  for (const extra of remaining.values()) out.push(extra)
  return out
}

const serializeRows = (rows) => JSON.stringify(rows.map(normalizeRow))

/** 只比较角色配置原文；usageEnabled 等独立偏好不得参与草稿冲突判定。 */
function scopeRoleContent(snapshot) {
  const value = snapshot?.value
  return JSON.stringify({
    enabled: value?.enabled === true,
    roles: Array.isArray(value?.roles) ? value.roles : [],
  })
}

/**
 * 行级非法字段清单（投影 invalidFields；空 = 合法）。
 * @param {object} row 角色行
 * @param {string[] | undefined} allowedEfforts 该模型声明的推理档位；
 *   `undefined` = 目录未就绪/模型未知（不校验），`[]` = 模型明确不支持推理档位。
 */
function invalidFieldsOf(row, allowedEfforts) {
  const fields = []
  if (!TOOL_NAME_RE.test(row.toolName ?? '')) fields.push('toolName')
  if (String(row.provider ?? '').trim() === '') fields.push('provider')
  if (String(row.model ?? '').trim() === '') fields.push('model')
  const effort = String(row.reasoningEffort ?? '').trim()
  if (effort !== '' && allowedEfforts !== undefined && !allowedEfforts.includes(effort)) fields.push('reasoningEffort')
  return fields
}

/** 手写最小 snapshot store 工厂（组件唯一读取面；每次投影变化通知订阅者）。 */
function createSnapshotStore(getProjection, onFirstSubscribe, onLastUnsubscribe) {
  let snapshot = getProjection()
  const listeners = new Set()
  return {
    getSnapshot: () => snapshot,
    publish() {
      snapshot = getProjection()
      for (const cb of [...listeners]) cb()
    },
    subscribe(cb) {
      const wasEmpty = listeners.size === 0
      listeners.add(cb)
      if (wasEmpty) onFirstSubscribe()
      return () => {
        const removed = listeners.delete(cb)
        if (removed && listeners.size === 0) onLastUnsubscribe?.()
      }
    },
    clear() {
      listeners.clear()
    },
  }
}

/**
 * Rolegroup 设置卡片的暂存编辑器：桥接一个 settings scope 与模型目录。
 * 投影形状（组件唯一读取面）：
 *   { available, writable, dirty, saving, failed, conflicted,
 *     rows: [{toolName, provider, model, reasoningEffort, persona, summary, isCustom, invalidFields[]}],
 *     catalog: {status:'fresh'|'stale'|'refreshing'|'error', groups, partial,
 *               error: null|{kind:'cold'|'warm',code}, staleProviders: string[]}, basePresent }
 */
export class RolegroupCardController {
  /** @param scope `ctx.configForms.get('dsh-rolegroup')`（面：getSnapshot/subscribe/mutate/unset）  @param ctx 浏览器插件 ctx（remote.models） */
  constructor(scope, ctx, options = {}) {
    this.scope = scope
    this.ctx = ctx
    this.options = options
    this.drafts = undefined        // Map<toolName, SectionRole> | undefined（undefined = 无草稿）
    this.draftRevision = undefined // 起草时的 scope revision（保存栅栏）
    this.draftBaselineByName = new Map() // 原工具名 → 起草时规范化行（仅用于逐行 modified）
    this.draftOriginByRow = new WeakMap() // 草稿对象 → 原工具名；新增行为 null
    this.selectedToolName = this.effectiveRows()[0]?.toolName ?? null
    this.focusToolName = null
    this.saving = false
    this.failed = false
    this.failureKind = null
    this.succeeded = false
    this.conflicted = false
    // 目录状态与角色草稿/scope 完全隔离：只读投影（design D1/D3/D4）。
    // lastGoodCatalog 是唯一目录快照；刷新/失败/失效都不触碰 drafts、selection、fallbackModels 或 scope.mutate。
    this.lastGoodCatalog = null
    this.catalogStatus = 'stale'       // stale | fresh | refreshing | error
    this.catalogError = null           // null | { kind: 'cold' | 'warm', code }
    this.catalogInvalidation = 0
    // 已接受 last-good 快照覆盖到的失效版本；刷新中无新失效时旧数据仍可用，
    // 只有 invalidation 领先才视为 stale（design D1/D3/D4）。
    this.catalogGoodInvalidation = 0
    this.catalogGeneration = 0
    this.catalogVisible = false
    this.catalogRefreshScheduled = false
    this.catalogRequestPending = false
    this.catalogRequestInvalidation = 0
    this.catalogEventFailures = Object.freeze([])
    this.lastScopeRoleContent = scopeRoleContent(this.scope.getSnapshot())
    this.saveGeneration = 0
    this.disposed = false
    // 统计状态独立于 drafts/scope mutation；Map 不进入配置保存。
    this.statsByName = new Map()
    this.statsStatus = 'idle'
    this.statsError = null
    this.statsEpoch = null
    this.statsEffectiveRoutes = []
    this.statsUpdatedAt = null
    this.statsReader = undefined
    this.statsGeneration = 0
    this.statsActive = false
    this.statsScopeRevision = this.scope.getSnapshot().revision
    // 额度偏好是插件 Config 的可选布尔项；数据、凭据与查询结果不持久化。
    this.usageReader = undefined
    this.modelSettingsNavigator = undefined
    this.usageEnabled = this.scope.getSnapshot().value?.usageEnabled === true
    this.usageActive = false
    this.usageGeneration = 0
    this.usageStatus = 'idle' // idle | loading | ready | error | unavailable
    this.usageError = null
    this.usageByProvider = new Map() // provider -> 已接受的最后一个成功/确定状态 entry
    this.usageProviderErrors = new Map() // provider -> 仅当尚无 last-good 时的 error entry
    this.usageStaleProviders = new Set() // 有 last-good 但本轮 error/整体失败/刷新中的 provider
    this.store = createSnapshotStore(
      () => this.projection(),
      // 可见性由 snapshot store 订阅者唯一决定；首次展开才懒加载，隐藏期只 stale 不请求。
      () => this.onFirstCatalogSubscriber(),
      () => { this.catalogVisible = false },
    )
    this.unsubscribeScope = scope.subscribe(() => this.onScopeChange())
  }

  /** 组件面：快照 store + 全部动作（§2.4 逐字签名）。 */
  inject() {
    return {
      hooks: { rolegroupCard: { getSnapshot: () => this.store.getSnapshot(), subscribe: (cb) => this.store.subscribe(cb) } },
      editRole: (toolName, field, text) => this.editRole(toolName, field, text),
      selectRole: (toolName) => this.selectRole(toolName),
      addRole: () => this.addRole(),
      removeRole: (toolName) => this.removeRole(toolName),
      save: () => this.save(),
      discard: () => this.discard(),
      restoreOfficial: () => this.restoreOfficial(),
      retryCatalog: () => this.retryCatalog(),
      fillUnavailableRoutes: () => this.fillUnavailableRoutes(),
      setStatsActive: (active) => this.setStatsActive(active),
      refreshStats: () => this.refreshStats(),
      setUsageEnabled: (enabled) => this.setUsageEnabled(enabled),
      setUsageActive: (active) => this.setUsageActive(active),
      refreshUsage: () => this.refreshUsage(),
      onOpenModelSettings: (provider) => this.openModelSettings(provider),
    }
  }

  /**
   * 停止观察 scope 并压制迟到的写/目录/配置结算。
   * dispose 推进 generation、清掉待执行刷新；之后成功/失败/partial 都不再 publish，
   * 也不触碰草稿、选择修复、fallbackModels 或路由绑定。
   */
  dispose() {
    this.disposed = true
    this.saveGeneration += 1
    this.catalogGeneration += 1
    this.catalogRefreshScheduled = false
    this.catalogVisible = false
    this.catalogRequestPending = false
    this.statsGeneration += 1
    this.statsActive = false
    this.usageGeneration += 1
    this.usageActive = false
    this.modelSettingsNavigator = undefined
    this.unsubscribeScope?.()
    this.store.clear()
  }

  /** 首次订阅（面板可见）：仅 stale/error/无 last-good 时懒加载；fresh 重进不重拉。 */
  onFirstCatalogSubscriber() {
    if (this.disposed) return
    this.catalogVisible = true
    // 保存成功反馈只属于上一次面板会期；重开时清掉旧快照，避免“保存成功”残留。
    // 不清除草稿/配置/选择，也不取消在飞写操作；其它错误或冲突反馈不受影响。
    if (this.succeeded) {
      this.succeeded = false
      this.publish()
    }
    if (this.catalogRefreshScheduled) return
    // 已有请求在飞：覆盖当前失效版本时去重；旧覆盖范围必须登记一次尾随刷新。
    if (this.catalogRequestPending) {
      if (this.catalogRequestInvalidation !== this.catalogInvalidation) this.scheduleCatalogRefresh()
      return
    }
    // 防御：fresh/refreshing 名义状态但根本没有 last-good 时必须重拉，不能被提前返回吞掉。
    if (this.lastGoodCatalog === null) {
      void this.startCatalogRefresh()
      return
    }
    if (this.catalogStatus === 'fresh') return
    void this.startCatalogRefresh()
  }

  // --- 读取面 ---
  /** host 侧 `enabled` 位：true = 本面板接管生效表。 */
  isTakeover() {
    return this.scope.getSnapshot().value?.enabled === true
  }

  /**
   * 当前生效行（未被草稿覆盖时的基准）。
   * 面板已接管时用 settings 层的 roles；否则恒用内置表
   * （客户端已打包 DEFAULT_ROLES，不请求宿主）。
   */
  effectiveRows() {
    const snapshot = this.scope.getSnapshot()
    const panelRows = Array.isArray(snapshot.value?.roles) ? snapshot.value.roles : []
    // 接管态：面板必须显示**整张生效表**——未出现在覆盖表里的内置角色补成普通行（携带内置路由与
    // 备用链）。否则新增内置角色对老用户彻底隐身（v0.8 vision 的真实反馈）。
    if (snapshot.value?.enabled === true) return fillBuiltinRows(panelRows)
    // 未接管时 host 忽略 roles；客户端也必须忽略残留行，与生效表一致。
    return fillBuiltinRows([])
  }

  draftRows() {
    return [...(this.drafts?.values() ?? [])]
  }

  isDirty() {
    return this.drafts !== undefined && serializeRows(this.draftRows()) !== serializeRows(this.effectiveRows())
  }

  beginDraft() {
    if (this.drafts === undefined) {
      const snapshot = this.scope.getSnapshot()
      this.drafts = new Map()
      this.draftBaselineByName = new Map()
      this.draftOriginByRow = new WeakMap()
      for (const row of this.effectiveRows()) {
        const draft = { ...row }
        this.drafts.set(row.toolName, draft)
        this.draftBaselineByName.set(row.toolName, JSON.stringify(normalizeRow(row)))
        this.draftOriginByRow.set(draft, row.toolName)
      }
      this.draftRevision = snapshot.revision
    }
    return this.drafts
  }

  clearDraft() {
    this.drafts = undefined
    this.draftRevision = undefined
    this.draftBaselineByName = new Map()
    this.draftOriginByRow = new WeakMap()
    this.failed = false
    this.failureKind = null
    this.conflicted = false
  }

  visibleRows() {
    return this.drafts !== undefined ? this.draftRows() : this.effectiveRows()
  }

  repairSelection(rows = this.visibleRows()) {
    if (!rows.some((row) => row.toolName === this.selectedToolName)) {
      this.selectedToolName = rows[0]?.toolName ?? null
    }
  }

  selectRole(toolName) {
    if (this.disposed || this.saving) return
    if (!this.visibleRows().some((row) => row.toolName === toolName)) return
    this.selectedToolName = toolName
    this.focusToolName = null
    this.publish()
  }

  dirtyRoleCount(rows) {
    if (this.drafts === undefined) return 0
    const survivingOrigins = new Set()
    let count = 0
    for (const row of rows) {
      const origin = this.draftOriginByRow.get(row)
      if (origin === null) {
        count += 1
        continue
      }
      if (origin === undefined) continue
      survivingOrigins.add(origin)
      if (JSON.stringify(normalizeRow(row)) !== this.draftBaselineByName.get(origin)) count += 1
    }
    for (const originalName of this.draftBaselineByName.keys()) {
      if (!survivingOrigins.has(originalName)) count += 1
    }
    return count
  }

  editable() {
    const snapshot = this.scope.getSnapshot()
    if (this.disposed || this.saving || snapshot.status !== 'ready' || snapshot.writable !== true) return false
    return true
  }

  markEdited() {
    this.succeeded = false
    if (!this.conflicted) {
      this.failed = false
      this.failureKind = null
    }
  }

  publish() {
    this.store.publish()
  }

  setStatsChannel(reader) {
    if (this.disposed) return
    this.statsReader = reader
    this.statsStatus = 'ready'
    this.statsError = null
    this.publish()
    if (this.statsActive) void this.refreshStats()
  }

  setStatsChannelUnavailable(code, message = code) {
    if (this.disposed) return
    this.statsGeneration += 1
    this.statsReader = undefined
    this.statsStatus = 'unavailable'
    this.statsError = Object.freeze({ code, message })
    this.publish()
  }

  setStatsActive(active) {
    if (this.disposed) return
    const next = active === true
    const changed = next !== this.statsActive
    this.statsActive = next
    if (!next && changed) this.statsGeneration += 1
    this.publish()
    if (next && changed) void this.refreshStats()
  }

  async refreshStats() {
    if (this.disposed || !this.statsActive) return
    const generation = ++this.statsGeneration
    const reader = this.statsReader
    if (reader === undefined) {
      if (this.statsStatus !== 'unavailable') {
        this.statsStatus = 'unavailable'
        this.statsError = Object.freeze({ code: 'channel-unavailable', message: 'stats channel unavailable' })
      }
      this.publish()
      return
    }
    this.statsStatus = 'loading'
    this.statsError = null
    this.publish()
    try {
      const response = await reader()
      if (generation !== this.statsGeneration || this.disposed || !this.statsActive) return
      if (response?.ok === true && response.value !== null && typeof response.value === 'object') {
        const payload = response.value
        this.statsByName = new Map((Array.isArray(payload.roles) ? payload.roles : []).map((role) => [role.toolName, role]))
        this.statsEpoch = payload.statsEpoch ?? null
        this.statsEffectiveRoutes = Array.isArray(payload.effectiveRoutes) ? [...payload.effectiveRoutes] : []
        this.statsUpdatedAt = payload.updatedAt ?? null
        this.statsStatus = 'ready'
        this.statsError = null
      } else {
        const error = response?.error ?? { code: 'read-error', message: 'stats read failed' }
        this.statsStatus = 'error'
        this.statsError = Object.freeze({
          code: error?.code ?? 'read-error',
          message: error?.message ?? String(error),
        })
      }
    } catch (error) {
      if (generation !== this.statsGeneration || this.disposed || !this.statsActive) return
      this.statsStatus = 'error'
      this.statsError = Object.freeze({
        code: error?.code ?? 'read-error',
        message: error?.message ?? String(error),
      })
    }
    this.publish()
  }

  // --- 额度与余额：Config 开关、active 门槛、per-provider last-good（design D5/D7） ---
  /** 宿主 settings.notice 桥提供的 openSettings；缺席时视图仅显示配置说明。 */
  setModelSettingsNavigator(navigator) {
    if (this.disposed) return
    this.modelSettingsNavigator = typeof navigator === 'function' ? navigator : undefined
    this.publish()
  }

  openModelSettings(provider) {
    if (this.disposed || this.modelSettingsNavigator === undefined) return
    const sectionId = provider === 'opencode-go' ? 'models'
      : provider === 'deepseek-account' ? 'account' : undefined
    if (sectionId !== undefined) this.modelSettingsNavigator(sectionId)
  }

  /** 注入独立 usage reader；mount 本身不得 read，即使 enabled/active 已为 true。 */
  setUsageChannel(reader) {
    if (this.disposed) return
    this.usageReader = reader
    if (this.usageStatus === 'unavailable') {
      this.usageStatus = 'idle'
      this.usageError = null
    }
    this.publish()
  }

  setUsageChannelUnavailable(code = 'channel-unavailable') {
    if (this.disposed) return
    this.usageGeneration += 1
    this.usageReader = undefined
    this.usageStatus = 'unavailable'
    this.usageError = usageSafeError(code, 'channel-unavailable')
    this.usageProviderErrors.clear()
    for (const provider of this.usageByProvider.keys()) this.usageStaleProviders.add(provider)
    this.publish()
  }

  /** 清理本次插件挂载的 reader（卸载 effect）；作废在飞请求且不保留闭包引用。 */
  clearUsageChannel() {
    if (this.disposed) return
    this.usageReader = undefined
    this.usageGeneration += 1
    if (this.usageStatus === 'loading') this.usageStatus = 'idle'
    this.publish()
  }

  /** 把插件级布尔偏好写回 settings；写失败时回退本次本地切换，不伪造已保存。 */
  persistUsageEnabled(next) {
    if (typeof this.scope?.mutate !== 'function') return
    const revision = this.scope.getSnapshot().revision
    const revert = () => {
      if (!this.disposed && this.usageEnabled === next) {
        this.usageEnabled = !next
        this.publish()
      }
    }
    try {
      const pending = this.scope.mutate([{ op: 'set', path: ['usageEnabled'], value: next }], revision)
      Promise.resolve(pending).then(() => {
        if (this.disposed) return
        const actual = this.scope.getSnapshot().value?.usageEnabled === true
        if (actual !== this.usageEnabled) {
          this.usageEnabled = actual
          this.publish()
        }
      }, revert)
    } catch { revert() }
  }

  /**
   * 总开关是插件级持久偏好：关闭递增 generation、立即隐藏公开数值并让迟到结果失效；
   * 私有 last-good 保留但不发布。new controller 从 settings 读取偏好，active 门槛始终不变。
   */
  setUsageEnabled(enabled) {
    if (this.disposed) return
    const next = enabled === true
    if (next === this.usageEnabled) return
    this.usageEnabled = next
    this.persistUsageEnabled(next)
    if (!next) {
      this.usageGeneration += 1
      this.usageStatus = 'idle'
      this.usageError = null
      this.usageProviderErrors.clear()
      this.publish()
      return
    }
    if (this.usageActive && this.usageReader !== undefined) {
      void this.refreshUsage()
      return
    }
    this.publish()
  }

  /**
   * usage tab 活跃位：离开必须 active=false、作废旧代并隐藏公开数值；
   * 返回且 enabled&&reader 存在时发起新一代查询；enabled 保留也不得绕过 active 门槛。
   */
  setUsageActive(active) {
    if (this.disposed) return
    const next = active === true
    if (next === this.usageActive) return
    this.usageActive = next
    if (!next) {
      this.usageGeneration += 1
      if (this.usageStatus === 'loading') this.usageStatus = 'idle'
      this.usageProviderErrors.clear()
      this.publish()
      return
    }
    if (this.usageEnabled && this.usageReader !== undefined) {
      void this.refreshUsage()
      return
    }
    this.publish()
  }

  usageStillCurrent(generation) {
    return generation === this.usageGeneration && !this.disposed && this.usageEnabled && this.usageActive
  }

  failUsageRead(code) {
    const safeCode = typeof code === 'string' && code !== '' ? code : 'read-error'
    this.usageStatus = safeCode === 'channel-unavailable' || safeCode === 'mount-unavailable' || safeCode === 'mount-failed'
      ? 'unavailable'
      : 'error'
    this.usageError = usageSafeError(safeCode)
    for (const provider of this.usageByProvider.keys()) this.usageStaleProviders.add(provider)
    this.publish()
  }

  mergeUsagePayload(providers) {
    const present = new Set()
    for (const entry of providers) {
      if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue
      if (!USAGE_PROVIDER_ORDER.includes(entry.provider)) continue
      const provider = entry.provider
      present.add(provider)
      if (entry.kind === 'error') {
        const code = typeof entry.error?.code === 'string' && entry.error.code !== ''
          ? entry.error.code
          : 'unavailable'
        this.usageProviderErrors.set(provider, {
          provider,
          kind: 'error',
          ...(typeof entry.queriedAt === 'string' ? { queriedAt: entry.queriedAt } : {}),
          error: usageSafeError(code),
        })
        if (this.usageByProvider.has(provider)) {
          this.usageStaleProviders.add(provider)
        } else {
          this.usageStaleProviders.delete(provider)
        }
        continue
      }
      if (!USAGE_ACCEPTED_KINDS.has(entry.kind)) continue
      this.usageByProvider.set(provider, clonePlainCatalog(entry))
      this.usageProviderErrors.delete(provider)
      this.usageStaleProviders.delete(provider)
    }
    for (const provider of USAGE_PROVIDER_ORDER) {
      if (!present.has(provider) && this.usageByProvider.has(provider)) {
        this.usageStaleProviders.add(provider)
      }
    }
  }

  /**
   * 主动读取只允许 enabled && active && reader && !disposed；关闭/离开/未激活/未开开关均零 RPC。
   * 返回的 response 只有当前 generation 且仍满足门槛才可更新 last-good/stale/error 并发布。
   */
  async refreshUsage() {
    if (this.disposed || !this.usageEnabled || !this.usageActive) return
    const reader = this.usageReader
    if (typeof reader !== 'function') {
      this.usageGeneration += 1
      this.usageStatus = 'unavailable'
      this.usageError = usageSafeError('channel-unavailable')
      this.publish()
      return
    }
    const generation = ++this.usageGeneration
    this.usageStatus = 'loading'
    this.usageError = null
    this.publish()
    let response
    try {
      response = await reader()
    } catch {
      if (!this.usageStillCurrent(generation)) return
      this.failUsageRead('read-error')
      return
    }
    if (!this.usageStillCurrent(generation)) return
    if (response?.ok !== true
      || response.value === null || typeof response.value !== 'object' || Array.isArray(response.value)
      || !Array.isArray(response.value.providers)) {
      const code = typeof response?.error?.code === 'string' && response.error.code !== ''
        ? response.error.code
        : 'read-error'
      this.failUsageRead(code)
      return
    }
    this.mergeUsagePayload(response.value.providers)
    this.usageStatus = 'ready'
    this.usageError = null
    this.publish()
  }

  /** provider 关联集合只从 effectiveRows 主路由与每条 fallbackModels 解析，不看未保存草稿。 */
  usageRoleRelatedProviders() {
    const related = new Set()
    let rows = []
    try { rows = this.effectiveRows() } catch { rows = [] }
    for (const row of rows) {
      const provider = typeof row.provider === 'string' ? row.provider.trim() : ''
      if (provider !== '') related.add(provider)
      if (Array.isArray(row.fallbackModels)) {
        for (const ref of row.fallbackModels) {
          const parsed = parseRouteRef(ref)
          if (parsed !== undefined) related.add(parsed.provider)
        }
      }
    }
    return related
  }

  usageProviderItems() {
    if (!this.usageEnabled || !this.usageActive) return []
    const related = this.usageRoleRelatedProviders()
    const items = []
    for (const provider of USAGE_PROVIDER_ORDER) {
      const accepted = this.usageByProvider.get(provider)
      const providerError = this.usageProviderErrors.get(provider)
      const raw = accepted ?? providerError
      if (raw === undefined) continue
      const stale = accepted !== undefined
        && (this.usageStaleProviders.has(provider) || this.usageStatus === 'loading')
      items.push(Object.freeze({
        ...clonePlainCatalog(raw),
        roleRelated: related.has(provider),
        configured: raw.kind !== 'unconfigured',
        collapsible: raw.kind === 'unconfigured' && !related.has(provider),
        stale,
        possiblyExpired: stale,
        ...(providerError?.kind === 'error' ? { error: clonePlainCatalog(providerError.error) } : {}),
      }))
    }
    return items
  }

  onScopeChange() {
    if (this.disposed) return
    const snapshot = this.scope.getSnapshot()
    const scopeRevision = snapshot.revision
    const scopeChanged = scopeRevision !== this.statsScopeRevision
    this.statsScopeRevision = scopeRevision
    const nextRoleContent = scopeRoleContent(snapshot)
    const roleContentChanged = nextRoleContent !== this.lastScopeRoleContent
    // 额度偏好与角色内容共用 revision；仅偏好变化必须推进草稿栅栏，而不是制造冲突。
    this.usageEnabled = snapshot.value?.usageEnabled === true
    if (!this.saving && this.drafts !== undefined && scopeRevision !== this.draftRevision) {
      if (roleContentChanged) {
        this.succeeded = false
        if (serializeRows(this.effectiveRows()) === serializeRows(this.draftRows())) this.clearDraft()
        else {
          this.conflicted = true
          this.failed = false
          this.failureKind = null
        }
      } else {
        this.draftRevision = scopeRevision
      }
    }
    this.lastScopeRoleContent = nextRoleContent
    if (roleContentChanged) this.repairSelection()
    if (scopeChanged && this.statsActive) void this.refreshStats()
    this.publish()
  }

  /**
   * 模型目录里该路由声明的推理档位 id 列表。
   * @returns {string[] | undefined} undefined = 目录未就绪 / 模型未知（不校验）；
   *   [] = 模型明确声明不支持推理档位。
   */
  effortsOf(provider, model) {
    // 全局 stale/error/refreshing 或 provider 级 stale：旧元数据只展示，不参与硬校验。
    if (!this.catalogActionable()) return undefined
    if (this.catalogStaleProviderSet().has(provider)) return undefined
    const group = this.lastGoodCatalog.groups.find((candidate) => candidate.id === provider)
    const entry = group?.models?.find((candidate) => candidate.id === model)
    if (entry === undefined) return undefined
    const efforts = entry.reasoning?.efforts
    return Array.isArray(efforts) ? efforts.map((effort) => effort.id) : []
  }

  /** 目录就绪时，provider 不在已注册清单里的角色行（「按可用模型补齐」的作用对象）。 */
  routeGapsOf(rows) {
    // 只读展示：存在 last-good 时即使 stale/error 也保留上次已确认缺口，供 UI 渲染禁用按钮；
    // 是否可操作由 catalogActionable() / catalog.actionable 单独决定（fill 仍先检查 actionable）。
    if (this.lastGoodCatalog === null) return []
    const registered = new Set(this.lastGoodCatalog.groups.map((group) => group.id))
    // 拉取失败的 provider 不在 groups 里，但它是「未知」而非「未注册」——不能据此一键改掉用户的绑定。
    const failed = this.catalogStaleProviderSet()
    return rows
      .filter((row) => typeof row.provider === 'string' && row.provider.trim() !== ''
        && !registered.has(row.provider) && !failed.has(row.provider))
      .map((row) => ({ toolName: row.toolName, provider: row.provider }))
  }

  /**
   * 一键补齐：把 provider 未注册的行改成当前可用路由。
   * 优先用部署默认路由（models.catalog.default），否则取第一个可用 provider 的第一个模型。
   * 只改草稿，用户仍需点「保存」才生效。
   */
  fillUnavailableRoutes() {
    if (!this.editable() || !this.catalogActionable()) return
    const staleProviders = this.catalogStaleProviderSet()
    const confirmedGroups = this.lastGoodCatalog.groups.filter((group) => !staleProviders.has(group.id))
    const gaps = this.routeGapsOf(this.drafts !== undefined ? this.draftRows() : this.effectiveRows())
    if (gaps.length === 0) return
    const registered = new Set(confirmedGroups.map((group) => group.id))
    let target = this.lastGoodCatalog.default
    if (target === undefined || !registered.has(target.provider)) {
      const group = confirmedGroups.find((candidate) => (candidate.models ?? []).length > 0)
      const model = group?.models?.[0]
      target = group === undefined || model === undefined ? undefined : { provider: group.id, model: model.id }
    }
    if (target === undefined) return
    const drafts = this.beginDraft()
    for (const gap of gaps) {
      const row = drafts.get(gap.toolName)
      if (row === undefined) continue
      row.provider = target.provider
      row.model = target.model
      // 目标模型的推理档位与旧模型无关：清掉，避免带着新模型不支持的档位保存。
      delete row.reasoningEffort
    }
    this.markEdited()
    this.publish()
  }

  // --- 编辑动作 ---
  editRole(toolName, field, text) {
    if (!this.editable()) return
    if (field === 'toolName') return this.renameRole(toolName, text)
    if (field === 'teamCompatible') {
      if (typeof text !== 'boolean') return
      const row = this.beginDraft().get(toolName)
      if (row === undefined) return
      if (text) row.teamCompatible = true
      else delete row.teamCompatible
      this.markEdited()
      this.publish()
      return
    }
    if (!TEXT_FIELDS.includes(field)) return
    const row = this.beginDraft().get(toolName)
    if (row === undefined) return
    row[field] = text
    // 切 provider/model 时：新模型不支持的旧档位必须清掉，否则委派预检会失败。
    if (field === 'provider' || field === 'model') {
      const efforts = this.effortsOf(row.provider, row.model)
      if (efforts !== undefined && row.reasoningEffort !== undefined
        && row.reasoningEffort !== '' && !efforts.includes(row.reasoningEffort)) {
        delete row.reasoningEffort
      }
    }
    this.markEdited()
    this.publish()
  }

  renameRole(toolName, text) {
    const name = String(text ?? '').trim()
    if (name === toolName) return
    if (!TOOL_NAME_RE.test(name) || Object.hasOwn(DEFAULT_ROLES, toolName)) return
    const drafts = this.beginDraft()
    const row = drafts.get(toolName)
    if (row === undefined || drafts.has(name)) return
    row.toolName = name
    this.drafts = new Map([...drafts.entries()].map(([key, value]) => [key === toolName ? name : key, value]))
    if (this.selectedToolName === toolName) this.selectedToolName = name
    if (this.focusToolName === toolName) this.focusToolName = name
    this.markEdited()
    this.publish()
  }

  addRole() {
    if (!this.editable()) return
    const drafts = this.beginDraft()
    let index = 1
    while (drafts.has(`role_${index}`)) index += 1
    const toolName = `role_${index}`
    const row = { toolName, provider: '', model: '' }
    drafts.set(toolName, row)
    this.draftOriginByRow.set(row, null)
    this.selectedToolName = toolName
    this.focusToolName = toolName
    this.markEdited()
    this.publish()
  }

  removeRole(toolName) {
    if (!this.editable() || Object.hasOwn(DEFAULT_ROLES, toolName)) return
    const rows = this.visibleRows()
    const index = rows.findIndex((row) => row.toolName === toolName)
    if (index < 0) return
    this.beginDraft().delete(toolName)
    if (this.selectedToolName === toolName) {
      const remaining = rows.filter((row) => row.toolName !== toolName)
      this.selectedToolName = (remaining[index] ?? remaining[index - 1] ?? null)?.toolName ?? null
    }
    this.focusToolName = null
    this.repairSelection()
    this.markEdited()
    this.publish()
  }

  discard() {
    if (this.saving || this.disposed) return
    this.clearDraft()
    this.succeeded = false
    this.focusToolName = null
    this.repairSelection(this.effectiveRows())
    this.publish()
  }

  // --- 写路径 ---
  async save() {
    const snapshot = this.scope.getSnapshot()
    if (this.disposed || this.saving || snapshot.status !== 'ready' || snapshot.writable !== true) return
    if (this.drafts === undefined || !this.isDirty()) return
    // 本地校验拦截：任何一行带非法字段 → 不发起 mutate
    if (this.draftRows().some((row) => invalidFieldsOf(row, this.effortsOf(row.provider, row.model)).length > 0)) {
      this.failed = true
      this.failureKind = 'validation'
      this.succeeded = false
      this.publish()
      return
    }
    // revision 栅栏：起草后他处保存过 → 冲突，拒发 mutate
    if (snapshot.revision !== this.draftRevision) {
      this.conflicted = true
      this.failed = false
      this.failureKind = null
      this.succeeded = false
      this.publish()
      return
    }
    const generation = this.saveGeneration
    const revision = this.draftRevision
    const serializedDraft = serializeRows(this.draftRows())
    const roles = this.draftRows().map(normalizeRow)
    this.saving = true
    this.failed = false
    this.failureKind = null
    this.succeeded = false
    this.conflicted = false
    this.publish()
    // 两个 op 一次提交：enabled=true 让 host 知道「面板已接管」（缺省 false = 未接管 → 回落内置表）；
    // roles 是整表。顺序无关（两个独立路径）。
    try {
      await this.scope.mutate([
        { op: 'set', path: ['enabled'], value: true },
        { op: 'set', path: ['roles'], value: roles },
      ], revision)
    } catch (error) {
      if (generation !== this.saveGeneration || this.disposed) return
      this.saving = false
      const revisionDrift = this.scope.getSnapshot().revision !== revision
      this.conflicted = error?.name === 'SettingsConflictError' || revisionDrift
      this.failed = !this.conflicted
      this.failureKind = this.conflicted ? null : 'write'
      this.repairSelection()
      this.publish()
      return
    }
    if (generation !== this.saveGeneration || this.disposed) return
    const landed = serializeRows(this.effectiveRows()) === serializedDraft
    this.saving = false
    if (landed) {
      this.clearDraft()
      this.succeeded = true
      this.focusToolName = null
      this.repairSelection(this.effectiveRows())
    } else {
      this.conflicted = this.scope.getSnapshot().revision !== revision
      this.failed = !this.conflicted
      this.failureKind = this.conflicted ? null : 'write'
      this.repairSelection()
    }
    this.publish()
  }

  /**
   * 恢复官方推荐：**零覆盖**接管。
   *
   * `enabled=true` + `roles=[]` 在 `mergeRoles` 语义下等于「不做任何覆盖」→ 生效表就是内置表。
   * 不写任何模型名，所以以后内置默认变了会自动跟上，也不会因为抄写而产生过期副本。
   */
  async restoreOfficial() {
    const snapshot = this.scope.getSnapshot()
    if (this.disposed || this.saving || snapshot.status !== 'ready' || snapshot.writable !== true) return
    const generation = this.saveGeneration
    const revision = snapshot.revision
    this.saving = true
    this.failed = false
    this.failureKind = null
    this.succeeded = false
    this.conflicted = false
    this.publish()
    try {
      await this.scope.mutate([
        { op: 'set', path: ['enabled'], value: true },
        { op: 'set', path: ['roles'], value: [] },
      ], revision)
    } catch (error) {
      if (generation !== this.saveGeneration || this.disposed) return
      this.saving = false
      this.conflicted = error?.name === 'SettingsConflictError' || this.scope.getSnapshot().revision !== revision
      this.failed = !this.conflicted
      this.failureKind = this.conflicted ? null : 'restore'
      this.repairSelection()
      this.publish()
      return
    }
    if (generation !== this.saveGeneration || this.disposed) return
    const landedSnapshot = this.scope.getSnapshot()
    const landed = landedSnapshot.value?.enabled === true
      && Array.isArray(landedSnapshot.value?.roles) && landedSnapshot.value.roles.length === 0
    this.saving = false
    if (landed) {
      this.clearDraft()
      this.succeeded = true
      this.focusToolName = null
      this.repairSelection(this.effectiveRows())
    } else {
      this.conflicted = landedSnapshot.revision !== revision
      this.failed = !this.conflicted
      this.failureKind = this.conflicted ? null : 'restore'
      this.repairSelection()
    }
    this.publish()
  }

  retryCatalog() {
    if (this.disposed) return Promise.resolve()
    // 手动刷新立即发起新一代；它就是当前 invalidation 的处理，取消尚未执行的合并微任务。
    // 与事件刷新一样只更新目录投影，不写 scope、不改绑/不改草稿与备用链。
    this.catalogRefreshScheduled = false
    return this.startCatalogRefresh()
  }

  /** 目录是否全局新鲜且可据其进行补齐/推理硬校验（design D4）。 */
  catalogActionable() {
    if (this.disposed || this.catalogError !== null || this.lastGoodCatalog === null) return false
    if (this.catalogStatus !== 'fresh' && this.catalogStatus !== 'refreshing') return false
    // 手动从 fresh 刷新且无新失效：status 是 refreshing，但旧 last-good 仍属当前失效版本，
    // 不得误当全局 stale；一旦 invalidation 领先（或 error/stale）才关闭补齐与硬校验。
    return this.catalogGoodInvalidation === this.catalogInvalidation
  }

  /** 失败/未确认 provider 名单；仅 partial failures 中的 provider 标「可能过期」。 */
  catalogStaleProviderIds() {
    const ids = []
    for (const failure of this.lastGoodCatalog?.failures ?? []) {
      const id = catalogFailureId(failure)
      if (id !== undefined && !ids.includes(id)) ids.push(id)
    }
    return ids
  }

  catalogStaleProviderSet() {
    return new Set(this.catalogStaleProviderIds())
  }

  /**
   * 目录事件桥逐项注册结果：仅当所需 Remote/ctx 订阅缺席或抛错时传非空失败名单，
   * 供 UI 明确提示“自动刷新不可用”并保留手动刷新；全部成功传 []（不显示降级）。
   */
  setCatalogEventBridgeFailures(failures = []) {
    if (this.disposed) return
    const normalized = []
    for (const name of Array.isArray(failures) ? failures : []) {
      if (typeof name === 'string' && name !== '' && !normalized.includes(name)) normalized.push(name)
    }
    const changed = normalized.length !== this.catalogEventFailures.length
      || normalized.some((name, index) => name !== this.catalogEventFailures[index])
    if (!changed) return
    this.catalogEventFailures = Object.freeze(normalized)
    this.publish()
  }

  /**
   * 通知目录失效：同步推进 invalidation、标 stale；同 tick 多个事件只合并调度一个微任务，
   * 可见且非 disposed 时即使已有请求在飞也启动一个尾随新代（design D2/D3）。
   * 隐藏时只记 stale，不发 RPC；不改 drafts/selection/fallbackModels/scope。
   */
  invalidateCatalog() {
    if (this.disposed) return
    this.catalogInvalidation += 1
    const alreadyStale = this.catalogStatus === 'stale' && this.catalogError === null
    this.catalogStatus = 'stale'
    this.catalogError = null
    if (!alreadyStale) this.publish()
    this.scheduleCatalogRefresh()
  }

  /** 可见时合并调度一次尾随请求；隐藏/disposed 只保留 invalidation，等待重进处理。 */
  scheduleCatalogRefresh() {
    if (this.disposed || !this.catalogVisible || this.catalogRefreshScheduled) return
    this.catalogRefreshScheduled = true
    queueMicrotask(() => {
      if (!this.catalogRefreshScheduled) return
      this.catalogRefreshScheduled = false
      if (this.disposed || !this.catalogVisible) return
      void this.startCatalogRefresh()
    })
  }

  /**
   * 发起一轮目录 RPC：每次真正发出请求都 ++catalogGeneration 并捕获 requestInvalidation。
   * 只有 generation 仍是最新且请求覆盖全部 invalidation 的成功才可标 fresh；
   * 旧 generation 的成功/失败/partial 在结算处直接忽略（latest-wins），dispose 同样使结算无效。
   * 这里只改目录字段与投影，不调用 scope.mutate / repairSelection / 路由或备用链重写。
   */
  startCatalogRefresh() {
    if (this.disposed) return Promise.resolve()
    const generation = ++this.catalogGeneration
    const requestInvalidation = this.catalogInvalidation
    this.catalogRequestInvalidation = requestInvalidation
    this.catalogRequestPending = true
    this.catalogStatus = 'refreshing'
    this.catalogError = null
    this.publish()
    const settle = async () => {
      let response
      try {
        response = await this.ctx.remote.models.catalog()
      } catch (error) {
        if (generation !== this.catalogGeneration || this.disposed) return
        this.catalogRequestPending = false
        const code = typeof error?.code === 'string' && error.code !== '' ? error.code : 'catalog-error'
        this.catalogStatus = 'error'
        this.catalogError = Object.freeze({
          kind: this.lastGoodCatalog === null ? 'cold' : 'warm',
          code,
        })
        this.publish()
        if (requestInvalidation !== this.catalogInvalidation) this.scheduleCatalogRefresh()
        return
      }
      if (generation !== this.catalogGeneration || this.disposed) return
      this.catalogRequestPending = false
      if (response && response.ok) {
        this.lastGoodCatalog = makeCatalogSnapshot(response, this.lastGoodCatalog)
        this.catalogError = null
        if (requestInvalidation === this.catalogInvalidation) {
          this.catalogGoodInvalidation = requestInvalidation
          this.catalogStatus = 'fresh'
        } else {
          // 请求开始后又有失效：可作 SWR 使用，但不得把旧代结果标 fresh/确认。
          this.catalogStatus = 'stale'
        }
        this.publish()
        if (requestInvalidation !== this.catalogInvalidation) this.scheduleCatalogRefresh()
        return
      }
      const code = typeof response?.error?.code === 'string' && response.error.code !== ''
        ? response.error.code
        : 'catalog-error'
      this.catalogStatus = 'error'
      this.catalogError = Object.freeze({
        kind: this.lastGoodCatalog === null ? 'cold' : 'warm',
        code,
      })
      this.publish()
      if (requestInvalidation !== this.catalogInvalidation) this.scheduleCatalogRefresh()
    }
    return settle()
  }

  /**
   * 目录合并（对齐 C8 subagentModelCandidates）：目录内路由标 available:true；
   * 已存/草稿路由不在目录 → 保留为 available:false 的选项（不静默丢配置）。
   * 纯投影函数：只读取 lastGoodCatalog 与调用方 rows，不删除/改写草稿、绑定或备用链。
   */
  mergedGroups(rows) {
    const snapshot = this.lastGoodCatalog
    if (snapshot === null) return []
    const seen = new Set()
    const keyOf = (provider, model) => `${provider}\u0000${model}`
    const groups = snapshot.groups.map((group) => ({
      ...group,
      models: (group.models ?? []).map((model) => {
        seen.add(keyOf(group.id, model.id))
        return { ...model, available: true }
      }),
    }))
    const byProvider = new Map(groups.map((group) => [group.id, group]))
    for (const row of rows) {
      const provider = String(row.provider ?? '').trim()
      const model = String(row.model ?? '').trim()
      if (provider === '' || model === '' || seen.has(keyOf(provider, model))) continue
      seen.add(keyOf(provider, model))
      let group = byProvider.get(provider)
      if (group === undefined) {
        group = { id: provider, name: provider, models: [] }
        byProvider.set(provider, group)
        groups.push(group)
      }
      group.models.push({ id: model, name: model, available: false })
    }
    return groups
  }

  projection() {
    const snapshot = this.scope.getSnapshot()
    const takeover = snapshot.value?.enabled === true
    const source = this.drafts !== undefined ? this.draftRows() : this.effectiveRows()
    const dirtyRoleCount = this.dirtyRoleCount(source)
    const rows = source.map((row) => {
      const origin = this.drafts !== undefined ? this.draftOriginByRow.get(row) : undefined
      const modified = this.drafts !== undefined && (origin === null
        || (origin !== undefined && JSON.stringify(normalizeRow(row)) !== this.draftBaselineByName.get(origin)))
      return {
        toolName: row.toolName,
        provider: row.provider ?? '',
        model: row.model ?? '',
        reasoningEffort: row.reasoningEffort ?? '',
        persona: row.persona ?? '',
        summary: row.summary ?? '',
        teamCompatible: row.teamCompatible === true,
        // 备用链随行暴露（面板不编辑它，但保存必须原样带回，见 normalizeRow）
        ...(Array.isArray(row.fallbackModels)
          ? { fallbackModels: [...row.fallbackModels] }
          : {}),
        isCustom: !Object.hasOwn(DEFAULT_ROLES, row.toolName),
        modified,
        invalidFields: invalidFieldsOf(row, this.effortsOf(row.provider, row.model)),
      }
    })
    const selectedRow = rows.find((row) => row.toolName === this.selectedToolName) ?? null
    const dirty = this.isDirty()
    const saveFeedback = this.saving ? 'saving'
      : this.conflicted ? 'conflict'
        : this.failureKind === 'validation' ? 'validation-error'
          : this.failureKind === 'write' ? 'write-error'
            : this.failureKind === 'restore' ? 'restore-error'
              : this.succeeded ? 'success'
                : dirty ? 'dirty' : 'clean'
    return {
      available: snapshot.status === 'ready',
      writable: snapshot.writable === true,
      /** 面板是否已接管生效表（host 侧 Config.enabled）。未接管时 rows 来自 host 快照预填，
       *  不是空表；saving 后由本面板接管。 */
      takeover,
      /** 两态：official = 跟随官方推荐（零覆盖/无配置）；custom = 面板自定义覆盖。 */
      mode: takeover && (snapshot.value?.roles ?? []).length > 0 ? 'custom' : 'official',
      /** 覆盖行数（面板自定义时用于状态行显示）。 */
      overrides: (snapshot.value?.roles ?? []).length,
      dirty,
      hasDrafts: this.drafts !== undefined,
      dirtyRoleCount,
      selectedToolName: selectedRow?.toolName ?? null,
      selectedRow,
      focusToolName: this.focusToolName,
      saving: this.saving,
      failed: this.failed,
      failureKind: this.failureKind,
      succeeded: this.succeeded,
      saveFeedback,
      conflicted: this.conflicted,
      rows,
      // 目录投影只读派生自 lastGoodCatalog/状态；刷新/失败/partial 都不得在这里或调用方
      // 触发 repairSelection、scope.mutate 或路由/备用链重写。
      catalog: {
        status: this.catalogStatus,
        groups: this.mergedGroups(rows),
        partial: this.lastGoodCatalog?.partial === true,
        error: this.catalogError,
        staleProviders: this.catalogStaleProviderIds(),
        hasLastGood: this.lastGoodCatalog !== null,
        actionable: this.catalogActionable(),
        autoRefreshAvailable: this.catalogEventFailures.length === 0,
      },
      /** provider 未注册的行（catalog 就绪才计算）。 */
      routeGaps: this.routeGapsOf(this.drafts !== undefined ? this.draftRows() : rows),
      basePresent: Array.isArray(snapshot.base?.roles),
      stats: Object.freeze({
        status: this.statsStatus,
        error: this.statsError,
        active: this.statsActive,
        epoch: this.statsEpoch,
        view: projectStatsView({
          effectiveRows: this.effectiveRows(),
          statsPayload: {
            version: 1,
            statsEpoch: this.statsEpoch,
            updatedAt: this.statsUpdatedAt,
            roles: [...this.statsByName.values()],
            effectiveRoutes: this.statsEffectiveRoutes,
          },
        }),
      }),
      // 额度/余额公开投影：关闭或离开时 providers 恒空（无数值），私有 last-good 仅在重新激活
      // 且开启后以 possiblyExpired 展示；任何刷新/切换都不触碰 rows/选择/fallbackModels/scope。
      usage: Object.freeze({
        enabled: this.usageEnabled,
        active: this.usageActive,
        status: this.usageStatus,
        error: this.usageError,
        channelAvailable: typeof this.usageReader === 'function',
        modelSettingsAvailable: this.modelSettingsNavigator !== undefined,
        providers: Object.freeze(this.usageProviderItems()),
      }),
    }
  }
}
