// Pure role-card projections. Keep this module JSX-free so node tests can import it directly.

/** Group rows by their configured provider; preserve row order and put empty providers last. */
export function providerGroups(rows) {
  const groups = new Map()
  for (const row of rows ?? []) {
    const provider = String(row.provider ?? '')
    if (!groups.has(provider)) groups.set(provider, { provider, rows: [] })
    groups.get(provider).rows.push(row)
  }
  return [...groups.values()].sort((left, right) => Number(left.provider === '') - Number(right.provider === ''))
}

/** Count distinct, fully configured (provider, model) pairs. */
export function distinctModels(rows) {
  const routes = new Set()
  for (const row of rows ?? []) {
    const provider = String(row.provider ?? '')
    const model = String(row.model ?? '')
    if (provider !== '' && model !== '') routes.add(`${provider}\u0000${model}`)
  }
  return routes.size
}

export function fallbackCount(row) {
  return Array.isArray(row?.fallbackModels) ? row.fallbackModels.length : 0
}

export function routeText(row) {
  return `${row?.provider ?? ''}/${row?.model ?? ''}`
}

/**
 * Only exceptions are tagged. Built-in/default rows stay quiet; all status colors are
 * represented by StatusPill dots while the text itself remains neutral.
 */
export function rowTags(row, gaps = []) {
  const gapProviders = new Set((gaps ?? []).map((gap) => typeof gap === 'string' ? gap : gap.provider))
  const tags = []
  if (row?.isCustom) tags.push({ key: 'customRole', tone: 'neutral', chip: true })
  if (row?.modified) tags.push({ key: 'modified', tone: 'warn', chip: false })
  if (gapProviders.has(row?.provider)) tags.push({ key: 'statusOutOfCatalog', tone: 'error', chip: false })
  if ((row?.invalidFields ?? []).length > 0) tags.push({ key: 'statusNeedsCorrect', tone: 'error', chip: false })
  return tags
}
