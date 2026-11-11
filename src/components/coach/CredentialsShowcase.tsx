import { Award, BadgeCheck, FileText } from 'lucide-react'

interface ShowcaseCredential {
  id: string
  kind: 'CERTIFICATION' | 'AWARD'
  title: string
  issuer: string | null
  issuedOn: Date | null
  verified: boolean
  mediaObjectId: string | null
}

/** Public "Credentials & Awards" section on a coach's store page. */
export function CredentialsShowcase({
  credentials,
  heading = 'Credentials & Awards',
  body,
}: {
  credentials: ShowcaseCredential[]
  /** The coach's own heading for this section, when she wrote one. */
  heading?: string
  body?: string
}) {
  return (
    <section className="rounded-2xl border border-mv-plum/10 bg-white p-6 sm:p-7">
      <h2 className="font-serif text-xl font-semibold text-mv-plum mb-5">{heading}</h2>
      {body && (
        <p className="text-mv-ink/75 leading-relaxed whitespace-pre-line mb-5">{body}</p>
      )}
      <ul className="space-y-4">
        {credentials.map((c) => (
          <li key={c.id} className="flex items-start gap-3">
            <div className="mt-0.5 text-mv-rose-ink">
              {c.kind === 'AWARD' ? <Award className="w-5 h-5" /> : <BadgeCheck className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-medium text-mv-plum">{c.title}</span>
                {c.verified ? (
                  <span className="text-[11px] font-bold uppercase text-mv-leaf bg-mv-leaf/10 px-2 py-0.5 rounded">
                    Verified
                  </span>
                ) : (
                  <span className="text-[11px] font-bold uppercase text-mv-ink/65 bg-mv-mist px-2 py-0.5 rounded">
                    Self-reported
                  </span>
                )}
              </div>
              <p className="text-xs text-mv-ink/65 mt-0.5">
                {[c.issuer, c.issuedOn ? new Date(c.issuedOn).getFullYear() : null].filter(Boolean).join(' · ')}
              </p>
              {c.mediaObjectId && (
                <a
                  href={`/api/media/objects/${c.mediaObjectId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-mv-plum/80 hover:text-mv-plum mt-1"
                >
                  <FileText className="w-3.5 h-3.5" /> View proof
                </a>
              )}
            </div>
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-mv-ink/65 mt-5">
        Credentials are provided by the coach. &ldquo;Verified&rdquo; means MyVow has checked the
        supporting document.
      </p>
    </section>
  )
}
