import type { Metadata } from 'next'
import { Download, FileText, ListChecks, PlusCircle } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { PLANNED_WORK, plannedWorkSize, type PlannedWorkStatus } from '@/lib/to-do-next'

/**
 * The shelf for work that is written down but not yet decided or built.
 *
 * Plans like these otherwise live in someone's downloads folder, and the next
 * person to need one asks in chat for a copy. Here each one has a card that
 * says what it is, what it would commit us to and what the next step with it
 * is -- so a reader can tell whether they are opening a decision or a
 * reference before they spend an afternoon in it -- and a download that only
 * an administrator can fetch.
 *
 * Inside /admin deliberately: these are internal drafts with proposed prices,
 * claims not yet audited against the code, and the content plan. The documents
 * themselves sit in docs/to-do-next/ rather than public/, and are served by
 * /api/admin/to-do-next/[slug].
 *
 * To add one: drop the file in docs/to-do-next/ and add a row to
 * src/lib/to-do-next.ts. Nothing here needs editing.
 */
export const metadata: Metadata = {
  title: 'To Do NEXT | Admin | MyVow',
  description: 'The planning documents behind what MyVow builds next, with what each one decides.',
}

// Reads the files for their size, so it must not be prerendered at build time.
export const dynamic = 'force-dynamic'

const STATUS_LABEL: Record<PlannedWorkStatus, { label: string; variant: 'secondary' | 'warning' | 'outline' }> = {
  RESEARCH: { label: 'Research', variant: 'secondary' },
  PROPOSAL: { label: 'Proposal — not approved', variant: 'warning' },
  DRAFT: { label: 'Working draft', variant: 'outline' },
}

export default async function ToDoNextPage() {
  const docs = await Promise.all(
    PLANNED_WORK.map(async (doc) => ({ doc, size: await plannedWorkSize(doc) }))
  )

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div className="border-b pb-5">
        <h1 className="text-3xl font-bold tracking-tight text-gray-900">To Do NEXT</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-gray-500">
          Everything MyVow has planned on paper but not yet decided or built. Each card says what
          the document is, what it would commit us to and the first thing to do with it, so nothing
          here has to be opened to be understood. Nothing on this page is approved by virtue of
          being here.
        </p>
      </div>

      <div className="space-y-6">
        {docs.map(({ doc, size }) => {
          const status = STATUS_LABEL[doc.status]
          return (
            <Card key={doc.slug} className="overflow-hidden">
              <CardHeader className="gap-3 border-b bg-gray-50/70 pb-5">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-xs font-semibold uppercase tracking-[0.18em] text-rose-700">
                    {doc.kicker}
                  </span>
                  <Badge variant={status.variant}>{status.label}</Badge>
                </div>
                <h2 className="text-2xl font-semibold leading-tight tracking-tight text-gray-900">
                  {doc.title}
                </h2>
                <p className="text-sm leading-relaxed text-gray-600">{doc.summary}</p>
              </CardHeader>

              <CardContent className="space-y-6 pt-6">
                <div className="grid gap-5 sm:grid-cols-2">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                      What it decides
                    </p>
                    <p className="mt-2 text-sm leading-relaxed text-gray-700">{doc.decides}</p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                      First thing to do with it
                    </p>
                    <p className="mt-2 text-sm leading-relaxed text-gray-700">{doc.nextStep}</p>
                  </div>
                </div>

                <div className="rounded-lg border bg-gray-50 p-4">
                  <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-gray-500">
                    <ListChecks className="h-3.5 w-3.5" />
                    What is inside
                  </p>
                  <ul className="mt-3 space-y-1.5 text-sm leading-relaxed text-gray-700">
                    {doc.contents.map((item) => (
                      <li key={item} className="flex gap-2">
                        <span aria-hidden className="mt-2 h-1 w-1 shrink-0 rounded-full bg-gray-400" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-5">
                  <p className="flex items-center gap-2 text-xs text-gray-500">
                    <FileText className="h-3.5 w-3.5" />
                    <span>
                      Markdown &middot; dated {doc.dated}
                      {size ? ` · ${size.kilobytes} KB · ~${size.words.toLocaleString()} words` : ''}
                    </span>
                  </p>
                  {size ? (
                    <a
                      href={`/api/admin/to-do-next/${doc.slug}`}
                      download={doc.downloadName}
                      className="inline-flex items-center gap-2 rounded-lg bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-gray-800"
                    >
                      <Download className="h-4 w-4" />
                      Download
                    </a>
                  ) : (
                    // The register names it, the file is not on this deployment.
                    // Saying so beats a download that returns a 404 body.
                    <span className="rounded-lg border border-dashed px-4 py-2.5 text-sm text-gray-500">
                      File not available on this deployment
                    </span>
                  )}
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>

      <Card className="border-dashed bg-gray-50/60">
        <CardContent className="flex gap-4 p-6">
          <PlusCircle className="mt-0.5 h-5 w-5 shrink-0 text-gray-500" />
          <div className="space-y-2 text-sm leading-relaxed text-gray-600">
            <p className="font-semibold text-gray-900">Adding the next one</p>
            <p>
              Put the file in <code className="rounded bg-gray-200 px-1 py-0.5 text-xs">docs/to-do-next/</code>{' '}
              and add a row to{' '}
              <code className="rounded bg-gray-200 px-1 py-0.5 text-xs">src/lib/to-do-next.ts</code>{' '}
              with its title, what it decides and the next step. The card and the download appear
              from that row; this page needs no editing.
            </p>
            <p>
              Keep the files out of{' '}
              <code className="rounded bg-gray-200 px-1 py-0.5 text-xs">public/</code> &mdash; anything
              there is fetchable by anyone who guesses the URL, and these are internal drafts.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
