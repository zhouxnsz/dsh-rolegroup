// host/client 共享的只读额度与余额契约（纯数据；不得导入 host 模块、cordis、credentials 或 zod）。
//
// 版本与兼容性：
// - endpoint / descriptor id 保持 dsh-rolegroup#rolegroupUsage/read（namespace/method 不变）。
// - Typert 贡献按 package+face 查重：stats 已占用 dsh-rolegroup#host / dsh-rolegroup#client；
//   因此本能力的 contribution.package 独立为 dsh-rolegroup-usage（descriptor.id 前缀无需等于 package）。

export const USAGE_REMOTE_PACKAGE = 'dsh-rolegroup'
export const USAGE_CONTRIBUTION_PACKAGE = 'dsh-rolegroup-usage'
export const USAGE_SERVICE_KEY = 'rolegroupUsage'
export const USAGE_REMOTE_NAMESPACE = 'rolegroupUsage'
export const USAGE_REMOTE_METHOD = 'read'
export const USAGE_REMOTE_ENDPOINT = 'rolegroupUsage/read'
export const USAGE_REMOTE_ENDPOINT_ID = `${USAGE_REMOTE_PACKAGE}#${USAGE_REMOTE_ENDPOINT}`

export const USAGE_PROVIDER_IDS = Object.freeze(['opencode-go', 'deepseek-account'])
export const USAGE_KINDS = Object.freeze(['usage-windows', 'wallets', 'unconfigured', 'unsupported', 'error'])
export const USAGE_WINDOW_IDS = Object.freeze(['rolling', 'weekly', 'monthly'])
export const USAGE_WINDOW_STATUSES = Object.freeze(['ok', 'rate-limited'])
export const USAGE_WALLET_KINDS = Object.freeze(['recharge', 'bonus'])
export const USAGE_UNCONFIGURED_REASONS = Object.freeze(['missing-profile', 'missing-credentials'])
export const USAGE_UNSUPPORTED_REASONS = Object.freeze(['current-auth-not-queryable'])
export const USAGE_ERROR_CODES = Object.freeze([
  'invalid-key',
  'no-entitlement',
  'query-rate-limited',
  'timeout',
  'invalid-response',
  'network',
  'unavailable',
])
export const USAGE_CLIENT_METADATA_KEYS = Object.freeze(['version', 'locale', 'timezoneOffsetSeconds'])

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

// Client $mount 会拒绝 src-json 输入参数（dsh-api-gateway/src/client/index.ts:805-819），
// 因此 metadata 使用真实 strict 解析器；result 仍保持 src-json。无需向插件新增 zod 依赖。
function createUsageClientMetadataSchema() {
  return Object.freeze({
    parse(value) {
      if (!isValidUsageClientMetadata(value)) throw new TypeError('Invalid usage client metadata')
      return Object.freeze({
        version: value.version,
        locale: value.locale,
        timezoneOffsetSeconds: value.timezoneOffsetSeconds,
      })
    },
  })
}

const USAGE_CLIENT_METADATA_CODEC = deepFreeze({
  mode: 'strict',
  typeSymbol: 'dsh-rolegroup/usage#UsageClientMetadata',
  create: createUsageClientMetadataSchema,
  jsonSchema: {
    type: 'object',
    properties: {
      version: { type: 'string', minLength: 1 },
      locale: { type: 'string', minLength: 1 },
      timezoneOffsetSeconds: { type: 'number' },
    },
    required: ['version', 'locale', 'timezoneOffsetSeconds'],
    additionalProperties: false,
  },
})

const CLIENT_PARAMETER = deepFreeze({
  name: 'client',
  wire: 'client',
  source: 'json',
  codec: USAGE_CLIENT_METADATA_CODEC,
  strictCodec: USAGE_CLIENT_METADATA_CODEC,
})

const USAGE_DESCRIPTOR = deepFreeze({
  id: USAGE_REMOTE_ENDPOINT_ID,
  service: USAGE_SERVICE_KEY,
  namespace: USAGE_REMOTE_NAMESPACE,
  method: USAGE_REMOTE_METHOD,
  invocation: { kind: 'direct' },
  parameters: [CLIENT_PARAMETER],
  result: { mode: 'src-json' },
})

export function createUsageDescriptor() {
  return USAGE_DESCRIPTOR
}

export function createUsageHostContribution() {
  return deepFreeze({
    package: USAGE_CONTRIBUTION_PACKAGE,
    face: 'host',
    schemas: [],
    model: { services: [], events: [], objects: [] },
    invocations: [USAGE_DESCRIPTOR],
  })
}

export function createUsageRemoteContribution() {
  return deepFreeze({
    package: USAGE_CONTRIBUTION_PACKAGE,
    descriptors: [USAGE_DESCRIPTOR],
  })
}

/**
 * 只接受展示元数据三字段且值合法；任何 credential/token/apiKey/路由字段或额外键都拒绝。
 * Host 与 Remote 都必须先经过此检查才能触碰 adapter / provider 服务。
 */
export function isValidUsageClientMetadata(client) {
  if (client === null || typeof client !== 'object' || Array.isArray(client)) return false
  const keys = Object.keys(client)
  if (keys.length !== USAGE_CLIENT_METADATA_KEYS.length) return false
  if (!keys.every((key) => USAGE_CLIENT_METADATA_KEYS.includes(key))) return false
  return typeof client.version === 'string' && client.version.trim() !== ''
    && typeof client.locale === 'string' && client.locale.trim() !== ''
    && typeof client.timezoneOffsetSeconds === 'number' && Number.isFinite(client.timezoneOffsetSeconds)
}
