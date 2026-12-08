// 使用统计 tab 的纯展示组件。数据来自 controller.projection().stats；render 中不发送 Remote。

import { Avatar, StatusPill } from '../ui.jsx'
import { formatStatsDate, formatStatsTimestamp } from '../stats-view.js'

function errorNotice(stats, t) {
  if (stats.status !== 'unavailable' && stats.status !== 'error') return null
  const code = stats.error?.code
  const title = code === 'remote-access/denied'
    ? t('statsDenied')
    : code === 'mount-unavailable'
      ? t('statsChannelUnavailable')
      : t('statsReadError')
  const detail = code === 'remote-access/denied'
    ? t('statsOwnerOnly')
    : code === 'mount-unavailable'
      ? t('statsReloadHint')
      : t('statsRetryHint')
  return (
    <div className="dsh-rg-statsNotice" role="alert">
      <p>{title}</p>
      <p>{detail}</p>
      {stats.error?.message ? <code>{stats.error.code}: {stats.error.message}</code> : null}
    </div>
  )
}

function roleRow(row, t, now, timeLabels) {
  return (
    <article
      className={`dsh-rg-statsRole${row.idle ? ' is-idle' : ''}${row.removed ? ' is-removed' : ''}`}
      role="listitem"
      data-stats-role={row.toolName}
      data-removed={row.removed ? 'true' : 'false'}
      key={row.toolName}
    >
      <div className="dsh-rg-statsRolePrimary">
        <Avatar name={row.toolName} provider={row.provider} />
        <span className="dsh-rg-statsRoleName">{row.toolName}</span>
        {row.removed ? <StatusPill>{t('statsRemoved')}</StatusPill> : null}
        {!row.removed && row.currentDegraded ? <StatusPill tone="warn">{t('statsDegraded')}</StatusPill> : null}
        {!row.removed && !row.currentDegraded && row.idle ? <StatusPill>{t('statsIdle')}</StatusPill> : null}
        {!row.removed && !row.currentDegraded && !row.idle ? <StatusPill tone="on">{t('statsNormal')}</StatusPill> : null}
        <span className="dsh-rg-statsRoleCount"><strong>{row.total}</strong> {t('statsTimes')}</span>
      </div>
      <div className="dsh-rg-statsRoleMeta">
        <span className="dsh-rg-chip dsh-rg-statsModel" title={row.routeLabel || undefined}>{row.model || '—'}</span>
        <span>{t('statsTrueShort')} {row.idle ? '—' : row.trueFailures}</span>
        <span>{t('statsDegradedShort')} {row.idle ? '—' : row.degraded}</span>
        <span className="dsh-rg-statsRoleTime" title={row.lastUsedAt ?? undefined}>
          {formatStatsTimestamp(row.lastUsedAt, now, timeLabels)}
        </span>
      </div>
      <div className="dsh-rg-statsUsageTrack" aria-hidden="true">
        <span className="dsh-rg-statsUsageFill" style={{ width: `${row.ratio * 100}%` }} />
      </div>
    </article>
  )
}

export function StatsPanel({ stats, t, onRefresh }) {
  const view = stats.view
  const loading = stats.status === 'loading'
  const timeLabels = {
    today: t('statsToday'),
    yesterday: t('statsYesterday'),
    days: t('statsDays'),
    never: t('statsNoUse'),
  }
  const epochText = t('statsSince').replace('{date}', formatStatsDate(stats.epoch) ?? '—')
  const failureLabels = {
    failure: t('statsTrueFailure'),
    cancelled: t('statsCancelled'),
    nested: t('statsNested'),
    unknown: t('statsUnknown'),
    uncoded: t('statsUncoded'),
  }
  const routeLabels = {
    primary: t('statsPrimary'),
    fallback: t('statsFallback'),
    unknown: t('statsUnknownRoute'),
  }
  return (
    <div className="dsh-rg-statsPanel">
      <p className="dsh-rg-statsIntro">
        {t('statsIntro')} · <span title={stats.epoch ?? undefined}>{epochText}</span>
      </p>
      {errorNotice(stats, t)}

      <section className="dsh-rg-statsOverview" aria-label={t('statsOverviewAria')}>
        <div><span>{t('statsTotal')}</span><strong>{view.summary.total}</strong></div>
        <div className="is-failure"><span>{t('statsTrueFailures')}</span><strong>{view.summary.trueFailures}</strong></div>
        <div><span>{t('statsActive')}</span><strong>{view.summary.active}<small>/{view.summary.current}</small></strong></div>
        <div><span>{t('statsRecent')}</span><strong className="dsh-rg-statsRecent" title={view.summary.lastUsedAt ?? undefined}>
          {formatStatsTimestamp(view.summary.lastUsedAt, view.now, timeLabels)}
        </strong></div>
      </section>

      <section className="dsh-rg-statsRoles" aria-labelledby="dsh-rg-stats-roles-title">
        <h3 id="dsh-rg-stats-roles-title">{t('statsRolesTitle')}</h3>
        <div className="dsh-rg-statsRoleList" role="list">
          {view.rows.length === 0 ? <p>{t('statsEmpty')}</p> : view.rows.map((row) => roleRow(row, t, view.now, timeLabels))}
        </div>
      </section>

      <div className="dsh-rg-statsSecondary">
        <section className="dsh-rg-statsCard" aria-labelledby="dsh-rg-stats-noise-title">
          <div className="dsh-rg-statsCardHead">
            <h3 id="dsh-rg-stats-noise-title">{t('statsFailureTitle')}</h3>
            <p>{t('statsFailureHelp')}</p>
          </div>
          <div className="dsh-rg-statsNoiseList">
            {view.failures.map((row, index) => (
              <div className="dsh-rg-statsNoiseRow" key={`${row.kind}-${row.code ?? ''}-${row.toolName ?? ''}-${index}`}>
                <span>{failureLabels[row.kind]}</span>
                <span>{[row.code, row.toolName].filter(Boolean).join(' · ') || '—'}</span>
                <strong>{row.count}</strong>
              </div>
            ))}
          </div>
        </section>

        <section className="dsh-rg-statsCard" aria-labelledby="dsh-rg-stats-routes-title">
          <div className="dsh-rg-statsCardHead"><h3 id="dsh-rg-stats-routes-title">{t('statsRoutesTitle')}</h3></div>
          <div className="dsh-rg-statsDistribution">
            {view.routes.map((route) => (
              <div key={route.kind}>
                <div className="dsh-rg-statsDistributionHead">
                  <span>{routeLabels[route.kind]}</span>
                  <span>{route.count} {t('statsTimes')} · {route.percent}%</span>
                </div>
                <div className="dsh-rg-statsDistributionTrack" role="img" aria-label={`${routeLabels[route.kind]} ${route.count} ${route.percent}%`}>
                  <span className={`dsh-rg-statsDistributionFill is-${route.kind}`} style={{ width: `${route.percent}%` }} />
                </div>
              </div>
            ))}
          </div>
          <div className="dsh-rg-statsRouteDetails">
            {view.routeDetails.map((row, index) => (
              <div key={`${row.toolName}-${index}`}><span>{row.label}</span><strong>{row.count} {t('statsTimes')}</strong></div>
            ))}
          </div>
        </section>
      </div>

      <footer className="dsh-rg-statsFooter">
        <div>
          <p>{t('statsFooter')}</p>
          <button
            type="button"
            className="dsh-rg-statsRefresh"
            aria-label={t('statsRefreshAria')}
            aria-busy={loading ? 'true' : 'false'}
            disabled={loading}
            onClick={onRefresh}
          ><span aria-hidden="true">↻</span> {loading ? t('statsRefreshing') : t('statsRefresh')}</button>
        </div>
        <p>{t('statsCliHint')}</p>
      </footer>
    </div>
  )
}
