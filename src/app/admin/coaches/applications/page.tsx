import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { GraduationCap, Globe, Phone, Mail, BadgeCheck, ShieldCheck, Landmark } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { format } from 'date-fns'
import { ApplicationActions } from '@/components/admin/ApplicationActions'

export const metadata = {
  title: 'Coach Applications | MyVow',
}

export const dynamic = 'force-dynamic'

const STATUS_STYLE: Record<string, string> = {
  PENDING: 'bg-amber-100 text-amber-800',
  UNDER_REVIEW: 'bg-blue-100 text-blue-800',
  APPROVED: 'bg-emerald-100 text-emerald-800',
  REJECTED: 'bg-red-100 text-red-800',
}

export default async function CoachApplicationsPage() {
  const [applications, pending, underReview, approved, rejected] = await Promise.all([
    prisma.coachApplication.findMany({
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 100,
    }),
    prisma.coachApplication.count({ where: { status: 'PENDING' } }),
    prisma.coachApplication.count({ where: { status: 'UNDER_REVIEW' } }),
    prisma.coachApplication.count({ where: { status: 'APPROVED' } }),
    prisma.coachApplication.count({ where: { status: 'REJECTED' } }),
  ])

  const stats = [
    { label: 'Pending', value: pending },
    { label: 'Under review', value: underReview },
    { label: 'Approved', value: approved },
    { label: 'Rejected', value: rejected },
  ]

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <GraduationCap className="h-6 w-6" /> Coach Applications
        </h1>
        <p className="text-gray-500 text-sm mt-1">
          Review applications from /coach/apply. Approving grants the COACH role and notifies the
          applicant.
        </p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {stats.map((stat) => (
          <Card key={stat.label}>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">{stat.label}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{stat.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Applications</CardTitle>
        </CardHeader>
        <CardContent>
          {applications.length === 0 ? (
            <p className="text-sm text-gray-500 py-12 text-center">
              No applications yet. They arrive here from <code>/coach/apply</code>.
            </p>
          ) : (
            <div className="divide-y">
              {applications.map((application) => (
                <div key={application.id} className="py-5 flex flex-col lg:flex-row lg:items-start gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <p className="font-semibold text-gray-900">{application.fullName}</p>
                      <span
                        className={`text-xs font-semibold px-2 py-0.5 rounded ${
                          STATUS_STYLE[application.status] ?? 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {application.status.replace('_', ' ')}
                      </span>
                    </div>

                    <p className="text-sm text-gray-600">{application.title}</p>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-xs text-gray-500">
                      <span className="flex items-center gap-1">
                        <Mail className="w-3 h-3" />
                        {application.email}
                      </span>
                      {application.phone && (
                        <span className="flex items-center gap-1">
                          <Phone className="w-3 h-3" />
                          {application.phone}
                        </span>
                      )}
                      {application.website && (
                        <a
                          href={application.website}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1 underline hover:text-mv-plum"
                        >
                          <Globe className="w-3 h-3" />
                          Website
                        </a>
                      )}
                      {application.yearsExperience != null && (
                        <span>{application.yearsExperience} yrs experience</span>
                      )}
                      <span>{format(application.createdAt, 'd MMM yyyy')}</span>
                    </div>

                    {application.credentials && (
                      <p className="text-xs text-gray-500 mt-2">
                        <span className="font-medium">Credentials:</span> {application.credentials}
                      </p>
                    )}

                    {application.specialties.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {application.specialties.map((item) => (
                          <Badge key={item} variant="outline" className="text-xs">
                            {item}
                          </Badge>
                        ))}
                      </div>
                    )}

                    <p className="text-sm text-gray-700 mt-3 max-w-3xl leading-relaxed">
                      {application.motivation}
                    </p>

                    {/* --- Section A: licensure ------------------------------ */}
                    {application.designation && (
                      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-slate-50 px-3 py-2 text-xs text-gray-600">
                        <span className="flex items-center gap-1.5 font-medium text-gray-800">
                          <BadgeCheck className="w-3.5 h-3.5" />
                          {application.designation}
                        </span>
                        {application.licenseState && <span>{application.licenseState}</span>}
                        {application.licenseNumber && (
                          <span className="font-mono">Lic. {application.licenseNumber}</span>
                        )}
                      </div>
                    )}

                    {application.clinicalSpecialties.length > 0 && (
                      <div className="mt-3">
                        <p className="text-xs font-medium text-gray-500">Clinical practice areas</p>
                        <div className="flex flex-wrap gap-1.5 mt-1.5">
                          {application.clinicalSpecialties.map((item) => (
                            <Badge key={item} variant="outline" className="text-xs">
                              {item}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* --- Section B: theology ------------------------------- */}
                    {application.theologyFramework && (
                      <details className="mt-4 max-w-3xl">
                        <summary className="cursor-pointer text-xs font-semibold text-mv-plum">
                          Theological framework &amp; gridlock approach
                        </summary>
                        <div className="mt-2.5 space-y-3 border-l-2 border-slate-200 pl-4">
                          <div>
                            <p className="text-xs font-medium text-gray-500">
                              Scripture &amp; psychology integration
                            </p>
                            <p className="mt-1 text-sm leading-relaxed text-gray-700">
                              {application.theologyFramework}
                            </p>
                          </div>
                          {application.gridlockApproach && (
                            <div>
                              <p className="text-xs font-medium text-gray-500">
                                Severe gridlock &amp; filing considerations
                              </p>
                              <p className="mt-1 text-sm leading-relaxed text-gray-700">
                                {application.gridlockApproach}
                              </p>
                            </div>
                          )}
                        </div>
                      </details>
                    )}

                    {application.networks.length > 0 && (
                      <div className="mt-3">
                        <p className="text-xs font-medium text-gray-500">Network memberships</p>
                        <div className="flex flex-wrap gap-1.5 mt-1.5">
                          {application.networks.map((item) => (
                            <Badge key={item} variant="secondary" className="text-xs">
                              {item}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* --- Section C: attestations --------------------------- */}
                    <div className="mt-4 flex flex-wrap gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded px-2 py-1 text-xs font-medium ${
                          application.privateOfficeCertified
                            ? 'bg-emerald-50 text-emerald-800'
                            : 'bg-red-50 text-red-700'
                        }`}
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        {application.privateOfficeCertified
                          ? 'Private office certified'
                          : 'No private office'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1.5 rounded px-2 py-1 text-xs font-medium ${
                          application.escrowAccepted
                            ? 'bg-emerald-50 text-emerald-800'
                            : 'bg-red-50 text-red-700'
                        }`}
                      >
                        <Landmark className="w-3.5 h-3.5" />
                        {application.escrowAccepted
                          ? `Escrow accepted${
                              application.acceptedTakeRate != null
                                ? ` at ${application.acceptedTakeRate}%`
                                : ''
                            }${
                              application.acceptedFeeTermsVersion
                                ? ` (terms ${application.acceptedFeeTermsVersion})`
                                : ' (terms version not recorded)'
                            }`
                          : 'Escrow not accepted'}
                      </span>
                    </div>
                  </div>

                  <ApplicationActions id={application.id} status={application.status} />
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
