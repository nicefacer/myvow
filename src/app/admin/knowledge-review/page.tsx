/**
 * The submission review queue.
 *
 * Documents wait here before anything derived from them can be indexed. The
 * gate itself is a database trigger (20261123120000), so this page decides
 * nothing by rendering -- it is where a person records a decision the
 * database then enforces.
 *
 * What the page must say, and says below where a reviewer cannot miss it:
 * approval records a judgement that a submission looked proper. It does not
 * verify that the uploader owned the material, and it transfers no
 * responsibility to MyVow. Nobody can tell from a PDF whether it was lawfully
 * obtained, and a queue that implied otherwise would be a false assurance
 * dressed as diligence.
 */
import { pendingReviewQueue } from '@/lib/knowledge/submission-review'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { KnowledgeReviewDecision } from '@/components/admin/KnowledgeReviewDecision'

export const metadata = { title: 'Knowledge: Submission Review | MyVow Admin' }
export const dynamic = 'force-dynamic'

const OWNER_KIND_LABEL: Record<string, string> = {
  CHURCH: 'Church',
  INSTITUTION: 'Institution',
  INDIVIDUAL: 'Individual',
}

function when(value: Date | null): string {
  return value ? value.toISOString().slice(0, 16).replace('T', ' ') : 'Not recorded'
}

export default async function KnowledgeReviewPage() {
  // Access: the layout.tsx beside this file holds this page's access check
  // (requireAdminPage), so it covers any route added beneath this path too.
  const queue = await pendingReviewQueue({ max: 100 })

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Submission review</h1>
        <p className="mt-1 text-sm text-slate-600">
          Nothing here is searchable yet. A document is indexed only once it is approved and its
          rights grant permits AI processing.
        </p>
      </div>

      {/* The plain statement of what a decision here means. Deliberately above
          the queue rather than in a footnote: a reviewer reads it before they
          start clicking, not after. */}
      <Card className="border-amber-300 bg-amber-50">
        <CardHeader>
          <CardTitle className="text-base text-amber-900">What approving does and does not do</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-amber-900">
          <p>
            Approving records your judgement that this submission <em>looked proper</em>. It does
            not verify that the uploader owned the material, and it does not move responsibility
            for copyright from the uploader to MyVow.
          </p>
          <p>
            Nobody can tell from a file whether it was lawfully obtained. If something looks wrong
            -- a scanned book, a commercial study guide, a recording with no named speaker -- reject
            it and say why. The uploader reads your reason.
          </p>
        </CardContent>
      </Card>

      {queue.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-slate-500">
            Nothing is waiting for review.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {queue.map((doc) => (
            <Card key={doc.id}>
              <CardHeader>
                <CardTitle className="text-base">
                  {doc.title}
                  <span className="ml-2 text-xs font-normal text-slate-500">
                    {doc.kind} / {doc.sourceType}
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <dl className="grid grid-cols-2 gap-x-6 gap-y-2">
                  <div>
                    <dt className="text-xs uppercase tracking-wide text-slate-500">Library</dt>
                    <dd className="text-slate-800">
                      {doc.owner.displayName}{' '}
                      <span className="text-slate-500">
                        ({OWNER_KIND_LABEL[doc.owner.kind] ?? doc.owner.kind})
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase tracking-wide text-slate-500">Author</dt>
                    <dd className="text-slate-800">{doc.author ?? 'Not given'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase tracking-wide text-slate-500">Submitted</dt>
                    <dd className="text-slate-800">{when(doc.createdAt)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase tracking-wide text-slate-500">Rights holder</dt>
                    <dd className="text-slate-800">
                      {doc.rightsGrant?.rightsHolder ?? 'Not stated by the uploader'}
                    </dd>
                  </div>
                </dl>

                {/* The evidence the decision is being made against: exactly
                    what the uploader accepted, and when. */}
                {doc.rightsGrant ? (
                  <div className="rounded border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                    <p>
                      Terms version {doc.rightsGrant.termsVersion}, accepted{' '}
                      {when(doc.rightsGrant.agreedAt)} by {doc.rightsGrant.grantedByUserId}.
                    </p>
                    <p className="mt-1">
                      AI processing{' '}
                      {doc.rightsGrant.aiProcessingPermitted ? 'permitted' : 'NOT permitted'};
                      expiry {doc.rightsGrant.expiresAt ? when(doc.rightsGrant.expiresAt) : 'none'}.
                    </p>
                    {doc.rightsGrant.permittedUses ? (
                      <p className="mt-1">Permitted uses: {doc.rightsGrant.permittedUses}</p>
                    ) : null}
                  </div>
                ) : (
                  <p className="rounded border border-red-300 bg-red-50 p-3 text-xs text-red-800">
                    This document has no rights grant. It cannot be indexed whatever is decided
                    here; approving it will not make it searchable.
                  </p>
                )}

                <KnowledgeReviewDecision documentId={doc.id} />
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
