// Small presentational primitives for the settings panel. State and drafts stay in the card/controller.

export function providerTone(provider) {
  const id = String(provider ?? '').toLowerCase()
  if (id.startsWith('qwen')) return 'qwen'
  if (id.startsWith('kimi')) return 'kimi'
  if (id.startsWith('deepseek')) return 'deepseek'
  return 'neutral'
}

export function Avatar({ name, provider, size = 'card' }) {
  const initial = String(name ?? '').trim().charAt(0).toUpperCase() || '?'
  return (
    <span className={`dsh-rg-avatar dsh-rg-avatar-${size} dsh-rg-provider-${providerTone(provider)}`} aria-hidden="true">
      {initial}
    </span>
  )
}

export function Chip({ children, className = '' }) {
  return <span className={`dsh-rg-chip${className ? ` ${className}` : ''}`}>{children}</span>
}

export function StatusPill({ children, tone = 'neutral', className = '' }) {
  return (
    <span className={`dsh-rg-statusPill dsh-rg-status-${tone}${className ? ` ${className}` : ''}`}>
      <span className="dsh-rg-statusDot" aria-hidden="true" />
      <span>{children}</span>
    </span>
  )
}

export function Field({ id, label, field, help, helpId, error, className = '', children }) {
  return (
    <div className={`dsh-rg-field${className ? ` ${className}` : ''}`} data-field={field}>
      <label htmlFor={id}>{label}</label>
      {children}
      {help ? <span className="dsh-rg-help" id={helpId}>{help}</span> : null}
      {error}
    </div>
  )
}

export function SelectField({ id, label, field, help, helpId, error, className = '', children, ...controlProps }) {
  return (
    <Field id={id} label={label} field={field} help={help} helpId={helpId} error={error}>
      <span className="dsh-rg-selectWrap">
        <select id={id} className={className} {...controlProps}>{children}</select>
        <svg className="dsh-rg-selectChevron" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <path d="m3.5 6 4.5 4.5L12.5 6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    </Field>
  )
}

export function TextAreaField({ id, label, field, help, helpId, error, className = '', ...controlProps }) {
  return (
    <Field id={id} label={label} field={field} help={help} helpId={helpId} error={error}>
      <textarea id={id} className={className} {...controlProps} />
    </Field>
  )
}

export function LinkButton({ children, className = '', ...buttonProps }) {
  return (
    <button type="button" className={`dsh-rg-linkButton${className ? ` ${className}` : ''}`} {...buttonProps}>
      {children}
    </button>
  )
}

export function GroupHead({ label, count, countUnit, gap = false }) {
  return (
    <div className="dsh-rg-groupHead">
      <span className="dsh-rg-groupProvider">
        <span className={`dsh-rg-providerDot${gap ? ' dsh-rg-groupGap' : ''}`} aria-hidden="true" />
        {label}
      </span>
      <span className="dsh-rg-groupCount">{count} {countUnit}</span>
    </div>
  )
}
