import { NextRequest, NextResponse } from 'next/server'
import { rateLimitIp } from '@/lib/security/client-ip'
import { z } from 'zod'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { rateLimit } from '@/lib/rate-limit'
import { verifyCapToken } from '@/lib/cap'
import { logAudit } from '@/lib/audit'
import {
  CLINICAL_SPECIALTIES,
  FEE_TERMS_VERSION,
  PLATFORM_TAKE_RATE,
  PROFESSIONAL_DESIGNATIONS,
  PROFESSIONAL_NETWORKS,
} from '@/lib/coach-marketplace'
import { requireContactDetails } from '@/lib/contact-details-guard'
import { notifyAdmins } from '@/lib/notifications/emit'

const applicationSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  phone: z.string().trim().max(40).optional().or(z.literal('')),
  title: z.string().trim().min(2).max(160),
  credentials: z.string().trim().max(500).optional().or(z.literal('')),
  yearsExperience: z.coerce.number().int().min(0).max(80).optional(),
  specialties: z.array(z.string().trim().min(1).max(60)).max(12).default([]),
  website: z.string().trim().url().max(300).optional().or(z.literal('')),
  motivation: z.string().trim().min(20).max(2000),

  // --- Marketplace onboarding questionnaire -------------------------------
  // Options are constrained to the published lists so a crafted request
  // cannot store a designation or network we never offered.
  designation: z.enum(PROFESSIONAL_DESIGNATIONS),
  licenseState: z.string().trim().min(2).max(60),
  licenseNumber: z.string().trim().min(2).max(60),
  clinicalSpecialties: z.array(z.enum(CLINICAL_SPECIALTIES)).min(1),
  theologyFramework: z.string().trim().min(80).max(4000),
  gridlockApproach: z.string().trim().min(80).max(4000),
  networks: z.array(z.enum(PROFESSIONAL_NETWORKS)).default([]),

  // Both attestations are required; an application without them is not valid.
  privateOfficeCertified: z.literal(true),
  escrowAccepted: z.literal(true),
  // Which fee terms the page showed. Checked against the current version
  // below rather than trusted: it decides what the applicant agreed to.
  feeTermsVersion: z.string().trim().min(1).max(60),

  captchaToken: z.string().optional(),
})

/** Submit a coach application. */
export async function POST(request: NextRequest) {
  const ip = rateLimitIp(request.headers)
  const { success } = rateLimit({ key: `coach-apply:${ip}`, limit: 3, windowMs: 600_000 })
  if (!success) {
    return NextResponse.json({ error: 'Too many applications. Please try again later.' }, { status: 429 })
  }

  const body = await request.json().catch(() => null)
  const parsed = applicationSchema.safeParse(body)

  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Please check the form and try again.', issues: parsed.error.flatten() },
      { status: 400 }
    )
  }

  const data = parsed.data

  // A page loaded before the fee terms changed shows the old terms. Recording
  // the new version against it would claim agreement to text the applicant
  // never saw, so the submission is refused and they are asked to reload.
  if (data.feeTermsVersion !== FEE_TERMS_VERSION) {
    return NextResponse.json(
      { error: 'The fee terms changed while you were applying. Reload the page to review them.' },
      { status: 409 }
    )
  }

  // Captcha before any write.
  const captcha = await verifyCapToken(data.captchaToken)
  if (!captcha.success) {
    return NextResponse.json({ error: captcha.error ?? 'Captcha verification failed' }, { status: 400 })
  }

  // Link the application to the signed-in account when there is one.
  const session = await getServerSession(authOptions)
  const userId = (session?.user as any)?.id as string | undefined

  // A coach must be reachable. When the applicant is signed in, require contact
  // details on their account before the application is accepted. An anonymous
  // applicant has no account to check yet; those details are collected as part
  // of onboarding once an account exists.
  if (userId) {
    const gate = await requireContactDetails(userId, { redirect: '/client/dashboard/settings' })
    if (gate) return gate
  }

  const email = data.email.toLowerCase()

  // One open application per email at a time.
  const existing = await prisma.coachApplication.findFirst({
    where: { email, status: { in: ['PENDING', 'UNDER_REVIEW'] } },
    select: { id: true },
  })
  if (existing) {
    return NextResponse.json(
      { error: 'You already have an application under review. We will be in touch.' },
      { status: 409 }
    )
  }

  const application = await prisma.coachApplication.create({
    data: {
      userId: userId ?? null,
      fullName: data.fullName,
      email,
      phone: data.phone || null,
      title: data.title,
      credentials: data.credentials || null,
      yearsExperience: data.yearsExperience ?? null,
      specialties: data.specialties,
      website: data.website || null,
      motivation: data.motivation,

      designation: data.designation,
      licenseState: data.licenseState,
      licenseNumber: data.licenseNumber,
      clinicalSpecialties: data.clinicalSpecialties,

      theologyFramework: data.theologyFramework,
      gridlockApproach: data.gridlockApproach,
      networks: data.networks,

      privateOfficeCertified: data.privateOfficeCertified,
      escrowAccepted: data.escrowAccepted,
      // The server's own figure, not the client's — the browser can claim any
      // rate it likes, but only this value is what the platform will honour.
      acceptedTakeRate: PLATFORM_TAKE_RATE,
      acceptedFeeTermsVersion: FEE_TERMS_VERSION,
      acceptedFeeTermsAt: new Date(),
    },
  })

  await logAudit({
    userId,
    userEmail: email,
    action: 'CREATE',
    entity: 'CoachApplication',
    entityId: application.id,
    ipAddress: ip,
  })

  // Slice 25b: the application lands in an admin queue. No applicant identity in the notice.
  await notifyAdmins({
    severity: 'ACTION',
    title: 'New coach application',
    message: 'A coach application is waiting for review.',
    link: '/admin/coaches/applications',
  })

  return NextResponse.json(
    { message: 'Application received. We will review it and be in touch.', id: application.id },
    { status: 201 }
  )
}
