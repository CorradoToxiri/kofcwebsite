// One labelled text input: "(optional)" / "(required) *", a help line, and
// its error message underneath (linked with aria-describedby). Shared by the
// sign-up form and the manage page.
export default function TextField({ id, label, required, help, error, value, onChange, inputProps }: {
  id: string
  label: string
  required: boolean
  help?: string
  error?: string
  value: string
  onChange: (v: string) => void
  inputProps: React.InputHTMLAttributes<HTMLInputElement>
}) {
  const describedBy = [help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(' ') || undefined
  return (
    <div className="vsu-field">
      <label className="vsu-label" htmlFor={id}>
        {label}{' '}
        {required ? (
          <span className="vsu-req">(required)<span className="vsu-star" aria-hidden="true"> *</span></span>
        ) : (
          <span className="vsu-opt">(optional)</span>
        )}
      </label>
      <input
        {...inputProps}
        id={id}
        className={`vsu-input${error ? ' vsu-input-bad' : ''}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        aria-required={required || undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
      />
      {help && <span id={`${id}-help`} className="vsu-help">{help}</span>}
      {error && <span id={`${id}-error`} className="vsu-field-error">{error}</span>}
    </div>
  )
}
