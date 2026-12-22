// dsh-rolegroup client — card wall, standalone role detail, and shared save feedback.
// Drafts and selection belong to the controller; only local navigation lives here.
// Every user-visible string goes through props.t with keys from locales.js.

import { useEffect, useState } from 'react'
import { PLUGIN_REPO_URL, PLUGIN_VERSION } from './meta.js'
import { CARD_CSS } from './styles.js'
import { distinctModels, fallbackCount, providerGroups, routeText } from './bindings.js'
import { Avatar, Chip, Field, LinkButton, SelectField, StatusPill, TextAreaField } from './ui.jsx'
import { RoleCards } from './views/cards.jsx'
import { StatsPanel } from './views/stats.jsx'
import { UsageBalancePanel } from './views/usage-balance.jsx'

const CSS_TAG_ID = 'dsh-rolegroup/card.jsx'
if (typeof document !== 'undefined' && document.querySelector('style[data-plugin-css=' + JSON.stringify(CSS_TAG_ID) + ']') === null) {
  const tag = document.createElement('style')
  tag.dataset.plugin = 'dsh-rolegroup'
  tag.dataset.pluginCss = CSS_TAG_ID
  tag.textContent = CARD_CSS
  document.head.appendChild(tag)
}

function GitHubMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z"
      />
    </svg>
  )
}

const ERROR_KEYS = {
  toolName: 'fieldToolNameError',
  provider: 'fieldProviderError',
  model: 'fieldModelError',
  reasoningEffort: 'fieldReasoningEffortError',
}

const formatMessage = (template, values) => String(template ?? '')
  .replace(/\{(\w+)\}/g, (match, key) => (values[key] ?? match))

// Navigation focus: after entering/leaving the detail, move focus to a visible element instead of
// letting it land on body. Uses a post-event deferred callback (React has committed by then); no
// useEffect/useRef, since the node render probes' react stub only provides useState. No document in
// node -> skip.
function focusSoon(select) {
  if (typeof document === 'undefined') return
  setTimeout(() => {
    const el = select()
    if (el && typeof el.focus === 'function') el.focus()
  }, 0)
}

export function RolegroupCard(props) {
  const { t } = props
  const state = props.useRolegroupCard((snapshot) => snapshot)
  const [view, setView] = useState('list')
  const [tab, setTab] = useState('config')
  const [detailName, setDetailName] = useState(null)
  const [pendingAdd, setPendingAdd] = useState(false)
  useEffect(() => {
    props.setStatsActive?.(false)
    props.setUsageActive?.(false)
    return () => {
      props.setStatsActive?.(false)
      props.setUsageActive?.(false)
    }
  }, [])

  if (props.view === 'summary') return t('description')

  const rows = state.rows ?? []
  const gaps = state.routeGaps ?? []
  const disabled = !state.available || !state.writable || state.saving
  // A newly added role follows selectedToolName so renaming it cannot lose the detail route.
  // The pending flag is resolved from the next projection; no state is written during render.
  // If the draft is discarded the pending role vanishes and selection falls back to a built-in
  // role, so detail resolution must fall back to the list instead of opening that role.
  const pendingRow = pendingAdd && state.selectedRow?.isCustom ? state.selectedRow : null
  // Renaming a saved custom role changes its toolName in the projection. detailName still holds the
  // old key, so fall back to the controller's selection instead of dropping the editor.
  const detailNamePresent = detailName !== null && rows.some((row) => row.toolName === detailName)
  // Only a custom role can be renamed; if the stored name vanished but selection is still custom,
  // this is the rename path and the editor should follow the new name. A vanished built-in row means
  // the draft was discarded, so fall back to the list instead of opening whoever is selected now.
  const renamedCustom = !detailNamePresent && state.selectedRow?.isCustom === true
  const activeDetailName = pendingAdd
    ? pendingRow?.toolName
    : (detailNamePresent ? detailName : (renamedCustom ? state.selectedRow.toolName : null))
  const detailRow = view === 'detail'
    ? rows.find((row) => row.toolName === activeDetailName) ?? null
    : null
  const activeView = view === 'detail' && detailRow !== null ? 'detail' : 'list'
  const selectTab = (next) => {
    setTab(next)
    props.setStatsActive?.(next === 'stats')
    props.setUsageActive?.(next === 'usage')
  }
  const focusTab = (id) => focusSoon(() => document.getElementById(`dsh-rg-tab-${id}`))
  const tabIds = ['config', 'stats', 'usage']
  const tabs = [
    { id: 'config', label: t('statsConfigTab') },
    { id: 'stats', label: t('statsUsageTab') },
    { id: 'usage', label: t('usageBalanceTab') },
  ]
  const onTabKeyDown = (event) => {
    const current = tabIds.indexOf(tab)
    let next
    if (event.key === 'ArrowLeft') next = tabIds[(current + tabIds.length - 1) % tabIds.length]
    else if (event.key === 'ArrowRight') next = tabIds[(current + 1) % tabIds.length]
    else if (event.key === 'Home') next = tabIds[0]
    else if (event.key === 'End') next = tabIds[tabIds.length - 1]
    else return
    event.preventDefault()
    selectTab(next)
    focusTab(next)
  }
  const head = (
    <div className="dsh-rg-headBlock">
      <div className="dsh-rg-head">
        <div className="dsh-rg-titleRow">
          <h2 className="dsh-rg-title">{t('title')}</h2>
          <span className="dsh-rg-version">{`v${PLUGIN_VERSION}`}</span>
        </div>
        <div className="dsh-rg-headActions">
          <a
            className="dsh-rg-action"
            href={PLUGIN_REPO_URL}
            target="_blank"
            rel="noreferrer"
            aria-label={t('githubAria')}
            title={t('githubAria')}
          >
            <GitHubMark />
          </a>
        </div>
      </div>
      <p className="dsh-rg-description">{t('pageDescription')}</p>
    </div>
  )

  if (!state.available && !state.hasDrafts) {
    return (
      <div className="dsh-rg-card">
        {head}
        <p className="dsh-rg-notice" role="status">{t('scopeUnavailable')}</p>
      </div>
    )
  }

  const catalog = state.catalog ?? {}
  const catalogStatus = catalog.status ?? 'stale'
  const groups = Array.isArray(catalog.groups) ? catalog.groups : []
  const catalogHasLastGood = catalog.hasLastGood === true
  const catalogActionable = catalog.actionable !== false
  const catalogReady = catalogStatus === 'fresh' || catalogStatus === 'ready'
    || ((catalogStatus === 'stale' || catalogStatus === 'error'
      || catalogStatus === 'refreshing' || catalogStatus === 'loading') && catalogHasLastGood)
  const catalogWarmError = catalogStatus === 'error' && (catalog.error?.kind ?? (catalogHasLastGood ? 'warm' : 'cold')) === 'warm'
  const staleProviders = Array.isArray(catalog.staleProviders) ? catalog.staleProviders : []
  const modelsOf = (provider) => groups.find((group) => group.id === provider)?.models ?? []
  const dirtySummary = state.dirtyRoleCount === 1
    ? t('dirtyRoleOne')
    : `${state.dirtyRoleCount ?? 0} ${t('unsavedCount')}`
  const feedbackCopy = {
    saving: t('statusSaving'),
    success: t('statusSuccess'),
    'validation-error': t('validationFailed'),
    'write-error': t('writeFailed'),
    'restore-error': t('restoreFailed'),
    conflict: t('conflicted'),
    dirty: dirtySummary,
  }[state.saveFeedback] ?? dirtySummary
  const feedbackIsAlert = ['validation-error', 'write-error', 'restore-error', 'conflict'].includes(state.saveFeedback)
  const showSavebar = state.dirty || state.saving || ['success', 'validation-error', 'write-error', 'restore-error', 'conflict', 'dirty'].includes(state.saveFeedback)
  const providerCount = providerGroups(rows).filter((group) => group.provider !== '').length

  const renderFieldError = (row, field) => row.invalidFields.includes(field) ? (
    <span className="dsh-rg-fieldError" id={`dsh-rg-${row.toolName}-${field}-error`}>{t(ERROR_KEYS[field])}</span>
  ) : null

  const describedBy = (row, field, helpId) => [
    helpId,
    row.invalidFields.includes(field) ? `dsh-rg-${row.toolName}-${field}-error` : null,
  ].filter(Boolean).join(' ') || undefined

  const invalidProps = (row, field, helpId) => ({
    'aria-invalid': row.invalidFields.includes(field) ? 'true' : undefined,
    'aria-describedby': describedBy(row, field, helpId),
  })

  const openRole = (row) => {
    props.selectRole(row.toolName)
    setTab('config')
    props.setStatsActive?.(false)
    props.setUsageActive?.(false)
    setDetailName(row.toolName)
    setPendingAdd(false)
    setView('detail')
    focusSoon(() => document.getElementById(`dsh-rg-editor-${row.toolName}-title`))
  }

  const backToList = () => {
    const from = activeDetailName
    props.setStatsActive?.(false)
    props.setUsageActive?.(false)
    setTab('config')
    setView('list')
    setDetailName(null)
    setPendingAdd(false)
    focusSoon(() => document.querySelector(`[data-role-card="${from ?? state.selectedToolName}"]`))
  }

  const addRole = () => {
    props.addRole()
    setDetailName(null)
    setPendingAdd(true)
    setView('detail')
    // The new custom role's toolName input sits in the collapsed advanced section, so autoFocus
    // cannot reach it; expand the section first, then focus the input.
    focusSoon(() => {
      const input = document.querySelector('.dsh-rg-roleDetail input[id$="-toolName"]')
      if (input === null) return null
      const advanced = input.closest('details.dsh-rg-advanced')
      if (advanced !== null) advanced.open = true
      return input
    })
  }

  const removeRole = (toolName) => {
    props.removeRole(toolName)
    backToList()
  }

  const renderEditor = (row) => {
    const prefix = `dsh-rg-${row.toolName}`
    const editorId = `dsh-rg-editor-${row.toolName}`
    const routeHelpId = `${prefix}-route-help`
    const effortsHelpId = `${prefix}-efforts-help`
    const toolNameHelpId = `${prefix}-toolName-help`
    const teamCompatibleHelpId = `${prefix}-teamCompatible-help`
    const teamCompatibleDetailsId = `${prefix}-teamCompatible-details`
    const modelInfo = modelsOf(row.provider).find((model) => model.id === row.model)
    const efforts = Array.isArray(modelInfo?.reasoning?.efforts) ? modelInfo.reasoning.efforts : []
    const defaultEffort = modelInfo?.reasoning?.defaultEffort
    const defaultLabel = defaultEffort === undefined || defaultEffort === ''
      ? t('reasoningEffortDefault')
      : `${t('reasoningEffortDefault')} (${defaultEffort})`
    const providerOptions = [
      ...(row.provider === '' ? [<option key="empty" value="">{t('selectProvider')}</option>] : []),
      ...groups.map((group) => <option key={group.id} value={group.id}>{group.name ?? group.id}</option>),
    ]
    const modelOptions = [
      ...(row.model === '' ? [<option key="empty" value="">{t('selectModel')}</option>] : []),
      ...modelsOf(row.provider).map((model) => (
        <option key={model.id} value={model.id}>
          {model.available === false ? `${model.name ?? model.id} (${t('routeUnavailable')})` : (model.name ?? model.id)}
        </option>
      )),
    ]
    const effortOptions = [
      <option key="default" value="">{defaultLabel}</option>,
      ...efforts.map((effort) => <option key={effort.id} value={effort.id}>{effort.name ?? effort.id}</option>),
      ...(row.reasoningEffort !== '' && !efforts.some((effort) => effort.id === row.reasoningEffort)
        ? [<option key="legacy" value={row.reasoningEffort}>{row.reasoningEffort}</option>] : []),
    ]
    const modelFooter = (
      <>
        {renderFieldError(row, 'model')}
        {modelInfo !== undefined && efforts.length === 0 ? (
          <p className="dsh-rg-help" id={effortsHelpId}>
            {modelInfo.available === false ? t('modelUnavailable') : t('reasoningEffortUnsupported')}
          </p>
        ) : null}
      </>
    )
    return (
      <section className="dsh-rg-detailForm" id={editorId} role="group" aria-labelledby={`${editorId}-title`}>
        <section className="dsh-rg-formSection" aria-label={t('sectionRouting')}>
          <h3 className="dsh-rg-sectionTitle">{t('sectionRouting')}</h3>
          <div className="dsh-rg-routeFields">
            {catalogReady ? (
              <SelectField
                id={`${prefix}-provider`}
                label={t('fieldProvider')}
                field="provider"
                className={row.invalidFields.includes('provider') ? 'dsh-rg-invalid' : ''}
                value={row.provider}
                disabled={disabled}
                onChange={(event) => props.editRole(row.toolName, 'provider', event.target.value)}
                error={renderFieldError(row, 'provider')}
                {...invalidProps(row, 'provider', routeHelpId)}
              >{providerOptions}</SelectField>
            ) : (
              <Field id={`${prefix}-provider`} label={t('fieldProvider')} field="provider" error={renderFieldError(row, 'provider')}>
                <input
                  id={`${prefix}-provider`}
                  className={row.invalidFields.includes('provider') ? 'dsh-rg-invalid' : ''}
                  value={row.provider}
                  disabled={disabled}
                  onChange={(event) => props.editRole(row.toolName, 'provider', event.target.value)}
                  {...invalidProps(row, 'provider', routeHelpId)}
                />
              </Field>
            )}

            {catalogReady ? (
              <SelectField
                id={`${prefix}-model`}
                label={t('fieldModel')}
                field="model"
                className={row.invalidFields.includes('model') ? 'dsh-rg-invalid' : ''}
                value={row.model}
                disabled={disabled}
                onChange={(event) => props.editRole(row.toolName, 'model', event.target.value)}
                error={modelFooter}
                {...invalidProps(row, 'model', routeHelpId)}
              >{modelOptions}</SelectField>
            ) : (
              <Field id={`${prefix}-model`} label={t('fieldModel')} field="model" error={modelFooter}>
                <input
                  id={`${prefix}-model`}
                  className={row.invalidFields.includes('model') ? 'dsh-rg-invalid' : ''}
                  value={row.model}
                  disabled={disabled}
                  onChange={(event) => props.editRole(row.toolName, 'model', event.target.value)}
                  {...invalidProps(row, 'model', routeHelpId)}
                />
              </Field>
            )}

            {catalogReady && modelInfo !== undefined && efforts.length > 0 ? (
              <SelectField
                id={`${prefix}-reasoningEffort`}
                label={t('fieldReasoningEffort')}
                field="reasoningEffort"
                className={row.invalidFields.includes('reasoningEffort') ? 'dsh-rg-invalid' : ''}
                value={row.reasoningEffort}
                disabled={disabled}
                onChange={(event) => props.editRole(row.toolName, 'reasoningEffort', event.target.value)}
                error={renderFieldError(row, 'reasoningEffort')}
                {...invalidProps(row, 'reasoningEffort', routeHelpId)}
              >{effortOptions}</SelectField>
            ) : !catalogReady || modelInfo === undefined ? (
              <Field id={`${prefix}-reasoningEffort`} label={t('fieldReasoningEffort')} field="reasoningEffort" error={renderFieldError(row, 'reasoningEffort')}>
                <input
                  id={`${prefix}-reasoningEffort`}
                  className={row.invalidFields.includes('reasoningEffort') ? 'dsh-rg-invalid' : ''}
                  value={row.reasoningEffort}
                  disabled={disabled}
                  placeholder={defaultLabel}
                  onChange={(event) => props.editRole(row.toolName, 'reasoningEffort', event.target.value)}
                  {...invalidProps(row, 'reasoningEffort', routeHelpId)}
                />
              </Field>
            ) : row.reasoningEffort !== '' ? (
              <Field id={`${prefix}-reasoningEffort`} label={t('fieldReasoningEffort')} field="reasoningEffort" error={renderFieldError(row, 'reasoningEffort')}>
                <input
                  id={`${prefix}-reasoningEffort`}
                  className={row.invalidFields.includes('reasoningEffort') ? 'dsh-rg-invalid' : ''}
                  value={row.reasoningEffort}
                  disabled={disabled}
                  placeholder={defaultLabel}
                  onChange={(event) => props.editRole(row.toolName, 'reasoningEffort', event.target.value)}
                  {...invalidProps(row, 'reasoningEffort', routeHelpId)}
                />
              </Field>
            ) : null}
          </div>
          <p className="dsh-rg-help" id={routeHelpId}>{t(catalogReady ? 'catalogReadyRoute' : 'catalogTextRoute')}</p>
        </section>

        <hr className="dsh-rg-divider" />

        <section className="dsh-rg-formSection" aria-label={t('sectionSummary')}>
          <h3 className="dsh-rg-sectionTitle">{t('sectionSummary')}</h3>
          <TextAreaField
            id={`${prefix}-summary`}
            label={t('fieldSummary')}
            field="summary"
            className="dsh-rg-summaryInput"
            value={row.summary}
            disabled={disabled}
            onChange={(event) => props.editRole(row.toolName, 'summary', event.target.value)}
          />
        </section>

        <details className="dsh-rg-advanced" data-advanced={row.toolName}>
          <summary>
            <span>{t('advancedHeading')}</span>{' '}
            <span className="dsh-rg-advancedSummary">
              {`${t('sectionFallback')} ${fallbackCount(row)} · ${t('fieldTeamCompatible')} · ${t('fieldPersona')} · ${t('fieldToolName')}`}
            </span>
          </summary>
          <div className="dsh-rg-advancedContent">
            <section className="dsh-rg-advancedBlock dsh-rg-fallbackSection">
              <div className="dsh-rg-advancedLabel">
                <span>{t('sectionFallback')}</span>
                <span className="dsh-rg-help">{t('fallbackReadonlyTag')}</span>
              </div>
              <p className="dsh-rg-help">{t('fallbackReadOnly')}</p>
              {fallbackCount(row) > 0 ? (
                <ul className="dsh-rg-fallbackList">
                  {row.fallbackModels.map((route, index) => <li key={`${index}:${route}`}><code className="dsh-rg-mono">{route}</code></li>)}
                </ul>
              ) : <p className="dsh-rg-empty">{t('noFallback')}</p>}
            </section>

            <section className="dsh-rg-advancedBlock">
              <div className="dsh-rg-field dsh-rg-teamLine">
                <input
                  id={`${prefix}-teamCompatible`}
                  className="dsh-rg-teamCheckbox"
                  type="checkbox"
                  checked={row.teamCompatible === true}
                  disabled={disabled}
                  aria-describedby={teamCompatibleHelpId}
                  onChange={(event) => props.editRole(row.toolName, 'teamCompatible', event.target.checked)}
                />
                <label htmlFor={`${prefix}-teamCompatible`}>{t('fieldTeamCompatible')}</label>
              </div>
              <p className="dsh-rg-help" id={teamCompatibleHelpId}>{t('teamCompatibleShort')}</p>
              <details className="dsh-rg-teamWhy">
                <summary>{t('teamCompatibleWhy')}</summary>
                <p id={teamCompatibleDetailsId}>{t('teamCompatibleHelp')}</p>
              </details>
            </section>

            <TextAreaField
              id={`${prefix}-persona`}
              label={t('fieldPersona')}
              field="persona"
              className="dsh-rg-personaInput"
              value={row.persona}
              disabled={disabled}
              onChange={(event) => props.editRole(row.toolName, 'persona', event.target.value)}
            />

            {row.isCustom ? (
              <Field id={`${prefix}-toolName`} label={t('fieldToolName')} field="toolName" help={t('toolNameHelp')} helpId={toolNameHelpId} error={renderFieldError(row, 'toolName')}>
                <input
                  id={`${prefix}-toolName`}
                  className={row.invalidFields.includes('toolName') ? 'dsh-rg-invalid' : ''}
                  value={row.toolName}
                  autoFocus={state.focusToolName === row.toolName}
                  disabled={disabled}
                  onChange={(event) => props.editRole(row.toolName, 'toolName', event.target.value)}
                  {...invalidProps(row, 'toolName', toolNameHelpId)}
                />
              </Field>
            ) : (
              <section className="dsh-rg-advancedBlock">
                <div className="dsh-rg-advancedLabel">
                  <span>{t('fieldToolName')}</span>
                  <span className="dsh-rg-help">{t('builtinNameReadonly')}</span>
                </div>
                <p className="dsh-rg-toolStatic dsh-rg-mono">{row.toolName}</p>
              </section>
            )}
          </div>
        </details>
      </section>
    )
  }

  const catalogRefreshButton = (
    <button
      type="button"
      className="dsh-rg-catalogRefresh"
      data-catalog-refresh="true"
      aria-label={t('catalogRefreshAria')}
      title={t('catalogRefreshAria')}
      aria-busy={catalogStatus === 'refreshing' ? 'true' : 'false'}
      disabled={state.saving}
      onClick={props.retryCatalog}
    ><span aria-hidden="true">↻</span><span>{
      catalogStatus === 'refreshing' ? t('catalogRefreshing')
        : t('catalogRefresh')
    }</span></button>
  )

  const notices = (
    <div className="dsh-rg-globalNotices">
      {!state.writable ? <p className="dsh-rg-notice" role="status">{t('notWritable')}</p> : null}
      <div className="dsh-rg-catalogNotices">
          {catalogStatus === 'loading' || catalogStatus === 'refreshing' ? (
            <p className="dsh-rg-notice" role="status">{t('catalogLoading')}</p>
          ) : null}
          {catalogStatus === 'error' ? (
            <div className="dsh-rg-catalogError" role="alert" data-catalog-error={catalogWarmError ? 'warm' : 'cold'}>
              <span>{catalogWarmError ? t('catalogWarmError') : t('catalogError')}</span>
              <button type="button" data-catalog-retry="true" disabled={state.saving} onClick={props.retryCatalog}>{t('retryCatalog')}</button>
            </div>
          ) : null}
          {catalogHasLastGood && (catalogStatus === 'stale' || catalogStatus === 'error'
            || (catalogStatus === 'refreshing' && catalog.actionable === false)) ? (
            <p className="dsh-rg-notice dsh-rg-catalogExpired" data-catalog-expired="global" role="status">{t('catalogPossiblyExpired')}</p>
          ) : null}
          {catalog.partial ? <p className="dsh-rg-notice" data-catalog-partial="true">{t('catalogPartial')}</p> : null}
          {staleProviders.map((provider) => (
            <p className="dsh-rg-notice dsh-rg-providerStale" data-provider-stale={provider} key={provider} role="status">
              {formatMessage(t('catalogProviderStale'), { provider })}
            </p>
          ))}
          {catalog.autoRefreshAvailable === false ? (
            <p className="dsh-rg-notice dsh-rg-autoRefreshUnavailable" data-auto-refresh-unavailable="true" role="status">
              {t('catalogAutoRefreshUnavailable')}
            </p>
          ) : null}
      </div>
      {gaps.length > 0 ? (
        <div className="dsh-rg-gapNotice" role="status">
          <span>{gaps.length} {t('routeGapNotice')}</span>
          <button
            type="button"
            data-fill-routes="true"
            disabled={disabled || !catalogActionable}
            aria-disabled={disabled || !catalogActionable ? 'true' : undefined}
            onClick={props.fillUnavailableRoutes}
          >{t('fillRoutes')}</button>
        </div>
      ) : null}
    </div>
  )

  const about = (
    <details className="dsh-rg-layer">
      <summary>{t('aboutHeading')}</summary>
      <p>{t('layerNote')}</p>
      <p>{t('liveHint')}</p>
      <p>
        {t('modelsDocHint')}{' '}
        <a href={`${PLUGIN_REPO_URL}/blob/main/MODELS.md`} target="_blank" rel="noreferrer">MODELS.md</a>
      </p>
    </details>
  )

  return (
    <div className="dsh-rg-card">
      {activeView === 'list' ? (
        <>
          {head}
          <div className="dsh-rg-statsTabs" role="tablist" aria-label={t('statsTablistAria')}>
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`dsh-rg-tab-${item.id}`}
                className={`dsh-rg-statsTab${tab === item.id ? ' is-active' : ''}`}
                aria-selected={tab === item.id ? 'true' : 'false'}
                aria-controls={`dsh-rg-panel-${item.id}`}
                tabIndex={tab === item.id ? 0 : -1}
                disabled={state.saving}
                onClick={() => { selectTab(item.id); focusTab(item.id) }}
                onKeyDown={onTabKeyDown}
              >{item.label}</button>
            ))}
          </div>
          <div className="dsh-rg-tabPanel" role="tabpanel" id={`dsh-rg-panel-${tab}`} aria-labelledby={`dsh-rg-tab-${tab}`}>
            {tab === 'stats' ? <StatsPanel stats={state.stats} t={t} onRefresh={props.refreshStats} /> : tab === 'usage' ? (
              <UsageBalancePanel
                usage={state.usage ?? {}}
                t={t}
                onToggle={(enabled) => props.setUsageEnabled?.(enabled)}
                onRefresh={() => props.refreshUsage?.()}
                onOpenModelSettings={props.onOpenModelSettings}
              />
            ) : (
              <>
                <div className="dsh-rg-summaryLine">
                  <p className="dsh-rg-summaryText">
                    {`${rows.length} ${t('roleCount')} · ${providerCount} ${t('providerCount')} · ${distinctModels(rows)} ${t('modelCount')}`}
                  </p>
                  <div className="dsh-rg-summaryActions">
                    <StatusPill tone={state.mode === 'custom' ? 'on' : 'neutral'}>
                      {state.mode === 'custom'
                        ? `${t('statusCustom')} · ${state.overrides ?? 0} ${t('overridesCount')}`
                        : t('statusOfficial')}
                    </StatusPill>
                    {catalogRefreshButton}
                  </div>
                </div>
                {notices}
                {rows.length > 0 ? (
                  <RoleCards rows={rows} t={t} gaps={gaps} onOpen={openRole} disabled={state.saving} />
                ) : (
                  <div className="dsh-rg-cardsEmpty">
                    <p className="dsh-rg-empty">{state.takeover ? t('emptyTakeover') : t('emptyNotTakeover')}</p>
                    <p className="dsh-rg-help">{t('cardsEmptyHint')}</p>
                  </div>
                )}
                <div className="dsh-rg-tableFooter">
                  <button type="button" className="dsh-rg-add" disabled={disabled} onClick={addRole}>+ {t('addRole')}</button>
                  {state.mode === 'custom' ? (
                    <LinkButton className="dsh-rg-restore" title={t('restoreOfficialHint')} disabled={disabled} onClick={props.restoreOfficial}>
                      {t('restoreOfficial')}
                    </LinkButton>
                  ) : null}
                </div>
              </>
            )}
          </div>
        </>
      ) : (
        <div className="dsh-rg-roleDetail" data-role-detail={detailRow.toolName}>
          <button type="button" className="dsh-rg-back" data-back-to-list="true" disabled={state.saving} onClick={backToList}>
            <span aria-hidden="true">‹</span> {t('backToList')}
          </button>
          <div className="dsh-rg-detailHead">
            <Avatar name={detailRow.toolName} provider={detailRow.provider} size="detail" />
            <div className="dsh-rg-detailIdentity">
              <h2 className="dsh-rg-detailName" id={`dsh-rg-editor-${detailRow.toolName}-title`} tabIndex={-1}>{detailRow.toolName}</h2>
              <div className="dsh-rg-detailRoute" aria-label={t('routeLabel')}>{routeText(detailRow)}</div>
            </div>
            <div className="dsh-rg-detailBadges">
              <Chip>{detailRow.isCustom ? t('roleCustom') : t('roleBuiltin')}</Chip>
              {detailRow.modified ? <StatusPill tone="warn">{t('modified')}</StatusPill> : null}
              {catalogRefreshButton}
            </div>
            {detailRow.isCustom ? (
              <button
                type="button"
                className="dsh-rg-remove dsh-rg-removeEditor"
                title={t('deleteRoleHint')}
                disabled={disabled}
                onClick={() => removeRole(detailRow.toolName)}
              >{t('removeRole')}</button>
            ) : null}
          </div>
          {notices}
          {renderEditor(detailRow)}
        </div>
      )}

      {tab === 'config' ? about : null}

      {tab === 'config' && showSavebar ? (
        <footer className="dsh-rg-savebar" data-savebar="true">
            <p
              className="dsh-rg-saveFeedback"
              role={feedbackIsAlert ? 'alert' : 'status'}
              aria-live={feedbackIsAlert ? 'assertive' : 'polite'}
            >{feedbackCopy}</p>
            {state.dirty || state.saving || state.conflicted ? (
              <div className="dsh-rg-actions">
                <button type="button" disabled={state.saving || !state.hasDrafts} onClick={props.discard}>{t('discard')}</button>
                <button type="button" className="dsh-rg-save" disabled={disabled || !state.dirty} onClick={props.save}>{t('save')}</button>
              </div>
            ) : null}
        </footer>
      ) : null}
    </div>
  )
}
