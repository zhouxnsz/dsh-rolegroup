// 统计页纯投影：当前配置行与历史 stats 角色的并集；不读写配置草稿，不发 Remote。

function emptyRole(toolName) {
  return {
    toolName,
    total: 0,
    succeeded: 0,
    trueFailures: 0,
    uncodedFailures: 0,
    cancelled: 0,
    nestedAttempts: 0,
    unknownTools: 0,
    degraded: 0,
    failureCodes: [],
    routes: [],
    firstCountedAt: null,
    lastUsedAt: null,
  }
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

function routeDetail(role, route) {
  if (route.kind === 'unknown') return `${role.toolName} → unknown/${route.reason}`
  const primary = route.kind === 'fallback' ? `（主 ${route.primary}）` : ''
  return `${role.toolName} → ${route.provider}/${route.model}${primary}`
}

const padTime = (value) => String(value).padStart(2, '0')
const localDayNumber = (date) => Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000)

/** 有效时间戳转本地 YYYY-MM-DD；无效输入返回 null。 */
export function formatStatsDate(value) {
  if (value === null || value === undefined || value === '') return null
  const date = new Date(value)
  if (typeof value === 'string' && value.trim() === '') return null
  if (!Number.isFinite(date.getTime())) return null
  return `${date.getFullYear()}-${padTime(date.getMonth() + 1)}-${padTime(date.getDate())}`
}

/** 最近使用：今天 HH:mm / 昨天 / N 天前；跨年或 ≥7 天用本地日期。 */
export function formatStatsTimestamp(value, now, labels) {
  if (value === null || value === undefined || value === '') return labels.never
  const target = new Date(value)
  const current = now instanceof Date ? now : new Date(now)
  if (!Number.isFinite(target.getTime()) || !Number.isFinite(current.getTime())) return labels.never
  if (target.getFullYear() !== current.getFullYear()) return formatStatsDate(value)
  const days = localDayNumber(current) - localDayNumber(target)
  if (days === 0) return `${labels.today} ${padTime(target.getHours())}:${padTime(target.getMinutes())}`
  if (days === 1) return labels.yesterday
  if (days >= 2 && days <= 6) return labels.days.replace('{count}', String(days))
  return formatStatsDate(value)
}

export function projectStatsView({ effectiveRows = [], statsPayload = {}, now = new Date() } = {}) {
  const nowMs = (now instanceof Date ? now : new Date(now)).getTime()
  const currentByName = new Map(effectiveRows.map((row) => [row.toolName, row]))
  const statsByName = new Map((Array.isArray(statsPayload?.roles) ? statsPayload.roles : []).map((role) => [role.toolName, role]))
  const effectiveRoutes = new Map((Array.isArray(statsPayload?.effectiveRoutes) ? statsPayload.effectiveRoutes : [])
    .map((route) => [route.toolName, route]))
  const names = new Set([...currentByName.keys(), ...statsByName.keys()])
  const rows = [...names].map((toolName) => {
    const current = currentByName.get(toolName)
    const role = statsByName.get(toolName) ?? emptyRole(toolName)
    const currentRoute = effectiveRoutes.get(toolName)
    const historicalRoute = role.routes.find((route) => route.kind === 'primary' || route.kind === 'fallback')
    const provider = currentRoute?.provider ?? current?.provider ?? historicalRoute?.provider ?? ''
    const model = currentRoute?.model ?? current?.model ?? historicalRoute?.model ?? ''
    return {
      ...role,
      removed: current === undefined,
      idle: role.total === 0,
      currentDegraded: currentRoute?.kind === 'fallback',
      provider,
      model,
      routeLabel: provider && model ? `${provider}/${model}` : '',
      ratio: 0, // 全部行建好后按当前最大 total 计算
    }
  })
  rows.sort((left, right) => right.total - left.total || left.toolName.localeCompare(right.toolName))
  const maxTotal = Math.max(0, ...rows.map((row) => row.total))
  for (const row of rows) row.ratio = maxTotal === 0 ? 0 : row.total / maxTotal

  const summary = {
    total: rows.reduce((sum, row) => sum + row.total, 0),
    trueFailures: rows.reduce((sum, row) => sum + row.trueFailures, 0),
    active: rows.filter((row) => currentByName.has(row.toolName) && row.total > 0).length,
    current: effectiveRows.length,
    lastUsedAt: rows.reduce((latest, row) => {
      if (typeof row.lastUsedAt !== 'string') return latest
      if (latest === null) return row.lastUsedAt
      return Date.parse(row.lastUsedAt) > Date.parse(latest) ? row.lastUsedAt : latest
    }, null),
  }

  const failures = []
  for (const row of rows) {
    for (const failure of row.failureCodes) {
      failures.push({ kind: 'failure', code: failure.code, toolName: row.toolName, count: failure.count })
    }
  }
  for (const [kind, key] of [['cancelled', 'cancelled'], ['nested', 'nestedAttempts'], ['unknown', 'unknownTools'], ['uncoded', 'uncodedFailures']]) {
    failures.push({ kind, count: rows.reduce((sum, row) => sum + row[key], 0) })
  }

  const routes = ['primary', 'fallback', 'unknown'].map((kind) => ({
    kind,
    count: rows.reduce((sum, row) => sum + row.routes.filter((route) => route.kind === kind)
      .reduce((count, route) => count + route.count, 0), 0),
  }))
  const routedTotal = routes.reduce((sum, route) => sum + route.count, 0)
  for (const route of routes) route.percent = routedTotal === 0 ? 0 : Math.round(route.count / routedTotal * 100)
  const routeDetails = []
  for (const row of rows) {
    for (const route of row.routes) {
      routeDetails.push({ kind: route.kind, toolName: row.toolName, label: routeDetail(row, route), count: route.count })
    }
  }

  return deepFreeze({
    now: nowMs,
    summary,
    rows,
    failures,
    routes,
    routeDetails,
    statsEpoch: statsPayload?.statsEpoch ?? null,
    updatedAt: statsPayload?.updatedAt ?? null,
  })
}
