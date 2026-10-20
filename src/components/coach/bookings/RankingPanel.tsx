import { coachOwnRanking } from '@/lib/coach-ranking-signals'
import { RANKING_WEIGHTS } from '@/lib/coach-ranking'

/**
 * My Bookings: "Your marketplace ranking" (Slice 24). Shows the coach her own
 * score, each factor behind it and what would raise it -- her numbers only,
 * never another coach's. Factors without enough data yet are labelled so,
 * not shown as a weakness. Paid boosts are explained as separate: they lift a
 * listing to the top of one placement for a while and do not change the score.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
const FACTOR: Record<keyof typeof RANKING_WEIGHTS, { label: string; tip: string }> = {
  rating: { label: 'Client ratings', tip: 'Deliver well and invite clients to leave a review after a session.' },
  response: { label: 'Reply speed', tip: 'Answer new messages within the hour where you can.' },
  activity: { label: 'Recent activity', tip: 'Sign in regularly; being online shows clients you are reachable.' },
  engagement: { label: 'Search clicks', tip: 'A clear photo, title and starting rate make visitors click through.' },
  refunds: {
    label: 'Refunds',
    tip: 'How much of your finished work came back as a refund. A low rate helps your placement. Below ten finished jobs it is not scored at all, because one refund out of three says more about the arithmetic than about you.',
  },
  completed: { label: 'Completed work', tip: 'Finished sessions and accepted service orders count here.' },
}

export async function RankingPanel({ profileId }: { profileId: string }) {
  const ranking = await coachOwnRanking(profileId)

  return (
    <section aria-labelledby="ranking-heading" className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
      <div>
        <h2 id="ranking-heading" className="font-semibold text-slate-900">
          Your marketplace ranking
        </h2>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          Meet your coach orders coaches by a score built from five things you control. Paid boosts are separate:
          they lift you to the top of one placement for a while and never change this score.
        </p>
      </div>

      {!ranking ? (
        <p className="rounded-xl border border-dashed border-slate-200 px-4 py-3 text-sm text-slate-500">
          Publish your storefront to be ranked. Unpublished storefronts do not appear in the marketplace.
        </p>
      ) : (
        <>
          <p className="text-sm text-slate-700">
            Score <span className="font-semibold tabular-nums">{Math.round(ranking.score * 100)}</span> of 100 &middot;
            position <span className="font-semibold tabular-nums">{ranking.position}</span> of {ranking.of} published
            coaches (before boosts)
          </p>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {(Object.keys(RANKING_WEIGHTS) as (keyof typeof RANKING_WEIGHTS)[]).map((key) => {
              const thin = ranking.thin.includes(key)
              const value = ranking.parts[key]
              return (
                <li key={key} className="rounded-xl border border-slate-200 px-3 py-2.5">
                  <p className="text-xs text-slate-500">
                    {FACTOR[key].label} &middot; {Math.round(RANKING_WEIGHTS[key] * 100)}%
                  </p>
                  <div className="mt-1.5 h-1.5 rounded-full bg-slate-100" aria-hidden="true">
                    <div
                      className={`h-1.5 rounded-full ${thin ? 'bg-slate-300' : 'bg-mv-plum'}`}
                      style={{ width: `${Math.round(value * 100)}%` }}
                    />
                  </div>
                  <p className="mt-1.5 text-xs text-slate-500">
                    {thin ? 'Not enough data yet: counted as average.' : value < 0.6 ? FACTOR[key].tip : 'Strong.'}
                  </p>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </section>
  )
}
