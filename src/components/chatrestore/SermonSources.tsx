/**
 * The sermons from the member's own church that an answer drew on.
 *
 * The counterpart to WebSources, and it exists for the same reason: an answer
 * that rests on someone else's words should say whose they were. Attribution
 * used to live only inside the model's prose, where nothing checked it and
 * nothing displayed it -- so a member could not tell their pastor's teaching
 * from the assistant's own wording, and a misattribution had nothing standing
 * in its way.
 *
 * A label reaching this component has been narrowed to this turn's retrieval
 * twice: the enum in covenantResponseSchemaFor, then the verifier's exact
 * match in src/lib/scripture/verify.ts. So it is rendered as given.
 *
 * Plain text, not links. There is no member-facing page for a sermon yet, and
 * a label is enough for someone to ask their church for the recording.
 */
export function SermonSources({
  sources,
  tone = 'light',
}: {
  sources?: string[] | null
  tone?: 'light' | 'dark'
}) {
  // A stored turn is data by the time it is read back, so the shape is checked
  // rather than trusted -- the same reason WebSources re-checks its URLs.
  const safe = (sources ?? []).filter((s) => typeof s === 'string' && s.trim().length > 0)
  if (safe.length === 0) return null

  const heading = tone === 'dark' ? 'text-[#8f8f8f]' : 'text-slate-500'
  const body = tone === 'dark' ? 'text-[#b4b4b4]' : 'text-slate-700'

  return (
    <div className="mt-3 border-t border-current/10 pt-3" data-testid="sermon-sources">
      <p className={`text-xs font-medium ${heading}`}>From your church&rsquo;s preaching</p>
      <ul className={`mt-1.5 space-y-1 text-sm ${body}`}>
        {safe.map((label) => (
          <li key={label}>{label}</li>
        ))}
      </ul>
    </div>
  )
}
