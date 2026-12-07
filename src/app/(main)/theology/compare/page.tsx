/**
 * The study desk.
 *
 * Server-rendered with the curated subjects already resolved at the viewer's
 * scope, so the first thing on the page is the strong path -- a question with
 * checked positions behind it -- rather than an empty search box.
 *
 * Open to signed-out readers, who see the PUBLIC corpus. The scope resolver
 * decides that, not this page.
 */
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { listQuestions } from '@/lib/theology/questions'
import { anonymousViewer, viewerForEmail } from '@/lib/theology/viewer'
import { ComparisonSearch } from '@/components/theology/ComparisonSearch'

export const metadata = {
  title: 'Compare the sources | MyVow',
  description:
    'A research brief on a biblical subject: the passages, the positions people actually hold, who holds them, and what they argue from.',
}
export const dynamic = 'force-dynamic'

export default async function TheologyComparePage() {
  const session = await getServerSession(authOptions)
  const viewer = session?.user?.email
    ? await viewerForEmail(session.user.email)
    : anonymousViewer()

  const questions = await listQuestions(viewer.scope)

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <header>
        <h1 className="font-serif text-3xl text-slate-900">Compare the sources</h1>
        <p className="mt-3 text-slate-600">
          Ask about a difficult biblical subject and get the passages, the positions serious people
          hold, who holds them, and what each argues from. It will not tell you which position is
          right. Learning to weigh them is the point.
        </p>
        {viewer.scope.ownMaterialOnly ? (
          <p className="mt-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
            Your church has set research to its own material, so briefs here draw only on your
            congregation&rsquo;s own sources.
          </p>
        ) : null}
      </header>

      <div className="mt-8">
        <ComparisonSearch questions={questions} />
      </div>
    </div>
  )
}
