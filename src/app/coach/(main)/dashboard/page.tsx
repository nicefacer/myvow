import { Flame, Star, Shield, PlayCircle, CheckCircle2, MessageCircle, Map, Lock, Award } from 'lucide-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { MoodJournal } from '@/components/coach/MoodJournal'
import { GamificationWidget } from '@/components/coach/GamificationWidget'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { withRls } from '@/lib/rls'
import { requireCoachProfile } from '@/lib/coach-profile'

export const dynamic = 'force-dynamic'

export default async function CoachDashboard() {
  const coachUser = await requireCoachProfile()

  const session = await getServerSession(authOptions)
  const userId = (session?.user as any)?.id as string | undefined

  // Real case profile written by the ChatRestore chat pipeline. This is the
  // coach's OWN case (a coach can also seek personal help, framed
  // PERSONAL_SUPPORT -- see AiConversation.contextClass), never a client's,
  // so it reads through the restricted app role as the owner (Slice 7 RLS).
  const profile = userId
    ? await withRls(userId, 'COACH', (tx) => tx.covenantCaseProfile.findUnique({ where: { userId } }))
    : null

  // The active restoration plan supplies the pathway timeline.
  const plan = profile
    ? await prisma.restorationPlan.findFirst({
        where: { caseProfileId: profile.id, status: 'ACTIVE' },
        orderBy: { createdAt: 'desc' },
        include: { days: { orderBy: { dayNumber: 'asc' } } },
      })
    : null

  const currentPathwayName = plan?.pathway ?? profile?.activePathway ?? 'No active pathway'

  // The first incomplete, unskipped day is the one to work on now.
  const currentDayNumber =
    plan?.days.find((day) => !day.completedAt && !day.skippedAt)?.dayNumber ?? null

  const pathwayModules = (plan?.days ?? []).map((day) => ({
    id: day.id,
    title: day.emotionalFocus,
    duration: day.scriptureReference,
    type: `Day ${day.dayNumber}`,
    completed: Boolean(day.completedAt),
    current: day.dayNumber === currentDayNumber,
    locked: currentDayNumber !== null && day.dayNumber > currentDayNumber,
  }))

  // Badges the user has actually earned.
  const earnedBadges = userId
    ? await prisma.userBadge.findMany({
        where: { userId },
        orderBy: { awardedAt: 'desc' },
        take: 6,
        include: { badge: true },
      })
    : []

  return (
    <div className="min-h-screen bg-slate-50 py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-8">
        
        {/* Header Section */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-serif font-bold text-slate-900">
              Welcome back{coachUser.firstName ? `, ${coachUser.firstName}` : ''}
            </h1>
            <p className="text-slate-500">Continue your journey of restoration today.</p>
          </div>
          
          {/* Stats / Gamification */}
          <GamificationWidget 
            xp={coachUser.xp}
            streak={coachUser.currentStreak}
            longestStreak={coachUser.longestStreak}
            stage={coachUser.currentStage ?? 'Getting started'}
          />
        </div>

        <div className="grid md:grid-cols-3 gap-8">
          {/* Left Column: Learning Path */}
          <div className="md:col-span-2 space-y-6">
              {/* Case Profile (ChatRestore) */}
              {profile && (
                <div className="bg-white rounded-3xl p-6 sm:p-8 shadow-sm border border-slate-100 mb-6">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                      <Shield className="w-5 h-5 text-plum-800" />
                      Your Case Status
                    </h2>
                    {/* The grade the assistant gave this member's last turn,
                        now that chat/route.ts actually persists it. It read
                        "EVALUATING" for every member forever, because nothing
                        wrote the column -- a status that implies work in
                        progress and so gives a member no reason to ask why it
                        never finishes. An old case, graded before that writer
                        landed, says plainly that it has not been assessed. */}
                    <Badge className={riskBadgeClass(profile.riskLevel)}>
                      {profile.riskLevel?.toUpperCase() || 'NOT YET ASSESSED'}
                    </Badge>
                  </div>
                  {/* Rendered only when there is something to render. This was
                      an unconditional <p> around a column nothing writes: a
                      permanently empty paragraph holding open its own margin. */}
                  {profile.crisisClassification && (
                    <p className="text-slate-600 mb-4">{profile.crisisClassification}</p>
                  )}

                  {profile.knownFacts && JSON.parse(profile.knownFacts).length > 0 && (
                    <div className="bg-slate-50 p-4 rounded-xl text-sm border border-slate-100">
                      <p className="font-semibold text-slate-700 mb-2">Confirmed Facts:</p>
                      <ul className="list-disc pl-5 space-y-1 text-slate-600">
                        {JSON.parse(profile.knownFacts).map((fact: string, i: number) => (
                          <li key={i}>{fact}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              <div className="bg-white rounded-3xl p-6 sm:p-8 shadow-sm border border-slate-100 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-blue-50 rounded-full blur-3xl -mr-10 -mt-10 pointer-events-none"></div>
                
                <div className="flex items-center justify-between mb-8">
                  <h2 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
                    <Map className="w-6 h-6 text-blue-600" />
                    {currentPathwayName}
                  </h2>
                  <Badge>{currentDayNumber ? `Day ${currentDayNumber} of 7` : 'Not started'}</Badge>
                </div>

              {/* Path Timeline */}
              {pathwayModules.length === 0 ? (
                <div className="text-center py-10 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                  <p className="text-slate-500 text-sm mb-4">
                    You do not have an active restoration plan yet.
                  </p>
                  <Link href="/chatrestore/chat">
                    <Button className="bg-mv-plum hover:bg-mv-plum-soft text-white">
                      Talk to ChatRestore to build one
                    </Button>
                  </Link>
                </div>
              ) : (
              <div className="space-y-4">
                {pathwayModules.map((mod: any, index: number) => (
                  <div key={mod.id} className="relative flex items-start gap-4">
                    {/* Line connector */}
                    {index !== pathwayModules.length - 1 && (
                      <div className={`absolute left-5 top-10 bottom-[-16px] w-0.5 ${mod.completed ? 'bg-blue-600' : 'bg-slate-200'}`}></div>
                    )}
                    
                    {/* Node */}
                    <div className="relative z-10 shrink-0">
                      {mod.completed ? (
                        <div className="w-10 h-10 rounded-full bg-blue-600 text-white flex items-center justify-center shadow-md">
                          <CheckCircle2 className="w-5 h-5" />
                        </div>
                      ) : mod.current ? (
                        <div className="w-10 h-10 rounded-full bg-blue-100 text-blue-600 border-2 border-blue-600 flex items-center justify-center shadow-md">
                          <PlayCircle className="w-5 h-5" />
                        </div>
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center border border-slate-200">
                          <Lock className="w-4 h-4" />
                        </div>
                      )}
                    </div>

                    {/* Content */}
                    <div className={`flex-1 bg-slate-50 border rounded-2xl p-4 transition-all ${
                      mod.current ? 'border-blue-200 shadow-sm ring-1 ring-blue-100' : 'border-slate-100'
                    } ${mod.locked ? 'opacity-60' : ''}`}>
                      <div className="flex justify-between items-start">
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">{mod.type}</p>
                          <h3 className={`font-bold ${mod.current ? 'text-blue-900' : 'text-slate-800'}`}>{mod.title}</h3>
                        </div>
                        <span className="text-xs font-medium text-slate-500 bg-white px-2 py-1 rounded-lg border border-slate-100">{mod.duration}</span>
                      </div>
                      
                      {mod.current && (
                        <Link href="/chatrestore/plan">
                          <Button className="mt-4 w-full bg-blue-600 hover:bg-blue-700 shadow-sm">
                            Open today&apos;s day
                          </Button>
                        </Link>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              )}
            </div>
          </div>

          {/* Right Column: AI Coach & Daily Actions */}
          <div className="space-y-6">
            
            {/* AI Coach Card */}
            <div className="bg-gradient-to-br from-blue-600 to-plum-900 rounded-3xl p-6 text-white shadow-md relative overflow-hidden">
              <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 rounded-full blur-2xl pointer-events-none"></div>
              <h3 className="text-xl font-bold mb-2 flex items-center gap-2">
                <MessageCircle className="w-5 h-5" />
                ChatRestore Coach
              </h3>
              <p className="text-blue-100 text-sm mb-6 leading-relaxed">
                Need immediate guidance or someone to pray with? ChatRestore is available 24/7 to listen.
              </p>
              <Link href="/chatrestore/chat">
                <Button variant="secondary" className="w-full font-bold text-blue-700 bg-white hover:bg-slate-50">
                  Open Chat
                </Button>
              </Link>
            </div>

            {/* Daily Check-in */}
            <MoodJournal />

            {/* Achievements */}
            <div className="bg-white rounded-3xl p-6 shadow-sm border border-slate-100">
              <h3 className="text-lg font-bold text-slate-900 mb-4 flex items-center gap-2">
                <Award className="w-5 h-5 text-rose-400" />
                Recent Badges
              </h3>
              {earnedBadges.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No badges yet — they arrive as you keep showing up.
                </p>
              ) : (
                <div className="flex flex-wrap gap-3">
                  {earnedBadges.map((earned) => (
                    <div
                      key={earned.id}
                      className="w-12 h-12 bg-mv-mist rounded-full border-2 border-mv-rose flex items-center justify-center text-xl shadow-sm"
                      title={earned.badge.name}
                    >
                      {earned.badge.icon ?? '🏅'}
                    </div>
                  ))}
                </div>
              )}
            </div>

          </div>
        </div>
      </div>
    </div>
  )
}

function Badge({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span
      className={`inline-block px-3 py-1 rounded-full text-xs font-bold tracking-wide border ${
        className ?? 'bg-slate-100 text-slate-600 border-slate-200'
      }`}
    >
      {children}
    </span>
  )
}

/**
 * The colour of a member's own case badge.
 *
 * Only the top of the scale is coloured. This is the member's own dashboard,
 * not a triage screen -- "moderate" in red would tell a woman already in
 * distress that her marriage is an emergency, and an ungraded case in red
 * would say it about a case nobody has read. The neutral default doubles as
 * the honest rendering of an absent grade.
 */
function riskBadgeClass(riskLevel: string | null): string | undefined {
  switch (riskLevel?.toLowerCase()) {
    case 'urgent':
      return 'bg-red-100 text-red-800 border-red-200'
    case 'high':
      return 'bg-orange-100 text-orange-800 border-orange-200'
    default:
      return undefined
  }
}
