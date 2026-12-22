// Host-only 额度/余额适配器：OpenCode 官方 usage 端点与 DeepSeek 账号钱包。
// 凭据只在 Host 读取；对外只返回共享 tagged union，错误仅固定 code + 安全文案。
import {
  USAGE_PROVIDER_IDS,
  isValidUsageClientMetadata,
} from './usage-contract.js'

export const OPENCODE_USAGE_URL = 'https://opencode.ai/inference/go/v1/usage'
export const OPENCODE_DEFAULT_API_KEY_REF = 'OPENCODE_API_KEY'
export const DEEPSEEK_ACCOUNT_PROVIDER_ID = 'deepseek-account'
export const OPENCODE_PROVIDER_ID = 'opencode-go'

const DEFAULT_TIMEOUT_MS = 10_000
const SAFE_MESSAGES = Object.freeze({
  'invalid-key': 'OpenCode API key is invalid',
  'no-entitlement': 'OpenCode Go is not available for this key',
  'query-rate-limited': 'usage query is rate-limited; retry later',
  timeout: 'usage query timed out',
  'invalid-response': 'usage response was invalid',
  network: 'usage network request failed',
  unavailable: 'usage data is unavailable',
})

function safeGet(ctx, name) {
  try { return ctx?.get?.(name) } catch { return undefined }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function safeErrorEntry(provider, code, queriedAt) {
  const safeCode = Object.hasOwn(SAFE_MESSAGES, code) ? code : 'unavailable'
  return Object.freeze({
    provider,
    kind: 'error',
    queriedAt,
    error: Object.freeze({ code: safeCode, message: SAFE_MESSAGES[safeCode] }),
  })
}

function unconfiguredEntry(provider, reason) {
  return Object.freeze({
    provider,
    kind: 'unconfigured',
    reason: reason === 'missing-profile' ? 'missing-profile' : 'missing-credentials',
  })
}

/** Host-only 来源归类；只用于内部事实，不进入 Remote/payload/日志。 */
export function classifyCredentialSource(source) {
  if (source === 'file') return 'managed'
  if (source === 'env' || source === 'project-env' || source === 'user-env') return 'ambient'
  return 'unknown'
}

function makeQueriedAt(options) {
  const now = options.now ?? (() => new Date())
  const value = now()
  const date = value instanceof Date ? value : new Date(value)
  return date.toISOString()
}

function normalizeMetadata(client) {
  return Object.freeze({
    version: client.version,
    locale: client.locale,
    timezoneOffsetSeconds: client.timezoneOffsetSeconds,
  })
}

function isIsoTimestamp(value) {
  if (typeof value !== 'string') return false
  // 只接受 ISO 8601 日期时间且带时区（Z 或 ±HH:MM）；拒绝 12/21/2026、2026 等 Date.parse 宽松输入。
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return false
  return !Number.isNaN(Date.parse(value))
}

async function resolveOpenCodeCredential(ctx) {
  const llm = safeGet(ctx, 'llm')
  if (llm === undefined || llm === null || typeof llm.listConfigurableProviders !== 'function') {
    return { unconfigured: 'missing-profile' }
  }
  let listed
  try {
    listed = llm.listConfigurableProviders()
  } catch {
    return { unconfigured: 'missing-profile' }
  }
  if (!Array.isArray(listed)) return { unconfigured: 'missing-profile' }
  const providers = listed
  const providerInfo = providers.find((item) => item?.provider === OPENCODE_PROVIDER_ID)
  if (providerInfo === undefined || providerInfo === null) return { unconfigured: 'missing-profile' }
  if (typeof providerInfo.settingsNs !== 'string' || providerInfo.settingsNs.trim() === ''
    || !Array.isArray(providerInfo.settingsPath)) {
    return { error: 'unavailable' }
  }
  const settings = safeGet(ctx, 'settings')
  if (settings === undefined || settings === null || typeof settings.describe !== 'function') {
    return { error: 'unavailable' }
  }
  let namespaces
  try {
    namespaces = settings.describe({ redactSecrets: true })
  } catch {
    return { error: 'unavailable' }
  }
  if (!Array.isArray(namespaces)) return { error: 'unavailable' }
  let profile
  let profileFound = false
  const descriptor = namespaces.find((entry) => isPlainObject(entry) && entry.ns === providerInfo.settingsNs)
  if (descriptor !== undefined) {
    // 成功读到 namespace 后，只有「路径确实不存在」才视为无 profile；null/非对象等结构一律视为读不可信。
    if (!isPlainObject(descriptor.value)) return { error: 'unavailable' }
    let value = descriptor.value
    for (const key of providerInfo.settingsPath) {
      if (value === undefined) break
      if (!isPlainObject(value)) return { error: 'unavailable' }
      value = Reflect.get(value, key)
    }
    if (value !== undefined) {
      if (!isPlainObject(value)) return { error: 'unavailable' }
      profile = value
      profileFound = true
    }
  }

  const explicitValue = profileFound && typeof profile?.apiKeyEnv === 'string'
    ? profile.apiKeyEnv.trim()
    : ''
  const explicitRef = explicitValue !== ''
  const nativeEnv = Array.isArray(providerInfo?.nativeAuth?.env) ? providerInfo.nativeAuth.env : undefined
  // 只认文档缺省 OPENCODE_API_KEY；nativeAuth.env 中其它名字不猜（缺省声明存在但未列该名则无默认 ref）。
  const defaultRef = nativeEnv === undefined || nativeEnv.includes(OPENCODE_DEFAULT_API_KEY_REF)
    ? OPENCODE_DEFAULT_API_KEY_REF
    : undefined
  const ref = explicitRef ? explicitValue : defaultRef
  const missingReason = profileFound ? 'missing-credentials' : 'missing-profile'
  if (ref === undefined) return { unconfigured: missingReason }

  const credentials = safeGet(ctx, 'credentials')
  if (credentials === undefined || credentials === null) return { unconfigured: missingReason }
  let info
  if (typeof credentials.describe === 'function') {
    try {
      info = await credentials.describe(ref)
    } catch {
      return { error: 'unavailable' }
    }
    if (info && info.configured === false) return { unconfigured: missingReason }
  }
  if (typeof credentials.resolve !== 'function') return { unconfigured: missingReason }
  let hit
  try {
    hit = await credentials.resolve(ref)
  } catch {
    return { error: 'unavailable' }
  }
  const value = typeof hit?.value === 'string' ? hit.value : ''
  if (value.trim() === '') return { unconfigured: missingReason }
  // source 分类只在 Host 内部保留，绝不打进 Remote payload、日志或错误。
  const sourceClass = classifyCredentialSource(hit?.source ?? info?.source)
  return { value, ref, sourceClass, explicitRef, profileFound }
}

function parseOpenCodePayload(raw, queriedAt) {
  if (!isPlainObject(raw) || !isPlainObject(raw.usage)) {
    return safeErrorEntry(OPENCODE_PROVIDER_ID, 'invalid-response', queriedAt)
  }
  const windows = []
  for (const windowId of ['rolling', 'weekly', 'monthly']) {
    const source = raw.usage[windowId]
    if (!isPlainObject(source)) return safeErrorEntry(OPENCODE_PROVIDER_ID, 'invalid-response', queriedAt)
    if (source.status !== 'ok' && source.status !== 'rate-limited') {
      return safeErrorEntry(OPENCODE_PROVIDER_ID, 'invalid-response', queriedAt)
    }
    const percent = typeof source.percent === 'number' && Number.isInteger(source.percent)
      && source.percent >= 0 && source.percent <= 100
      ? source.percent
      : null
    const resetsAt = isIsoTimestamp(source.resetsAt) ? source.resetsAt : null
    windows.push(Object.freeze({
      window: windowId,
      status: source.status,
      percent,
      resetsAt,
    }))
  }
  return Object.freeze({
    provider: OPENCODE_PROVIDER_ID,
    kind: 'usage-windows',
    queriedAt,
    windows: Object.freeze(windows),
  })
}

async function fetchOpenCodeUsage(token, queriedAt, options) {
  const fetchImpl = options.fetch ?? globalThis.fetch
  if (typeof fetchImpl !== 'function') return safeErrorEntry(OPENCODE_PROVIDER_ID, 'unavailable', queriedAt)
  const setTimeoutFn = options.setTimeoutFn ?? setTimeout
  const clearTimeoutFn = options.clearTimeoutFn ?? clearTimeout
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs >= 0
    ? options.timeoutMs
    : DEFAULT_TIMEOUT_MS
  const controller = new AbortController()
  let timedOut = false
  let timer
  try {
    timer = setTimeoutFn(() => {
      timedOut = true
      try { controller.abort() } catch { /* ignore */ }
    }, timeoutMs)
    if (typeof timer?.unref === 'function') timer.unref()
    let response
    try {
      response = await fetchImpl(OPENCODE_USAGE_URL, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
        redirect: 'error',
        signal: controller.signal,
      })
    } catch (error) {
      if (timedOut || error?.name === 'AbortError') {
        return safeErrorEntry(OPENCODE_PROVIDER_ID, 'timeout', queriedAt)
      }
      return safeErrorEntry(OPENCODE_PROVIDER_ID, 'network', queriedAt)
    }
    if (timedOut) return safeErrorEntry(OPENCODE_PROVIDER_ID, 'timeout', queriedAt)
    const status = typeof response?.status === 'number' ? response.status : undefined
    if (status === 401) return safeErrorEntry(OPENCODE_PROVIDER_ID, 'invalid-key', queriedAt)
    if (status === 403) return safeErrorEntry(OPENCODE_PROVIDER_ID, 'no-entitlement', queriedAt)
    if (status === 429) return safeErrorEntry(OPENCODE_PROVIDER_ID, 'query-rate-limited', queriedAt)
    const ok = response?.ok === true || (status !== undefined && status >= 200 && status < 300)
    if (!ok) return safeErrorEntry(OPENCODE_PROVIDER_ID, 'invalid-response', queriedAt)
    let raw
    try {
      raw = await response.json()
    } catch {
      return safeErrorEntry(OPENCODE_PROVIDER_ID, 'invalid-response', queriedAt)
    }
    if (timedOut) return safeErrorEntry(OPENCODE_PROVIDER_ID, 'timeout', queriedAt)
    return parseOpenCodePayload(raw, queriedAt)
  } finally {
    if (timer !== undefined) clearTimeoutFn(timer)
  }
}

async function queryOpenCode(ctx, metadata, options) {
  const queriedAt = makeQueriedAt(options)
  let credential
  try {
    credential = await resolveOpenCodeCredential(ctx)
  } catch {
    return safeErrorEntry(OPENCODE_PROVIDER_ID, 'unavailable', queriedAt)
  }
  if (credential.unconfigured !== undefined) return unconfiguredEntry(OPENCODE_PROVIDER_ID, credential.unconfigured)
  if (credential.error !== undefined) return safeErrorEntry(OPENCODE_PROVIDER_ID, credential.error, queriedAt)
  return fetchOpenCodeUsage(credential.value, queriedAt, options)
}

async function queryDeepSeek(ctx, metadata, options) {
  const queriedAt = makeQueriedAt(options)
  const account = safeGet(ctx, 'deepseekAccount')
  if (account === undefined || account === null || typeof account.getBalance !== 'function') {
    return safeErrorEntry(DEEPSEEK_ACCOUNT_PROVIDER_ID, 'unavailable', queriedAt)
  }
  let result
  try {
    result = await account.getBalance(metadata)
  } catch {
    return safeErrorEntry(DEEPSEEK_ACCOUNT_PROVIDER_ID, 'unavailable', queriedAt)
  }
  if (result === null || result === undefined) {
    return unconfiguredEntry(DEEPSEEK_ACCOUNT_PROVIDER_ID, 'missing-credentials')
  }
  if (!isPlainObject(result)) return safeErrorEntry(DEEPSEEK_ACCOUNT_PROVIDER_ID, 'invalid-response', queriedAt)
  if (result.status === 'failed') return safeErrorEntry(DEEPSEEK_ACCOUNT_PROVIDER_ID, 'unavailable', queriedAt)
  if (result.status !== 'ready' || !Array.isArray(result.value) || !Array.isArray(result.bonusWallets)) {
    return safeErrorEntry(DEEPSEEK_ACCOUNT_PROVIDER_ID, 'invalid-response', queriedAt)
  }
  const wallets = []
  for (const [source, walletKind] of [[result.value, 'recharge'], [result.bonusWallets, 'bonus']]) {
    for (const wallet of source) {
      if (!isPlainObject(wallet)
        || typeof wallet.currency !== 'string' || wallet.currency.length === 0
        || typeof wallet.balance !== 'string' || wallet.balance.length === 0) {
        return safeErrorEntry(DEEPSEEK_ACCOUNT_PROVIDER_ID, 'invalid-response', queriedAt)
      }
      wallets.push(Object.freeze({
        wallet: walletKind,
        currency: wallet.currency,
        balance: wallet.balance,
      }))
    }
  }
  return Object.freeze({
    provider: DEEPSEEK_ACCOUNT_PROVIDER_ID,
    kind: 'wallets',
    queriedAt,
    wallets: Object.freeze(wallets),
  })
}

/**
 * 创建只读 usage Host reader。安装/创建时不调用任何 adapter 或凭据；
 * 每次主动 read 重新解析凭据、重新查询；同一 provider 的并发 read 共享一个 in-flight Promise。
 */
export function createUsageHost(ctx, options = {}) {
  const inFlight = new Map()
  const runProvider = (provider, producer) => {
    const existing = inFlight.get(provider)
    if (existing !== undefined) return existing
    const started = Promise.resolve().then(producer)
    const tracked = started.finally(() => {
      if (inFlight.get(provider) === tracked) inFlight.delete(provider)
    })
    inFlight.set(provider, tracked)
    return tracked
  }
  return async function readUsagePayload(client) {
    if (!isValidUsageClientMetadata(client)) {
      const error = new Error('usage read requires version, locale and timezoneOffsetSeconds only')
      error.code = 'rolegroupUsage/invalid-client'
      throw error
    }
    const metadata = normalizeMetadata(client)
    const tasks = USAGE_PROVIDER_IDS.map((provider) => runProvider(
      provider,
      provider === OPENCODE_PROVIDER_ID
        ? () => queryOpenCode(ctx, metadata, options)
        : () => queryDeepSeek(ctx, metadata, options),
    ))
    const settled = await Promise.allSettled(tasks)
    const providers = settled.map((outcome, index) => {
      const provider = USAGE_PROVIDER_IDS[index]
      if (outcome.status === 'fulfilled') return outcome.value
      return safeErrorEntry(provider, 'unavailable', makeQueriedAt(options))
    })
    return Object.freeze({ version: 1, providers: Object.freeze(providers) })
  }
}
