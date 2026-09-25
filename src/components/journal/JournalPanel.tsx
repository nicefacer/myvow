import { Lock, CalendarClock, Target } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { withRls } from '@/lib/rls'
import { JournalEntryForm } from '@/components/journal/JournalEntryForm'
import { TimelineTracker } from '@/components/journal/TimelineTracker'

/**
 * The private journal, rendered identically wherever it is mounted — the
 * public /journal route and each role dashboard all use this one component so
 * the feature never forks.
 *
 * `chrome` controls the outer padding: standalone pages supply their own
 * full-page background, dashboards are already inside a padded shell.
 *
 * `userId` is always the *viewing* user's own id (every caller passes
 * `requireUser()`'s own `user.id` -- see the six dashboard `journal/page.tsx`
 * callers), never someone else's, so `role` only matters for satisfying
 * withRls's signature; journal_entries has no staff/coach policy branch.
 */
export async function JournalPanel({
  userId,
  role = 'MEMBER',
  chrome = 'page',
}: {
  userId: string
  role?: string
  chrome?: 'page' | 'embedded'
}) {
  // journal_entries has FORCE ROW LEVEL SECURITY (Slice 7); read it through
  // the restricted app role rather than the elevated one, since this is
  // squarely the "one user's own private data" case withRls exists for.
  const [entries, events] = await Promise.all([
    withRls(userId, role, (tx) =>
      tx.journalEntry.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 10,
      })
    ),
    // marriage_events is not a Phase-1 RLS table; stays on the plain client.
    prisma.marriageEvent.findMany({
      where: { userId },
      orderBy: { eventDate: 'desc' },
      take: 15,
    }),
  ])

  const outer =
    chrome === 'page'
      ? 'min-h-screen bg-mv-mist-soft py-8 px-4 sm:px-6 lg:px-8'
      : ''
  const inner = chrome === 'page' ? 'max-w-6xl mx-auto space-y-8' : 'space-y-8'

  return (
    <div className={outer}>
      <div className={inner}>
        
        {/* Header Section */}
        <div className="bg-mv-plum text-mv-mist rounded-3xl p-8 sm:p-12 relative overflow-hidden shadow-lg border border-mv-rose/20">
          <div className="absolute top-0 right-0 w-64 h-64 bg-mv-rose/10 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20"></div>
          
          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Lock className="w-5 h-5 text-mv-rose" />
                <span className="text-sm uppercase tracking-widest text-mv-rose font-semibold">Private & Secure</span>
              </div>
              <h1 className="text-3xl sm:text-4xl font-serif font-bold text-mv-mist mb-4">Your Private Journal.</h1>
              <p className="text-mv-mist/80 max-w-xl text-lg leading-relaxed">
                A safe place to document your thoughts, track your progress, and log important milestones. This content is entirely private to you.
              </p>
            </div>
          </div>
        </div>

        <div className="grid lg:grid-cols-3 gap-8">
          
          {/* Main Content (Left & Center) */}
          <div className="lg:col-span-2 space-y-8">
            
            {/* New Entry Form */}
            <JournalEntryForm />

            {/* Past Entries */}
            <div className="space-y-6">
              <h3 className="font-serif font-bold text-xl text-mv-plum flex items-center gap-2">
                <CalendarClock className="w-5 h-5 text-mv-leaf" /> Past Entries
              </h3>
              
              {entries.length === 0 ? (
                <div className="text-center py-10 bg-white/50 rounded-3xl border border-mv-plum/5 border-dashed">
                  <p className="text-mv-ink/40 text-sm">Your journal is empty. Write your first entry above.</p>
                </div>
              ) : (
                entries.map(entry => (
                  <div key={entry.id} className="bg-white rounded-3xl p-6 border border-mv-plum/10 shadow-sm">
                    <div className="flex items-center justify-between mb-4">
                      <span className="text-sm font-semibold text-mv-ink/50 uppercase tracking-wider">
                        {new Date(entry.createdAt).toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                      </span>
                      {entry.mood && (
                        <span className="px-3 py-1 bg-mv-mist-soft text-mv-plum text-xs font-bold rounded-full border border-mv-plum/5">
                          Feeling {entry.mood}
                        </span>
                      )}
                    </div>
                    <p className="text-mv-ink/90 whitespace-pre-wrap leading-relaxed">{entry.content}</p>
                  </div>
                ))
              )}
            </div>

          </div>

          {/* Sidebar (Right) */}
          <div className="space-y-8">
            
            {/* Timeline Tracker */}
            <TimelineTracker events={events} />

            {/* Progress / Assignments Prompt */}
            <div className="bg-white rounded-3xl p-6 shadow-sm border border-mv-plum/10">
              <h3 className="text-lg font-serif font-bold text-mv-plum mb-4 flex items-center gap-2">
                <Target className="w-5 h-5 text-mv-rose" /> Weekly Check-In
              </h3>
              <p className="text-sm text-mv-ink/70 mb-4">
                Regularly assessing your emotional stability and boundary consistency helps AI tailor your restoration pathway.
              </p>
              <button className="w-full py-2.5 bg-mv-mist-soft text-mv-plum text-sm font-bold rounded-xl border border-mv-plum/10 hover:bg-mv-mist transition-colors">
                Start Progress Check-In
              </button>
            </div>

          </div>
        </div>
      </div>
    </div>
  )
}
