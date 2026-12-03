// dsh-rolegroup client — page shell and inline editor for the provider-grouped binding table.
// Selection and drafts belong to the controller; only expansion and provider pinning live here.
// Every user-visible string goes through props.t with keys from locales.js.

import { useState } from 'react'
import { PLUGIN_REPO_URL, PLUGIN_VERSION } from './meta.js'
import { CARD_CSS } from './styles.js'
import { distinctModels, fallbackCount, providerGroups } from './bindings.js'
import { Chip, Field, LinkButton, SelectField, StatusPill, TextAreaField } from './ui.jsx'
import { BindingTable } from './views/table.jsx'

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

export function RolegroupCard(props) {
  const { t } = props
  const state = props.useRolegroupCard((snapshot) => snapshot)
  // The controller always has a selected row. Collapse that initial row so the default page is
  // a binding table, and keep the controller untouched. A null collapsedName opens new selections.
  const [collapsedName, setCollapsedName] = useState(() => state.selectedToolName ?? null)
  const [pin, setPin] = useState(null)

  if (props.view === 'summary') return t('description')

  const rows = state.rows ?? []
  const gaps = state.routeGaps ?? []
  const disabled = !state.available || !state.writable || state.saving
  const expandedRow = state.selectedRow?.toolName === collapsedName ? null : state.selectedRow
  // Renaming a custom role changes toolName. Carry the existing pin to the new name instead of
  // dropping the row into its edited provider group in the middle of an editing session.
  const activePin = pin && expandedRow ? { ...pin, toolName: expandedRow.toolName } : pin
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

  const catalogReady = state.catalog.status === 'ready'
  const groups = state.catalog.groups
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
    if (expandedRow?.toolName === row.toolName) {
      setCollapsedName(row.toolName)
      setPin(null)
      return
    }
    props.selectRole(row.toolName)
    setCollapsedName(null)
    setPin({ toolName: row.toolName, provider: row.provider })
  }

  const addRole = () => {
    props.addRole()
    setCollapsedName(null)
    setPin(null)
  }

  const renderEditor = (row, editorId) => {
    const prefix = `dsh-rg-${row.toolName}`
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
    const beforeProviderEdit = () => {
      if (pin?.toolName !== row.toolName) setPin({ toolName: row.toolName, provider: row.provider })
    }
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
      <section className="dsh-rg-editorModule" id={editorId} role="group" aria-labelledby={`${editorId}-title`} key={row.toolName}>
        <div className="dsh-rg-editorHead">
          <h3 className="dsh-rg-editorTitle" id={`${editorId}-title`}>
            <span>{row.toolName}</span>
            <Chip>{row.isCustom ? t('roleCustom') : t('roleBuiltin')}</Chip>
            {row.modified ? <StatusPill tone="warn">{t('modified')}</StatusPill> : null}
          </h3>
          {row.isCustom ? (
            <button
              type="button"
              className="dsh-rg-remove dsh-rg-removeEditor"
              disabled={disabled}
              onClick={() => { setPin(null); props.removeRole(row.toolName) }}
            >{t('removeRole')}</button>
          ) : null}
        </div>

        <div className="dsh-rg-routeFields">
          {catalogReady ? (
            <SelectField
              id={`${prefix}-provider`}
              label={t('fieldProvider')}
              field="provider"
              className={row.invalidFields.includes('provider') ? 'dsh-rg-invalid' : ''}
              value={row.provider}
              disabled={disabled}
              onChange={(event) => { beforeProviderEdit(); props.editRole(row.toolName, 'provider', event.target.value) }}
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
                onChange={(event) => { beforeProviderEdit(); props.editRole(row.toolName, 'provider', event.target.value) }}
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
          ) : null}
        </div>
        <p className="dsh-rg-help" id={routeHelpId}>{t(catalogReady ? 'catalogReadyRoute' : 'catalogTextRoute')}</p>

        <TextAreaField
          id={`${prefix}-summary`}
          label={t('fieldSummary')}
          field="summary"
          className="dsh-rg-summaryInput"
          value={row.summary}
          disabled={disabled}
          onChange={(event) => props.editRole(row.toolName, 'summary', event.target.value)}
        />

        <details className="dsh-rg-advanced" data-advanced={row.toolName}>
          <summary>
            <span>{t('advancedHeading')}</span>{' '}
            <span className="dsh-rg-advancedSummary">
              {`${t('sectionFallback')} (${fallbackCount(row)}) · ${t('fieldTeamCompatible')} · ${t('fieldPersona')} · ${t('fieldToolName')}`}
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

  return (
    <div className="dsh-rg-card">
      {head}
      <div className="dsh-rg-summaryLine">
        <p className="dsh-rg-summaryText">
          {`${rows.length} ${t('roleUnit')} · ${providerCount} ${t('providerCount')} · ${distinctModels(rows)} ${t('modelCount')}`}
        </p>
        <StatusPill className={`dsh-rg-status${state.mode === 'custom' ? ' dsh-rg-statusOn' : ''}`}>
          {state.mode === 'custom'
            ? `${t('statusCustom')} · ${state.overrides ?? 0} ${t('overridesCount')}`
            : t('statusOfficial')}
        </StatusPill>
      </div>

      <div className="dsh-rg-globalNotices">
        {!state.writable ? <p className="dsh-rg-notice" role="status">{t('notWritable')}</p> : null}
        {state.catalog.status === 'loading' ? <p className="dsh-rg-notice" role="status">{t('catalogLoading')}</p> : null}
        {state.catalog.status === 'error' ? (
          <div className="dsh-rg-catalogError" role="alert">
            <span>{t('catalogError')}</span>
            <button type="button" disabled={state.saving} onClick={props.retryCatalog}>{t('retryCatalog')}</button>
          </div>
        ) : null}
        {state.catalog.partial ? <p className="dsh-rg-notice">{t('catalogPartial')}</p> : null}
        {gaps.length > 0 ? (
          <div className="dsh-rg-gapNotice" role="status">
            <span>{gaps.length} {t('routeGapNotice')}</span>
            <button type="button" disabled={disabled} onClick={props.fillUnavailableRoutes}>{t('fillRoutes')}</button>
          </div>
        ) : null}
      </div>

      {rows.length > 0 ? (
        <BindingTable
          rows={rows}
          t={t}
          pin={activePin}
          gaps={gaps}
          expandedName={expandedRow?.toolName ?? null}
          onOpen={openRole}
          renderEditor={renderEditor}
          disabled={state.saving}
        />
      ) : <p className="dsh-rg-empty">{state.takeover ? t('emptyTakeover') : t('emptyNotTakeover')}</p>}

      <div className="dsh-rg-tableFooter">
        <button type="button" className="dsh-rg-add" disabled={disabled} onClick={addRole}>+ {t('addRole')}</button>
        {state.mode === 'custom' ? (
          <LinkButton className="dsh-rg-restore" title={t('restoreOfficialHint')} disabled={disabled} onClick={props.restoreOfficial}>
            {t('restoreOfficial')}
          </LinkButton>
        ) : null}
      </div>

      <details className="dsh-rg-layer">
        <summary>{t('aboutHeading')}</summary>
        <p>{t('layerNote')}</p>
        <p>{t('liveHint')}</p>
        <p>
          {t('modelsDocHint')}{' '}
          <a href={`${PLUGIN_REPO_URL}/blob/main/MODELS.md`} target="_blank" rel="noreferrer">MODELS.md</a>
        </p>
      </details>

      {showSavebar ? (
        <footer className="dsh-rg-savebar" data-savebar="true">
          <p
            className="dsh-rg-saveFeedback"
            role={feedbackIsAlert ? 'alert' : 'status'}
            aria-live={feedbackIsAlert ? 'assertive' : 'polite'}
          >{feedbackCopy}</p>
          {state.dirty || state.saving ? (
            <div className="dsh-rg-actions">
              <button type="button" disabled={disabled || !state.dirty} onClick={props.discard}>{t('discard')}</button>
              <button type="button" className="dsh-rg-save" disabled={disabled || !state.dirty} onClick={props.save}>{t('save')}</button>
            </div>
          ) : null}
        </footer>
      ) : null}
    </div>
  )
}
