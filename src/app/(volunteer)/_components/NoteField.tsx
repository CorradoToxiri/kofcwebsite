// The optional free-text box for the organizers: the note on the sign-up
// form and the manage page's Change form, and the message in the manage
// page's cancel confirmation. Up to 1,000 characters.
export const NOTE_MAX = 1000

export default function NoteField({
  label = 'Note or question for the organizers',
  help = 'Only the organizers see this.',
  value,
  onChange,
  disabled,
}: {
  label?: string
  help?: string
  value: string
  onChange: (v: string) => void
  disabled?: boolean
}) {
  return (
    <label className="vsu-field">
      <span className="vsu-label">{label} <span className="vsu-opt">(optional)</span></span>
      <textarea
        className="vsu-input vsu-textarea" rows={3} value={value}
        onChange={(e) => onChange(e.target.value)} maxLength={NOTE_MAX} disabled={disabled}
      />
      <span className="vsu-help">{help}</span>
    </label>
  )
}
