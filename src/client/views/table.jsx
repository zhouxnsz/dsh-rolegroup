// Provider-grouped, single-column binding table. Editors are inserted below their own row.

import { fallbackCount, providerGroups, routeText, rowTags } from '../bindings.js'
import { Chip, GroupHead, StatusPill } from '../ui.jsx'

export function BindingTable({ rows, t, pin, gaps = [], expandedName, onOpen, renderEditor, disabled = false }) {
  const groups = providerGroups(rows, pin)
  return (
    <div className="dsh-rg-bindingTable" aria-label={t('roleListAria')}>
      {groups.map((group) => {
        const groupGap = group.provider !== '' && gaps.some((gap) => gap.provider === group.provider)
        return (
          <section className="dsh-rg-providerGroup" data-provider-group={group.provider} key={`group:${group.provider}`}>
            <GroupHead
              label={group.provider || t('unconfiguredGroup')}
              count={group.rows.length}
              countUnit={t('roleUnit')}
              gap={groupGap}
            />
            <div className="dsh-rg-groupCard">
              {group.rows.map((row) => {
                const expanded = expandedName === row.toolName
                const editorId = `dsh-rg-editor-${row.toolName}`
                const fallbacks = fallbackCount(row)
                return (
                  <div className="dsh-rg-rowWrap" key={row.toolName}>
                    <button
                      type="button"
                      className={`dsh-rg-roleSelect${expanded ? ' dsh-rg-selected' : ''}`}
                      data-role-row={row.toolName}
                      data-tool-name={row.toolName}
                      aria-expanded={expanded}
                      aria-controls={editorId}
                      aria-label={`${t('selectRole')}: ${row.toolName}`}
                      title={routeText(row)}
                      disabled={disabled}
                      onClick={() => onOpen(row)}
                    >
                      <span className="dsh-rg-roleNameRow">
                        <span className="dsh-rg-roleName">{row.toolName}</span>
                        {rowTags(row, gaps).map((tag) => tag.chip
                          ? <Chip key={tag.key}>{t(tag.key)}</Chip>
                          : <StatusPill key={tag.key} tone={tag.tone}>{t(tag.key)}</StatusPill>)}
                      </span>
                      <span className="dsh-rg-modelText">{row.model}</span>
                      {fallbacks > 0
                        ? <span className="dsh-rg-fallbackShort">{t('fallbacksShort')} {fallbacks}</span>
                        : <span className="dsh-rg-fallbackShort" />}
                      <span className="dsh-rg-rowChevron" aria-hidden="true">{expanded ? '⌄' : '›'}</span>
                    </button>
                    {expanded ? renderEditor(row, editorId) : null}
                  </div>
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
  )
}
