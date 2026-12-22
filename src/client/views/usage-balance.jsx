// 额度与余额 tab 的纯展示组件：只从 props.usage / 词典 / 回调渲染，不接触 ctx 或 Remote。

import { StatusPill } from '../ui.jsx'

const PROVIDER_ORDER = ['opencode-go', 'deepseek-account']
const WINDOW_ORDER = ['rolling', 'weekly', 'monthly']
const ISO_RESET_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/
const RESET_TIME_ZONE = 'Asia/Shanghai'
const resetFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: RESET_TIME_ZONE,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

const formatMessage = (template, values) => String(template ?? '')
  .replace(/\{(\w+)\}/g, (match, key) => (values[key] ?? match))

function windowTitle(windowId, t) {
  if (windowId === 'rolling') return t('usageWindowRolling')
  if (windowId === 'weekly') return t('usageWindowWeekly')
  if (windowId === 'monthly') return t('usageWindowMonthly')
  return t('usageUnknown')
}

function walletTitle(kind, t) {
  if (kind === 'recharge') return t('usageWalletRecharge')
  if (kind === 'bonus') return t('usageWalletBonus')
  return t('usageUnknown')
}

function usageErrorMessage(code, t) {
  switch (code) {
    case 'invalid-key': return t('usageInvalidKey')
    case 'no-entitlement': return t('usageNoEntitlement')
    case 'query-rate-limited': return t('usageQueryRateLimited')
    case 'timeout': return t('usageTimeout')
    case 'invalid-response': return t('usageInvalidResponse')
    case 'network': return t('usageNetworkError')
    case 'unavailable': return t('usageUnavailable')
    case 'channel-unavailable':
    case 'mount-unavailable':
    case 'mount-failed': return t('usageChannelUnavailable')
    case 'remote-access/denied': return t('usageDenied')
    case 'metadata-unavailable': return t('usageMetadataUnavailable')
    default: return t('usageReadError')
  }
}

function usageErrorHint(code, t) {
  if (code === 'channel-unavailable' || code === 'mount-unavailable' || code === 'mount-failed') {
    return t('usageChannelReloadHint')
  }
  if (code === 'remote-access/denied') return t('usageOwnerOnly')
  return t('usageRetryHint')
}

function isIsoReset(value) {
  return typeof value === 'string' && ISO_RESET_RE.test(value) && !Number.isNaN(Date.parse(value))
}

/** 页面固定显示 UTC+8；原始 ISO 由 title 保留，不改 Remote/Host 数据。 */
function formatResetTime(value) {
  if (!isIsoReset(value)) return undefined
  const parts = Object.fromEntries(resetFormatter.formatToParts(new Date(value))
    .filter((part) => part.type !== 'literal')
    .map((part) => [part.type, part.value]))
  return `${parts.year}年${parts.month}月${parts.day}日 ${parts.hour}:${parts.minute}:${parts.second}`
}

/**
 * 钱包金额仅改变展示精度：以 BigInt 字符串舍入到两位小数，不经过 Number。
 * Host/Remote 保留原始字符串；无效、缺失或异常指数仍由调用方显示“未知”，不补 0。
 */
function formatWalletBalance(value) {
  if (typeof value !== 'string') return undefined
  const raw = value.trim()
  if (raw === '' || raw.length > 128) return undefined
  const match = /^([+-]?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(raw)
  if (!match) return undefined
  const [, sign = '', integer = '0', fraction = '', exponentText = '0'] = match
  const exponent = Number(exponentText)
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 1000) return undefined

  const digits = BigInt(`${integer}${fraction}`)
  const centsPower = exponent - fraction.length + 2
  let cents
  if (centsPower >= 0) {
    cents = digits * (10n ** BigInt(centsPower))
  } else {
    const divisor = 10n ** BigInt(-centsPower)
    cents = digits / divisor
    const remainder = digits % divisor
    if (remainder * 2n >= divisor) cents += 1n
  }
  const centsText = cents.toString().padStart(3, '0')
  const formatted = `${centsText.slice(0, -2)}.${centsText.slice(-2)}`
  return cents === 0n ? formatted : `${sign}${formatted}`
}

function configAction(providerId, t, onOpenModelSettings, navigationAvailable) {
  if (navigationAvailable && typeof onOpenModelSettings === 'function') {
    return (
      <button
        type="button"
        className="dsh-rg-usageSettingsButton"
        data-usage-open-settings={providerId}
        onClick={() => onOpenModelSettings(providerId)}
      >{t('usageOpenModelSettings')}</button>
    )
  }
  return (
    <p className="dsh-rg-usageHelp" data-usage-manual-settings={providerId}>
      {formatMessage(t('usageConfigureProviderHint'), { provider: providerId })} {t('usageManualModelSettings')}
    </p>
  )
}

function renderWindowRow(windowId, data, t) {
  const percent = data?.percent
  const percentValid = typeof percent === 'number' && Number.isFinite(percent) && percent >= 0 && percent <= 100
  const used = percentValid ? `${percent}%` : t('usageUnknown')
  const remaining = percentValid ? `${100 - percent}%` : t('usageUnknown')
  const resets = formatResetTime(data?.resetsAt) ?? t('usageUnknown')
  const status = data?.status
  return (
    <div
      className={`dsh-rg-usageWindow${status === 'rate-limited' ? ' is-rate-limited' : ''}`}
      data-usage-window={windowId}
      data-window-status={status ?? 'unknown'}
      key={windowId}
    >
      <div className="dsh-rg-usageWindowHead">
        <span className="dsh-rg-usageWindowName">{windowId} · {windowTitle(windowId, t)}</span>
        {status === 'rate-limited' ? (
          <StatusPill tone="warn" className="dsh-rg-usageWindowRateLimited">{t('usageWindowRateLimited')}</StatusPill>
        ) : status === 'ok' ? <StatusPill tone="on">{t('usageWindowOk')}</StatusPill> : null}
      </div>
      <div className="dsh-rg-usageWindowMeta">
        <span>{t('usageUsedPercent')} <strong data-usage-used="true">{used}</strong></span>
        <span>{t('usageRemainingPercent')} <strong data-usage-remaining="true">{remaining}</strong></span>
        <span>{t('usageResetsAt')} <strong
          data-usage-resets="true"
          data-time-zone={RESET_TIME_ZONE}
          title={isIsoReset(data?.resetsAt) ? data.resetsAt : undefined}
        >{resets}</strong></span>
      </div>
    </div>
  )
}

function providerBody(provider, t, onOpenModelSettings, navigationAvailable) {
  if (provider.kind === 'usage-windows') {
    const windows = Array.isArray(provider.windows) ? provider.windows : []
    return (
      <div className="dsh-rg-usageWindows">
        {WINDOW_ORDER.map((windowId) => renderWindowRow(
          windowId,
          windows.find((item) => item?.window === windowId),
          t,
        ))}
      </div>
    )
  }
  if (provider.kind === 'wallets') {
    const wallets = Array.isArray(provider.wallets) ? provider.wallets : []
    return (
      <div className="dsh-rg-usageWallets">
        <p className="dsh-rg-usageSectionLabel">{t('usageAccountWallet')}</p>
        <p className="dsh-rg-usageHelp">{t('usageAccountWalletNotToken')}</p>
        {wallets.length === 0 ? (
          <p className="dsh-rg-usageUnknown">{t('usageUnknown')}</p>
        ) : wallets.map((wallet, index) => {
          const currency = typeof wallet?.currency === 'string' && wallet.currency !== ''
            ? wallet.currency : t('usageUnknown')
          const balance = formatWalletBalance(wallet?.balance) ?? t('usageUnknown')
          const kind = typeof wallet?.wallet === 'string' && wallet.wallet !== '' ? wallet.wallet : 'unknown'
          return (
            <div
              className="dsh-rg-usageWallet"
              data-wallet-kind={kind}
              data-wallet-currency={currency}
              key={`${kind}:${currency}:${index}`}
            >
              <span className="dsh-rg-usageWalletKind">{kind} · {walletTitle(kind, t)}</span>
              <span className="dsh-rg-usageCurrency">{currency}</span>
              <strong
                className="dsh-rg-usageBalance"
                data-usage-balance="true"
                title={typeof wallet?.balance === 'string' && wallet.balance !== '' ? wallet.balance : undefined}
              >{balance}</strong>
            </div>
          )
        })}
      </div>
    )
  }
  if (provider.kind === 'unconfigured') {
    return (
      <div className="dsh-rg-usageUnconfigured" data-usage-unconfigured="true">
        <p className="dsh-rg-usageStatus">{t('usageUnconfigured')}</p>
        <p className="dsh-rg-usageHelp">
          {provider.reason === 'missing-profile' ? t('usageMissingProfileHint') : t('usageMissingCredentialsHint')}
        </p>
        {configAction(provider.provider, t, onOpenModelSettings, navigationAvailable)}
      </div>
    )
  }
  if (provider.kind === 'unsupported') {
    return (
      <div className="dsh-rg-usageUnsupported" data-usage-unsupported="true">
        <p className="dsh-rg-usageStatus">{t('usageUnsupported')}</p>
        <p className="dsh-rg-usageHelp">{t('usageUnsupportedCurrentAuth')}</p>
        {configAction(provider.provider, t, onOpenModelSettings, navigationAvailable)}
      </div>
    )
  }
  if (provider.kind === 'error') {
    const code = provider.error?.code ?? 'read-error'
    return (
      <div className="dsh-rg-usageProviderError" role="alert" data-usage-error={code}>
        <p>{usageErrorMessage(code, t)}</p>
        <p className="dsh-rg-usageHelp">{usageErrorHint(code, t)}</p>
        <code className="dsh-rg-usageCode">{code}</code>
      </div>
    )
  }
  return <p className="dsh-rg-usageUnknown">{t('usageUnknown')}</p>
}

function renderProviderCard(provider, t, onOpenModelSettings, navigationAvailable) {
  return (
    <article
      className={`dsh-rg-usageCard${provider.possiblyExpired === true ? ' is-stale' : ''}`}
      data-usage-provider={provider.provider}
      data-usage-kind={provider.kind}
      data-usage-expired={provider.possiblyExpired === true ? 'true' : 'false'}
      key={provider.provider}
    >
      <div className="dsh-rg-usageCardHead">
        <h3>{provider.provider}</h3>
        <div className="dsh-rg-usageBadges">
          {provider.roleRelated === true ? <StatusPill>{t('usageRoleRelated')}</StatusPill> : null}
          {provider.possiblyExpired === true ? (
            <StatusPill tone="warn" className="dsh-rg-usageExpiredBadge">{t('usagePossiblyExpired')}</StatusPill>
          ) : null}
        </div>
      </div>
      {provider.kind !== 'error' && provider.error ? (
        <div className="dsh-rg-usageProviderError" role="alert" data-usage-error={provider.error.code ?? 'read-error'}>
          <p>{usageErrorMessage(provider.error?.code ?? 'read-error', t)}</p>
          <p className="dsh-rg-usageHelp">{usageErrorHint(provider.error?.code ?? 'read-error', t)}</p>
          <code className="dsh-rg-usageCode">{provider.error.code ?? 'read-error'}</code>
        </div>
      ) : null}
      {providerBody(provider, t, onOpenModelSettings, navigationAvailable)}
    </article>
  )
}

export function UsageBalancePanel({ usage = {}, t, onToggle, onRefresh, onOpenModelSettings }) {
  const enabled = usage.enabled === true
  const active = usage.active === true
  const navigationAvailable = usage.modelSettingsAvailable !== false
  const providers = (Array.isArray(usage.providers) ? usage.providers : [])
    .filter((provider) => provider && PROVIDER_ORDER.includes(provider.provider))
    .sort((a, b) => PROVIDER_ORDER.indexOf(a.provider) - PROVIDER_ORDER.indexOf(b.provider))
  const mainProviders = providers.filter((provider) => provider.collapsible !== true)
  const collapsibleProviders = providers.filter((provider) => provider.collapsible === true)
  const globalCode = usage.status === 'unavailable'
    ? (usage.error?.code ?? 'channel-unavailable')
    : (usage.status === 'error' ? (usage.error?.code ?? 'read-error') : null)
  return (
    <div className="dsh-rg-usagePanel" data-usage-panel="true">
      <div className="dsh-rg-usageHeader">
        <div className="dsh-rg-usageControls">
          <label className="dsh-rg-usageSwitch" htmlFor="dsh-rg-usage-enabled">
            <input
              id="dsh-rg-usage-enabled"
              type="checkbox"
              role="switch"
              aria-checked={enabled ? 'true' : 'false'}
              checked={enabled}
              data-usage-toggle="true"
              onChange={(event) => onToggle?.(event.target.checked)}
            />
            <span>{t('usageToggle')}</span>
          </label>
          <button
            type="button"
            className="dsh-rg-usageRefresh"
            data-usage-refresh="true"
            aria-label={t('usageRefreshAria')}
            disabled={!enabled || !active}
            onClick={() => onRefresh?.()}
          >{t('usageRefresh')}</button>
        </div>
      </div>
      {!enabled ? <p className="dsh-rg-usageHelp dsh-rg-usageDisabledHint">{t('usageDisabledHint')}</p> : null}
      {globalCode !== null ? (
        <div className="dsh-rg-usageGlobalError" role="alert" data-usage-global-error={globalCode}>
          <p>{usageErrorMessage(globalCode, t)}</p>
          <p className="dsh-rg-usageHelp">{usageErrorHint(globalCode, t)}</p>
        </div>
      ) : null}
      {usage.status === 'loading' ? (
        <p className="dsh-rg-usageLoading" role="status">{t('usageLoading')}</p>
      ) : null}
      <div className="dsh-rg-usageCards">
        {mainProviders.map((provider) => renderProviderCard(provider, t, onOpenModelSettings, navigationAvailable))}
      </div>
      {collapsibleProviders.map((provider) => (
        <details
          className="dsh-rg-usageCollapsible"
          data-usage-collapsible={provider.provider}
          key={provider.provider}
        >
          <summary>
            <span className="dsh-rg-usageCollapsibleTitle">{t('usageConnectableTitle')}</span>
            <span className="dsh-rg-usageCollapsibleSummary">
              {provider.provider} · {t('usageUnconfigured')}
            </span>
          </summary>
          {renderProviderCard(provider, t, onOpenModelSettings, navigationAvailable)}
        </details>
      ))}
    </div>
  )
}
