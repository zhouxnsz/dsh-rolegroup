// dsh-rolegroup client —— RolegroupCardController（plans/v0.3-gui-panel.md §2.4，纯 JS，node 可测）。
// 对齐官方 SubagentModelSelectionCard controller 先例（§0.2 C8）：
//   草稿 Map<toolName, SectionRole> + draftRevision 栅栏 + scope.mutate([{op:'set',...}], draftRevision)
//   整段写回；revision 漂移（他处保存）→ conflicted:true 且拒发 mutate。
// scope 契约 = 0.1.7 的 ConfigFormController（`ctx.configForms.get(entryId)` 的返回面）：
//   getSnapshot() → {status, value, base, user, revision, writable, mode}；subscribe(cb) → 退订函数；
//   mutate(ops, expectedRevision)；unset(field) = 清字段回落组合层（客户端无 clear，resetToBase 走 unset）。
// 零浏览器依赖：不触 DOM、不引 UI 框架；文案一律走 locales.js 的 key，本文件不含用户可见文案。
// @module dsh-rolegroup/client-controller

import { DEFAULT_ROLES, TOOL_NAME_RE } from '../../lib/roles.js'
import { projectStatsView } from './stats-view.js'

/** 可经 editRole 文本编辑的字段（toolName 走专门的重命名路径）。v0.5：readonly 已移除。 */
const TEXT_FIELDS = ['provider', 'model', 'reasoningEffort', 'persona', 'summary']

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
function createSnapshotStore(getProjection, onFirstSubscribe) {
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
      return () => listeners.delete(cb)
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
 *     catalog: {status:'idle'|'loading'|'ready'|'error', groups, partial}, basePresent }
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
    this.catalogGroups = []        // models.catalog 原始 groups
    this.catalogDefault = undefined // models.catalog.default（部署默认路由，用于一键补齐）
    this.catalogPartial = false
    this.catalogFailures = []      // models.catalog.failures（拉取失败的 provider，id=provider id）
    this.catalogStatus = 'idle'
    this.lastTakeover = this.scope.getSnapshot().value?.enabled === true
    this.saveGeneration = 0
    this.catalogGeneration = 0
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
    this.store = createSnapshotStore(() => this.projection(), () => {
      // catalog 懒加载：卡片展开（组件首次订阅）且 idle 时才拉取
      if (this.catalogStatus === 'idle') this.loadCatalog()
    })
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
    }
  }

  /** 停止观察 scope 并压制迟到的写/目录/配置结算。 */
  dispose() {
    this.disposed = true
    this.saveGeneration += 1
    this.catalogGeneration += 1
    this.statsGeneration += 1
    this.statsActive = false
    this.unsubscribeScope?.()
    this.store.clear()
  }

  // --- 读取面 ---
  /** host 侧 `enabled` 位：true = 本面板接管生效表。 */
  isTakeover() {
    return this.scope.getSnapshot().value?.enabled === true
  }

  /**
   * 当前生效行（未被草稿覆盖时的基准）。
   * 面板已接管（或面板层已存了行）时用 settings 层的 roles；否则用内置表
   * （客户端已打包 DEFAULT_ROLES，不请求宿主）。
   */
  effectiveRows() {
    const snapshot = this.scope.getSnapshot()
    const panelRows = Array.isArray(snapshot.value?.roles) ? snapshot.value.roles : []
    // 接管态：面板必须显示**整张生效表**——未出现在覆盖表里的内置角色补成普通行（携带内置路由与
    // 备用链）。否则新增内置角色对老用户彻底隐身（v0.8 vision 的真实反馈）。
    if (snapshot.value?.enabled === true) return fillBuiltinRows(panelRows)
    if (panelRows.length > 0) return panelRows
    // 未接管 = 没有任何覆盖 → 生效表就是内置表（客户端已打包 DEFAULT_ROLES，不用请求宿主）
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

  onScopeChange() {
    if (this.disposed) return
    const scopeRevision = this.scope.getSnapshot().revision
    const scopeChanged = scopeRevision !== this.statsScopeRevision
    this.statsScopeRevision = scopeRevision
    // 外部（他处保存/热重载）推进了 revision：草稿与新生效值一致则静默收编，否则置冲突（对齐 C8）
    if (!this.saving && this.drafts !== undefined && this.scope.getSnapshot().revision !== this.draftRevision) {
      this.succeeded = false
      if (serializeRows(this.effectiveRows()) === serializeRows(this.draftRows())) this.clearDraft()
      else {
        this.conflicted = true
        this.failed = false
        this.failureKind = null
      }
    }
    this.lastTakeover = this.isTakeover()
    this.repairSelection()
    if (scopeChanged && this.statsActive) void this.refreshStats()
    this.publish()
  }

  /**
   * 模型目录里该路由声明的推理档位 id 列表。
   * @returns {string[] | undefined} undefined = 目录未就绪 / 模型未知（不校验）；
   *   [] = 模型明确声明不支持推理档位。
   */
  effortsOf(provider, model) {
    if (this.catalogStatus !== 'ready') return undefined
    const group = this.catalogGroups.find((candidate) => candidate.id === provider)
    const entry = group?.models?.find((candidate) => candidate.id === model)
    if (entry === undefined) return undefined
    const efforts = entry.reasoning?.efforts
    return Array.isArray(efforts) ? efforts.map((effort) => effort.id) : []
  }

  /** 目录就绪时，provider 不在已注册清单里的角色行（「按可用模型补齐」的作用对象）。 */
  routeGapsOf(rows) {
    if (this.catalogStatus !== 'ready') return []
    const registered = new Set(this.catalogGroups.map((group) => group.id))
    // 拉取失败的 provider 不在 groups 里，但它是「未知」而非「未注册」——不能据此一键改掉用户的绑定。
    const failed = new Set(this.catalogFailures.map((failure) => failure.id))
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
    if (!this.editable() || this.catalogStatus !== 'ready') return
    const gaps = this.routeGapsOf(this.drafts !== undefined ? this.draftRows() : this.effectiveRows())
    if (gaps.length === 0) return
    const registered = new Set(this.catalogGroups.map((group) => group.id))
    let target = this.catalogDefault
    if (target === undefined || !registered.has(target.provider)) {
      const group = this.catalogGroups.find((candidate) => (candidate.models ?? []).length > 0)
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
    return this.loadCatalog()
  }

  async loadCatalog() {
    if (this.disposed || this.catalogStatus === 'loading') return
    const generation = this.catalogGeneration
    this.catalogStatus = 'loading'
    this.catalogPartial = false
    this.publish()
    try {
      const response = await this.ctx.remote.models.catalog()
      if (generation !== this.catalogGeneration || this.disposed) return
      if (response && response.ok) {
        this.catalogGroups = response.value?.groups ?? []
        this.catalogDefault = response.value?.default
        this.catalogFailures = response.value?.failures ?? []
        this.catalogPartial = this.catalogFailures.length > 0
        this.catalogStatus = 'ready'
      } else {
        this.catalogStatus = 'error'
      }
    } catch {
      if (generation !== this.catalogGeneration || this.disposed) return
      this.catalogStatus = 'error'
    }
    this.publish()
  }

  /**
   * 目录合并（对齐 C8 subagentModelCandidates）：目录内路由标 available:true；
   * 已存/草稿路由不在目录 → 保留为 available:false 的选项（不静默丢配置）。
   */
  mergedGroups(rows) {
    if (this.catalogStatus !== 'ready') return []
    const seen = new Set()
    const keyOf = (provider, model) => `${provider}\u0000${model}`
    const groups = this.catalogGroups.map((group) => ({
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
      catalog: { status: this.catalogStatus, groups: this.mergedGroups(rows), partial: this.catalogPartial },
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
    }
  }
}
