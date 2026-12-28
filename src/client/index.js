// dsh-rolegroup client 半入口（v0.4 迁移：plans/v0.4-settings-migration.md T5 / D7）。
// 本文件经 scripts/build-client.mjs（esbuild）打成 lib/client.js（§0 wrapper 形状），产物提交入库。
//
// 自 dsh 0.1.7-rc.2 起，client 侧 settings 扩展点改名（旧名全树已不存在）：
//   旧 settings 作用域服务 → **`configForms`**；旧逐插件卡片槽位 → 由 `settings.section` 取代；
//   旧「host 已 serve ∩ card 已注册」隐式分发 → `configForms.whileServed([ns], register)` 显式门控。
// 官方同款样板：$NM/dsh-client-ui-settings-subagent/lib/client.js:803-846（卡片版）、
//              $NM/dsh-client-ui-settings-models/lib/client.js（settings.section 版）。
//
// node 可导入性红线：tests 会 import 本模块并直接调用 apply，而 node 解析不了 JSX——
// 故 card.jsx 只能经**动态 import** 藏在 inject 回调内加载（node 测试不触发该回调）。
//
// settings 命名空间就地写死并与 host 条目 id 一致；统计 Remote 端点则只从共享纯契约导入，
// 不在 client 另写 service/namespace/result 字面量。

import { RolegroupCardController } from './controller.js'
import { zh, en } from './locales.js'
import { createStatsRemoteContribution } from '../../lib/stats-contract.js'
import { createUsageRemoteContribution } from '../../lib/usage-contract.js'

/** settings 命名空间 === host Loader 条目 id（`lib/config.js` 的 ROLEGROUP_ENTRY_ID）。 */
const ROLEGROUP_CLIENT_NS = 'dsh-rolegroup'

// 目录新鲜度事件：五个业务事件在 rc.4 仅证实 Host 注册，Client 端投递尚未证实；
// connection/reset 在 Client 注册。因此逐项订阅、逐项降级，任何一项缺席都只提示手动刷新。
const CATALOG_REMOTE_EVENTS = Object.freeze([
  'llm/adapters-updated',
  'llm/models-updated',
  'settings/document-updated',
  'credentials/record-updated',
  'credentials/reference-updated',
])
const CATALOG_RESET_EVENT = 'connection/reset'

// inject 是**服务名**（cordis fiber 级）——包名图边在 package.json 的 `dsh.client.inject` 里，两者语义不同。
// remote:models 是 dsh 0.4 的关联服务键；业务调用仍走 ctx.remote.models 属性访问。
// configForms 是 0.1.7 的 settings 客户端基线服务。
export const inject = ['slots', 'locale', 'remote', 'remote:models', 'configForms']

/** 正式统计 Remote 的独立 effect；mount 失败只写 stats 状态，不在 mount 后自动读取。 */
export function installStatsClient(ctx, controller) {
  let cancelled = false
  let disposeMount
  const unavailable = (error, fallbackCode) => {
    controller.setStatsChannelUnavailable(
      error?.code ?? fallbackCode,
      error?.message ?? String(error),
    )
  }

  if (typeof ctx.remote?.$mount !== 'function') {
    unavailable({ code: 'mount-unavailable', message: 'remote.$mount unavailable' }, 'mount-unavailable')
    return () => { cancelled = true }
  }

  Promise.resolve().then(async () => {
    try {
      disposeMount = await ctx.remote.$mount(createStatsRemoteContribution())
      if (cancelled) {
        await disposeMount?.()
        return
      }
      // cordis 关联服务键是 required-service 依赖：静态 inject 自己 mount 的命名空间会自等。
      // 永久使用文档化 API ctx.get('remote:<ns>')，不要退回 ctx.remote[ns] 白名单访问。
      controller.setStatsChannel(() => ctx.get('remote:rolegroupStats')?.read())
    } catch (error) {
      if (!cancelled) unavailable(error, 'mount-failed')
    }
  }).catch((error) => {
    if (!cancelled) unavailable(error, 'mount-failed')
  })

  return () => {
    cancelled = true
    try {
      const pending = disposeMount?.()
      if (pending && typeof pending.then === 'function') pending.catch(() => undefined)
    } catch { /* mount 已回收 */ }
  }
}

function pickUsageClientMetadata(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const { version, locale, timezoneOffsetSeconds } = raw
  if (typeof version !== 'string' || version.trim() === '') return undefined
  if (typeof locale !== 'string' || locale.trim() === '') return undefined
  if (typeof timezoneOffsetSeconds !== 'number' || !Number.isFinite(timezoneOffsetSeconds)) return undefined
  return Object.freeze({ version, locale, timezoneOffsetSeconds })
}

/**
 * 只构造 Host 所需的展示元数据三字段：优先官方 accountUi.clientMetadata(active locale)，否则用
 * modules manifest release version + active locale + 本地时区偏移。不得用插件版本号冒充 DSH 版本；
 * 任一字段不可得返回 undefined，由 reader 安全失败且不调用 remote.read。
 */
export function resolveUsageClientMetadata(ctx, now = new Date()) {
  let activeLocale
  try {
    const snapshot = ctx?.locale?.getSnapshot?.()
    if (typeof snapshot?.active === 'string' && snapshot.active.trim() !== '') activeLocale = snapshot.active
  } catch { activeLocale = undefined }
  try {
    const accountUi = ctx?.get?.('accountUi')
    if (typeof accountUi?.clientMetadata === 'function' && activeLocale !== undefined) {
      const picked = pickUsageClientMetadata(accountUi.clientMetadata(activeLocale))
      if (picked !== undefined) return picked
    }
  } catch { /* fall through to modules metadata */ }
  const versionFrom = (modules) => {
    try {
      const version = modules?.manifest?.release?.version
      return typeof version === 'string' && version.trim() !== '' ? version : undefined
    } catch {
      return undefined
    }
  }
  let version
  try { version = versionFrom(ctx?.modules) } catch { version = undefined }
  if (version === undefined) {
    try { version = versionFrom(ctx?.get?.('modules')) } catch { version = undefined }
  }
  if (version === undefined || activeLocale === undefined) return undefined
  let offset
  try { offset = -now.getTimezoneOffset() * 60 } catch { offset = undefined }
  if (typeof offset !== 'number' || !Number.isFinite(offset)) return undefined
  return Object.freeze({ version, locale: activeLocale, timezoneOffsetSeconds: offset })
}

/**
 * 独立 usage Remote mount effect：复用共享 contribution，仅从 ctx.get('remote:rolegroupUsage') 取只读面。
 * mount 成功本身绝不 read（即使 controller 已 enabled&&active）；调用方必须手动刷新才查询。
 * 失败/cleanup 均不拖垮 stats、目录事件、设置 section 或常驻手动刷新。
 */
export function installUsageClient(ctx, controller, options = {}) {
  let cancelled = false
  let disposeMount
  const unavailable = (code) => {
    try { controller.setUsageChannelUnavailable(code ?? 'mount-failed') } catch { /* ignore */ }
  }
  if (typeof ctx.remote?.$mount !== 'function') {
    unavailable('mount-unavailable')
    return () => { cancelled = true }
  }
  Promise.resolve().then(async () => {
    try {
      disposeMount = await ctx.remote.$mount(createUsageRemoteContribution())
      if (cancelled) {
        await disposeMount?.()
        return
      }
      const reader = async () => {
        const metadata = resolveUsageClientMetadata(ctx, typeof options.now === 'function' ? options.now() : new Date())
        if (metadata === undefined) {
          return { ok: false, error: { code: 'metadata-unavailable', message: 'usage client metadata unavailable' } }
        }
        let remote
        try { remote = ctx.get?.('remote:rolegroupUsage') } catch { remote = undefined }
        if (remote === undefined || remote === null || typeof remote.read !== 'function') {
          return { ok: false, error: { code: 'channel-unavailable', message: 'usage channel unavailable' } }
        }
        return remote.read(metadata)
      }
      controller.setUsageChannel(reader)
    } catch (error) {
      if (!cancelled) unavailable(error?.code ?? 'mount-failed')
    }
  }).catch((error) => {
    if (!cancelled) unavailable(error?.code ?? 'mount-failed')
  })
  return () => {
    cancelled = true
    try { controller.clearUsageChannel?.() } catch { /* ignore */ }
    try {
      const pending = disposeMount?.()
      if (pending && typeof pending.then === 'function') pending.catch(() => undefined)
    } catch { /* mount 已回收 */ }
  }
}

/**
 * 目录失效事件桥（design D2）：五类 Remote 事件逐项走 ctx.remote.$on，
 * connection/reset 走 ctx.on。每项独立 try/catch、保存退订器、幂等清理；
 * 失败只 warn 并向 controller 暴露“自动刷新不可用”，不影响其余事件、stats mount、
 * 设置 section 或常驻手动刷新。事件投递未在实机证实也绝不伪装成已成功。
 */
export function installCatalogEvents(ctx, controller) {
  const disposers = []
  const failedEvents = []
  let disposed = false
  const warn = (message) => {
    if (typeof ctx?.logger?.warn === 'function') ctx.logger.warn(message)
    else console.warn(`[dsh-rolegroup] ${message}`)
  }
  const subscribe = (event, transport) => {
    if (disposed) return
    try {
      const owner = transport === 'remote' ? ctx?.remote : ctx
      const method = transport === 'remote' ? owner?.$on : owner?.on
      if (typeof method !== 'function') {
        throw new Error(transport === 'remote' ? 'remote.$on unavailable' : 'ctx.on unavailable')
      }
      const disposer = method.call(owner, event, () => {
        if (!disposed) controller.invalidateCatalog()
      })
      if (typeof disposer !== 'function') throw new Error('subscription returned no disposer')
      disposers.push({ event, disposer })
    } catch (error) {
      failedEvents.push(event)
      const reason = error && typeof error.message === 'string' ? error.message : String(error)
      warn(`catalog event subscription failed for ${event} (${reason}); automatic catalog refresh unavailable; use manual refresh.`)
    }
  }
  for (const event of CATALOG_REMOTE_EVENTS) subscribe(event, 'remote')
  subscribe(CATALOG_RESET_EVENT, 'ctx')
  try {
    controller.setCatalogEventBridgeFailures?.(failedEvents)
  } catch (error) {
    warn(`catalog event state update failed (${error && error.message ? error.message : String(error)}).`)
  }
  return () => {
    if (disposed) return
    disposed = true
    for (const { event, disposer } of disposers.splice(0).reverse()) {
      try {
        disposer()
      } catch (error) {
        const reason = error && typeof error.message === 'string' ? error.message : String(error)
        warn(`catalog event cleanup failed for ${event} (${reason}).`)
      }
    }
  }
}

/** @param {any} ctx client 侧 cordis ctx */
/** 复用 settings.notice 的 openSettings owner prop；槽位/模块失败仅降级，不影响 section。 */
export function installUsageSettingsNavigation(ctx, controller, loadModule) {
  let cancelled = false
  let disposeBridge = () => {}
  const load = loadModule ?? globalThis.__dshRgStubImport ?? (() => import('./settings-navigation.js'))
  Promise.resolve().then(load).then((mod) => {
    if (cancelled || mod === undefined) return undefined
    return ctx.slots.inject('settings.notice', () => ctx.slots.register({
      name: 'settings.notice',
      id: 'rolegroup-usage-navigation',
      inject: () => ({ controller }),
    }, mod.UsageSettingsNavigationBridge))
  }).then((dispose) => {
    if (cancelled) {
      try { dispose?.() } catch { /* 已回收 */ }
      return
    }
    disposeBridge = dispose ?? (() => {})
  }).catch(() => {
    if (!cancelled) controller.setModelSettingsNavigator(undefined)
  })
  return () => {
    cancelled = true
    try { disposeBridge() } catch { /* 已回收 */ }
    controller.setModelSettingsNavigator(undefined)
  }
}

export function apply(ctx) {
  ctx.effect(() => ctx.locale.register('rolegroup', { zh, en }), 'dsh-rolegroup: dictionaries')
  // 导航条目名与节内标题都取自词典（注册项的 `label` 是设置页左侧导航显示的名字）。
  const t = ctx.locale.bind('rolegroup')
  // scope 面与旧 settings 作用域同形（getSnapshot/subscribe/mutate/unset），controller 逻辑零改动。
  // usageEnabled 通过同一 ConfigForm 持久化，不使用浏览器专属存储。
  const controller = new RolegroupCardController(ctx.configForms.get(ROLEGROUP_CLIENT_NS), ctx)
  // 设置页导航图标：0.2.2-rc.5 起走官方 `settings.section.icon` 槽位（registration id 必须
  // 等于目标 section 的 id；缺席时 shell 保留默认齿轮）。旧版是 CSS mask 装饰 hack，已退役。
  // 第二参必须是 **React 组件**（shell renderSlot 按 element 语义消费，官方样例同款）；
  // React 经模块系统 import（react 在 bundle 里 external、由 shell seed 解析）——
  // 浏览器侧不存在全局 React 注入点，上一版靠它取 React 导致渲染为空（2026-11-19 实证）。
  // node 可导入性红线同 card.jsx：settings-nav-icon.js 顶层 import react，只能经动态 import
  // 藏在回调内加载（node 测试不触发该回调）。
  ctx.effect(() => {
    // 测试桩通道：node 环境裸导入 react 必失败（link: 形态），smoke 用例注入 __dshRgStubImport
    // 让本 effect 走失败分支。兜底：catch 防 unhandledRejection；同步返回 disposer。
    const loadNavGlyph = globalThis.__dshRgStubImport ?? (() => import('./settings-nav-icon.js'))
    let cancelled = false
    let disposeIcon = () => {}
    const disposeUsageSettingsNavigation = installUsageSettingsNavigation(ctx, controller)
    loadNavGlyph().then((mod) => {
      if (cancelled || mod === undefined) return
      // 必须等 shell 声明 settings.section.icon 后再注册：对未声明槽直接 register 会 throw，
      // 宿主回收该 effect，图标整个运行期回退成默认齿轮（2026-12-04 实测）。
      disposeIcon = ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
        name: 'settings.section.icon',
        id: 'rolegroup',
        order: 30,
        label: () => t('title'),
      }, mod.NavGlyph))
    }).catch(() => undefined)
    return () => {
      cancelled = true
      try { disposeIcon() } catch { /* effect 已被宿主回收 */ }
      disposeUsageSettingsNavigation()
    }
  }, 'dsh-rolegroup: settings nav icon')
  ctx.effect(() => () => { controller.dispose() }, 'dsh-rolegroup: card controller')
  // 独立目录事件桥 effect：单项通知缺席/抛错不影响其它事件、stats、设置 section 或手动刷新。
  ctx.effect(() => installCatalogEvents(ctx, controller), 'dsh-rolegroup: catalog events')
  // 独立 effect：mount/read 失败不得回收 settings.section 或配置保存。
  ctx.effect(() => installStatsClient(ctx, controller), 'dsh-rolegroup: stats remote')
  // 独立 usage Remote effect：mount 成功不 read；失败只降级额度通道，不影响 stats/目录/section/保存。
  ctx.effect(() => installUsageClient(ctx, controller), 'dsh-rolegroup: usage remote')
  // 注册为**设置页的一个 section**（`settings.section`；官方 models / agent-presets、第三方皮肤中心 / PET 同款），
  // 而**不是**插件页的 `plugins.item` 卡片。2026-10-15 用户拍板，理由两条：
  //   ① 角色表是**功能级配置**，放设置页（有自己的导航项）比塞进插件列表更像它该在的地方；
  //   ② Plugins 页会把**所有** `plugins.item` 卡片无条件追加进「官方」组，而本插件**不是**官方插件
  //      （host 侧判据是 `installed = 在 profile dependencies 里`、`optional = 在硬编码的 OPTIONAL_BUNDLES 里`，
  //      两个我们都不满足）—— 撤掉卡片，我们就不再出现在那一组，**与装法无关**。
  // 门控：只有 host 真的 serve 了本命名空间才注册（schemastery 缺席 → Config 为 undefined →
  // 命名空间不被 serve → 本节不留痕迹）。
  ctx.effect(() => ctx.configForms.whileServed([ROLEGROUP_CLIENT_NS], () => ctx.slots.inject('settings.section', async () => {
    // card.jsx 是 JSX：node 无法解析，只能在 shell 里经回调异步加载（见文件头红线注）。
    try {
      const { RolegroupCard } = await import('./card.jsx')
      return ctx.slots.register({
        name: 'settings.section',
        id: 'rolegroup',
        order: 30, // 紧随 agent-presets(20)，排在第三方功能区(110+)之前
        label: () => t('title'), // ← 设置页导航条目名；缺了它这一节没有名字
        locale: 'rolegroup',
        inject: () => controller.inject(),
      }, RolegroupCard)
    } catch (err) {
      // 容错：card 加载失败不得让 shell 崩、不得以 unhandled rejection 静默消失——
      // warn 留痕后返回 undefined，本节缺席但设置页其余部分不受影响。
      console.warn('[dsh-rolegroup] card 加载失败', err)
    }
  })), 'dsh-rolegroup: settings.section')
}
