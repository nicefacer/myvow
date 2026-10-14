import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { format } from 'date-fns'
import { hasCurrentBadge } from '@/lib/training/records'
import { credentialLabel, credentialWording } from '@/lib/training/credential'
import { resolveProfile, listCredentials } from '@/lib/coach-credentials/credentials'
import { CoachCredentials, type CredentialRow } from '@/components/coach/CoachCredentials'

export const metadata = { title: 'My Trainings | MyVow Coach' }
export const dynamic = 'force-dynamic'

export default async function TrainingPage() {
  const session = await getServerSession(authOptions)
  const user = session?.user?.email
    ? await prisma.user.findUnique({
        where: { email: session.user.email },
        select: { id: true },
      })
    : null
  const counselor = user
    ? await prisma.counselor.findUnique({ where: { userId: user.id }, select: { id: true } })
    : null

  const records = counselor
    ? await prisma.counselorTrainingRecord.findMany({
        where: { counselorId: counselor.id },
        orderBy: { completedAt: 'desc' },
        select: {
          id: true,
          completedAt: true,
          expiresAt: true,
          contactHoursAtCompletion: true,
          credentialLabelAtCompletion: true,
          course: { select: { title: true } },
        },
      })
    : []

  const available = await prisma.course.findMany({
    where: { isPublished: true, audience: 'PROVIDER' },
    orderBy: { title: 'asc' },
    select: {
      id: true,
      title: true,
      description: true,
      singlePriceCents: true,
      currency: true,
      contactHours: true,
      accreditingBody: true,
      accreditationProviderNumber: true,
    },
  })

  const profile = user ? await resolveProfile(user.id) : null
  const credentials = profile ? await listCredentials(profile.id) : []
  const credentialRows: CredentialRow[] = credentials.map((c) => ({
    id: c.id,
    kind: c.kind,
    title: c.title,
    issuer: c.issuer,
    issuedOn: c.issuedOn ? c.issuedOn.toISOString() : null,
    expiresOn: c.expiresOn ? c.expiresOn.toISOString() : null,
    referenceId: c.referenceId,
    description: c.description,
    verified: c.verified,
    isPublished: c.isPublished,
    mediaObjectId: c.mediaObjectId,
  }))

  const badgeCurrent = hasCurrentBadge(records, new Date())
  const now = new Date()

  return (
    <div className="p-6">
      <h1 className="font-serif text-2xl">My Trainings</h1>
      <p className="mt-2 max-w-2xl text-sm text-slate-600">
        Keep your practice current. Completed training shows as a badge on your public profile
        while it remains in date &mdash; your listing is never affected either way.
      </p>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">My certifications &amp; awards</CardTitle>
        </CardHeader>
        <CardContent>
          {profile ? (
            <CoachCredentials initial={credentialRows} profileId={profile.id} />
          ) : (
            <p className="text-sm text-slate-500">
              Certifications and awards belong to coaches. This page is empty because this
              account is staff or admin rather than an approved coach.
            </p>
          )}
        </CardContent>
      </Card>

      <Card className="mt-6 max-w-md">
        <CardHeader>
          <CardTitle className="text-base">Your badge</CardTitle>
        </CardHeader>
        <CardContent>
          <p className={badgeCurrent ? 'text-green-700' : 'text-slate-500'}>
            {badgeCurrent ? 'Current' : 'Not current'}
          </p>
          {!badgeCurrent && records.length > 0 && (
            <p className="mt-1 text-xs text-slate-500">
              Your last training has lapsed. Completing a course below restores the badge. Your
              listing and bookings are unaffected.
            </p>
          )}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Completed</CardTitle>
        </CardHeader>
        <CardContent>
          {records.length === 0 ? (
            <p className="text-sm text-slate-500">Nothing completed yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase text-slate-500">
                    <th className="py-2">Course</th>
                    <th>Completed</th>
                    <th>Expires</th>
                    <th>Hours</th>
                    <th>Credential</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((r) => (
                    <tr key={r.id} className="border-b">
                      <td className="py-2">{r.course.title}</td>
                      <td>{format(r.completedAt, 'd MMM yyyy')}</td>
                      <td className={r.expiresAt && r.expiresAt < now ? 'text-amber-700' : ''}>
                        {r.expiresAt ? format(r.expiresAt, 'd MMM yyyy') : 'Does not expire'}
                      </td>
                      <td>
                        {r.contactHoursAtCompletion ? Number(r.contactHoursAtCompletion) : '—'}
                      </td>
                      <td className="text-slate-600">
                        {/* The snapshot, not the live course. */}
                        {credentialWording(r.credentialLabelAtCompletion)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Available</CardTitle>
        </CardHeader>
        <CardContent>
          {available.length === 0 ? (
            <p className="text-sm text-slate-500">No training courses are published yet.</p>
          ) : (
            <ul className="space-y-4">
              {available.map((c) => {
                const label = credentialLabel(c)
                return (
                  <li key={c.id} className="border-b pb-4 last:border-0">
                    <p className="font-medium">{c.title}</p>
                    <p className="mt-1 text-sm text-slate-600">{c.description}</p>
                    <p className="mt-2 text-xs text-slate-500">
                      {c.currency} {(c.singlePriceCents / 100).toFixed(2)}
                      {c.contactHours ? ` · ${Number(c.contactHours)} contact hours` : ''} ·{' '}
                      {credentialWording(label)}
                    </p>
                  </li>
                )
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
