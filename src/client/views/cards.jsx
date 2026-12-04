// Presentational provider groups and role cards. Navigation is delegated to onOpen.

import { fallbackCount, providerGroups, routeText, rowTags } from '../bindings.js'
import { Avatar, Chip, GroupHead, StatusPill, providerTone } from '../ui.jsx'

export function RoleCards({ rows, t, gaps = [], onOpen, disabled = false }) {
  const groups = providerGroups(rows)
  return (
    <div className="dsh-rg-roleCards" role="group" aria-label={t('roleCardsAria')}>
      {groups.map((group) => {
        const groupGap = group.provider !== '' && gaps.some((gap) => gap.provider === group.provider)
        const tone = providerTone(group.provider)
        return (
          <section
            className={`dsh-rg-providerGroup dsh-rg-provider-${tone}`}
            data-provider-group={group.provider}
            data-provider-tone={tone}
            key={`group:${group.provider}`}
          >
            <GroupHead
              label={group.provider || t('unconfiguredGroup')}
              count={group.rows.length}
              countUnit={t('roleUnit')}
              gap={groupGap}
            />
            <div className="dsh-rg-cardGrid">
              {group.rows.map((row) => {
                const fallbacks = fallbackCount(row)
                const model = row.model || '—'
                const tags = rowTags(row, gaps)
                // The accessible name must also read out the visible status tags (custom / modified /
                // needs-fix / out-of-catalog), otherwise screen-reader users miss the save-blocking
                // "needs fix". Keep toolName+model to satisfy the existing assertion.
                const tagText = tags.map((tag) => t(tag.key)).join(', ')
                const cardLabel = `${t('selectRole')}: ${row.toolName}, ${routeText(row)}${tagText ? `, ${tagText}` : ''}`
                return (
                  <button
                    type="button"
                    className="dsh-rg-roleCard"
                    data-role-card={row.toolName}
                    data-tool-name={row.toolName}
                    aria-label={cardLabel}
                    title={routeText(row)}
                    disabled={disabled}
                    onClick={() => onOpen(row)}
                    key={row.toolName}
                  >
                    <span className="dsh-rg-roleCardTop">
                      <Avatar name={row.toolName} provider={row.provider} />
                      <span className="dsh-rg-roleNameRow">
                        <span className="dsh-rg-roleName">{row.toolName}</span>
                        {tags.map((tag) => tag.chip
                          ? <Chip key={tag.key}>{t(tag.key)}</Chip>
                          : <StatusPill key={tag.key} tone={tag.tone}>{t(tag.key)}</StatusPill>)}
                      </span>
                      <span className="dsh-rg-rowChevron" aria-hidden="true">›</span>
                    </span>
                    <span className="dsh-rg-roleCardMeta">
                      <Chip className="dsh-rg-modelChip">{model}</Chip>
                      <span className="dsh-rg-fallbackShort">
                        {fallbacks > 0 ? `${t('fallbacksShort')} ${fallbacks}` : ''}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
  )
}
