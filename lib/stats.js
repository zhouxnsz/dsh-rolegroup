// 角色调用统计的纯数据面：不读任务参数，不做 IO，不依赖 host/cordis。

const CANCEL_CODES = ['ABORTED', 'ABORTED_BEFORE_DISPATCH']

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function safeCount(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0
}

function validDate(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

function emptyRole(toolName) {
  return {
    toolName,
    total: 0,
    succeeded: 0,
    trueFailures: 0,
    uncodedFailures: 0,
    cancelled: 0,
    cancelByCode: { ABORTED: 0, ABORTED_BEFORE_DISPATCH: 0 },
    nestedAttempts: 0,
    unknownTools: 0,
    degraded: 0,
    failureCodes: [],
    routes: [],
    firstCountedAt: null,
    lastUsedAt: null,
  }
}

function normalizeFailureCodes(value) {
  if (!Array.isArray(value)) return []
  const byCode = new Map()
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.code !== 'string' || entry.code.trim() === '') continue
    byCode.set(entry.code, (byCode.get(entry.code) ?? 0) + safeCount(entry.count))
  }
  return [...byCode].map(([code, count]) => ({ code, count })).sort((a, b) => a.code.localeCompare(b.code))
}

function normalizeRoutes(value) {
  if (!Array.isArray(value)) return []
  const routes = []
  for (const entry of value) {
    if (!isRecord(entry)) continue
    const count = safeCount(entry.count)
    if (entry.kind === 'primary' || entry.kind === 'fallback') {
      routes.push({
        kind: entry.kind,
        provider: typeof entry.provider === 'string' ? entry.provider : '',
        model: typeof entry.model === 'string' ? entry.model : '',
        ...(entry.kind === 'fallback' ? { primary: typeof entry.primary === 'string' ? entry.primary : '' } : {}),
        count,
      })
    } else if (entry.kind === 'unknown') {
      routes.push({
        kind: 'unknown',
        reason: entry.reason === 'reconfiguring' ? 'reconfiguring' : 'unmapped',
        count,
      })
    }
  }
  return routes
}

/** @param {string} statsEpoch */
export function createEmptyStats(statsEpoch) {
  return deepFreeze({ version: 1, statsEpoch, updatedAt: null, roles: [] })
}

/**
 * 将磁盘 JSON 归一为安全 v1；版本与根节点的诊断由 readStatsFile 负责。
 * 非法计数归零，非法日期归 null；不一致的主桶/路由合计按确定规则修复。
 */
export function normalizeStats(raw) {
  if (!isRecord(raw) || raw.version !== 1) return createEmptyStats(null)
  const roles = []
  const seen = new Set()
  for (const entry of Array.isArray(raw.roles) ? raw.roles : []) {
    if (!isRecord(entry) || typeof entry.toolName !== 'string' || entry.toolName === '' || seen.has(entry.toolName)) continue
    seen.add(entry.toolName)
    const cancelByCode = {
      ABORTED: safeCount(entry.cancelByCode?.ABORTED),
      ABORTED_BEFORE_DISPATCH: safeCount(entry.cancelByCode?.ABORTED_BEFORE_DISPATCH),
    }
    const succeeded = safeCount(entry.succeeded)
    const trueFailures = safeCount(entry.trueFailures)
    const cancelled = cancelByCode.ABORTED + cancelByCode.ABORTED_BEFORE_DISPATCH
    const nestedAttempts = safeCount(entry.nestedAttempts)
    const unknownTools = safeCount(entry.unknownTools)
    const total = succeeded + trueFailures + cancelled + nestedAttempts + unknownTools
    let routes = normalizeRoutes(entry.routes)
    if (routes.reduce((sum, route) => sum + route.count, 0) !== total) {
      routes = [{ kind: 'unknown', reason: 'unmapped', count: total }]
    }
    roles.push({
      ...emptyRole(entry.toolName),
      total,
      succeeded,
      trueFailures,
      uncodedFailures: Math.min(safeCount(entry.uncodedFailures), trueFailures),
      cancelled,
      cancelByCode,
      nestedAttempts,
      unknownTools,
      degraded: Math.min(safeCount(entry.degraded), total),
      failureCodes: normalizeFailureCodes(entry.failureCodes),
      routes,
      firstCountedAt: validDate(entry.firstCountedAt),
      lastUsedAt: validDate(entry.lastUsedAt),
    })
  }
  return deepFreeze({
    version: 1,
    statsEpoch: validDate(raw.statsEpoch),
    updatedAt: validDate(raw.updatedAt),
    roles,
  })
}

function safeDepth(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0
}

/** 分类只读 exec.name/agent 深度与 result 错误码，绝不读取 exec.arguments。 */
export function classifyToolResult(exec, result) {
  const headerDepth = safeDepth(exec?.agent?.session?.header?.delegationDepth)
  const runtimeDepth = safeDepth(exec?.agent?.options?.subagentDepth)
  const callerDepth = Math.max(headerDepth, runtimeDepth)
  if (callerDepth >= 1) return { bucket: 'nestedAttempts', code: null, callerDepth }

  const rawCode = result?.error?.info?.code
  const code = typeof rawCode === 'string' && rawCode.trim() !== '' ? rawCode : null
  if (result?.isError === false) return { bucket: 'succeeded', code: null, callerDepth }
  if (CANCEL_CODES.includes(code)) return { bucket: 'cancelled', code, callerDepth }
  if (code === 'UNKNOWN_TOOL') return { bucket: 'unknownTools', code, callerDepth }
  return { bucket: 'trueFailures', code, callerDepth }
}

function routeKey(route) {
  return JSON.stringify(route.kind === 'fallback'
    ? [route.kind, route.provider, route.model, route.primary]
    : route.kind === 'primary'
      ? [route.kind, route.provider, route.model]
      : [route.kind, route.reason])
}

function normalizeRouteForCall(route) {
  if (route?.kind === 'primary' || route?.kind === 'fallback') {
    return {
      kind: route.kind,
      provider: typeof route.provider === 'string' ? route.provider : '',
      model: typeof route.model === 'string' ? route.model : '',
      ...(route.kind === 'fallback' ? { primary: typeof route.primary === 'string' ? route.primary : '' } : {}),
    }
  }
  return {
    kind: 'unknown',
    reason: route?.kind === 'unknown' && route.reason === 'reconfiguring' ? 'reconfiguring' : 'unmapped',
  }
}

/** 追加配置/历史在册名；调用方可在 compose 时空数组传入，旧名仍保留。 */
export function addTrackedRoleNames(trackedNames, roles) {
  for (const role of Array.isArray(roles) ? roles : []) {
    if (typeof role?.toolName === 'string' && role.toolName !== '') trackedNames.add(role.toolName)
  }
  return trackedNames
}

export function reduceToolResult(stats, exec, result, { trackedNames, routeFor, now }) {
  const toolName = exec?.name
  if (typeof toolName !== 'string' || !trackedNames.has(toolName)) return stats

  const classification = classifyToolResult(exec, result)
  const timestamp = now.toISOString()
  const existing = stats.roles.find((role) => role.toolName === toolName)
  const role = existing === undefined ? emptyRole(toolName) : {
    ...existing,
    cancelByCode: { ...existing.cancelByCode },
    failureCodes: existing.failureCodes.map((entry) => ({ ...entry })),
    routes: existing.routes.map((route) => ({ ...route })),
  }

  role.total += 1
  role[classification.bucket] += 1
  if (classification.bucket === 'cancelled') role.cancelByCode[classification.code] += 1
  if (classification.bucket === 'trueFailures') {
    if (classification.code === null) role.uncodedFailures += 1
    else {
      const failure = role.failureCodes.find((entry) => entry.code === classification.code)
      if (failure) failure.count += 1
      else role.failureCodes.push({ code: classification.code, count: 1 })
      role.failureCodes.sort((a, b) => a.code.localeCompare(b.code))
    }
  }

  const route = normalizeRouteForCall(routeFor(toolName))
  if (route.kind === 'fallback') role.degraded += 1
  const key = routeKey(route)
  const routeEntry = role.routes.find((entry) => routeKey(entry) === key)
  if (routeEntry) routeEntry.count += 1
  else role.routes.push({ ...route, count: 1 })

  role.firstCountedAt = existing?.firstCountedAt ?? timestamp
  role.lastUsedAt = timestamp
  const roles = stats.roles.filter((entry) => entry.toolName !== toolName)
  roles.push(role)
  return deepFreeze({ ...stats, updatedAt: timestamp, roles })
}

/** 当前路由账本：Map 只在 finalizeValid 重建，compose 栅栏优先于旧映射。 */
export function createRouteBook() {
  let effectiveRoutes = new Map()
  let reconfiguring = false
  return {
    beginReconfigure() {
      reconfiguring = true
    },
    initializePrimaries(registered) {
      for (const role of Array.isArray(registered) ? registered : []) {
        if (typeof role?.toolName !== 'string' || role.toolName === '') continue
        effectiveRoutes.set(role.toolName, Object.freeze({
          toolName: role.toolName,
          kind: 'primary',
          provider: role.provider,
          model: role.model,
        }))
      }
    },
    finalizeValid(valid, degradedRoutes = []) {
      const next = new Map()
      for (const role of Array.isArray(valid) ? valid : []) {
        if (typeof role?.toolName !== 'string' || role.toolName === '') continue
        const degraded = degradedRoutes.find((entry) => entry?.toolName === role.toolName)
        next.set(role.toolName, Object.freeze(degraded
          ? {
              toolName: role.toolName,
              kind: 'fallback',
              provider: role.provider,
              model: role.model,
              primary: degraded.primary,
            }
          : {
              toolName: role.toolName,
              kind: 'primary',
              provider: role.provider,
              model: role.model,
            }))
      }
      effectiveRoutes = next
      reconfiguring = false
    },
    routeFor(toolName) {
      if (reconfiguring) return Object.freeze({ kind: 'unknown', reason: 'reconfiguring' })
      const route = effectiveRoutes.get(toolName)
      if (!route) return Object.freeze({ kind: 'unknown', reason: 'unmapped' })
      const { toolName: _toolName, ...bucket } = route
      return Object.freeze(bucket)
    },
    snapshot() {
      return Object.freeze([...effectiveRoutes.values()])
    },
  }
}

function routeText(route) {
  if (route.kind === 'primary') return `主 ${route.provider}/${route.model} ×${route.count}`
  if (route.kind === 'fallback') return `备用 ${route.provider}/${route.model}（主 ${route.primary}）×${route.count}`
  return `unknown/${route.reason} ×${route.count}`
}

export function renderStatsText(payload, _options = {}) {
  const roles = [...(Array.isArray(payload?.roles) ? payload.roles : [])]
    .sort((a, b) => b.total - a.total || a.toolName.localeCompare(b.toolName))
  const sum = (key) => roles.reduce((total, role) => total + role[key], 0)
  const lines = [
    'dsh-rolegroup stats — 本机角色调用统计',
    `statsEpoch：${payload?.statsEpoch ?? '未知'}`,
    `总累计：${sum('total')}；真失败：${sum('trueFailures')}；取消：${sum('cancelled')}；嵌套：${sum('nestedAttempts')}；未知工具：${sum('unknownTools')}`,
  ]
  if (roles.length === 0) {
    lines.push('尚无角色调用')
    return lines.join('\n')
  }
  for (const role of roles) {
    lines.push(
      `${role.toolName}：${role.total} 次；真失败 ${role.trueFailures}；取消 ${role.cancelled}；嵌套 ${role.nestedAttempts}；降级 ${role.degraded}；最近使用 ${role.lastUsedAt ?? '从未'}`,
      `  路由分布：${role.routes.map(routeText).join('；') || '无'}`,
    )
  }
  return lines.join('\n')
}
