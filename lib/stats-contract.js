// host/client 共享的统计 Remote 纯事实。不得导入 host 模块、cordis 或 zod。

export const STATS_REMOTE_PACKAGE = 'dsh-rolegroup'
export const STATS_SERVICE_KEY = 'rolegroupStats'
export const STATS_REMOTE_NAMESPACE = 'rolegroupStats'
export const STATS_REMOTE_METHOD = 'read'
export const STATS_REMOTE_ENDPOINT = 'rolegroupStats/read'
export const STATS_REMOTE_ENDPOINT_ID = `${STATS_REMOTE_PACKAGE}#${STATS_REMOTE_ENDPOINT}`

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

const STATS_DESCRIPTOR = deepFreeze({
  id: STATS_REMOTE_ENDPOINT_ID,
  service: STATS_SERVICE_KEY,
  namespace: STATS_REMOTE_NAMESPACE,
  method: STATS_REMOTE_METHOD,
  invocation: { kind: 'direct' },
  parameters: [],
  result: { mode: 'src-json' },
})

export function createStatsDescriptor() {
  return STATS_DESCRIPTOR
}

export function createStatsHostContribution() {
  return deepFreeze({
    package: STATS_REMOTE_PACKAGE,
    face: 'host',
    schemas: [],
    model: { services: [], events: [], objects: [] },
    invocations: [STATS_DESCRIPTOR],
  })
}

export function createStatsRemoteContribution() {
  return deepFreeze({
    package: STATS_REMOTE_PACKAGE,
    descriptors: [STATS_DESCRIPTOR],
  })
}
