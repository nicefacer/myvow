import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { logAudit } from '@/lib/audit'
import { verifyClinicalNpi } from '@/lib/verification/clinical'

/**
 * POST /api/admin/clinical-verification
 *
 * Runs an NPI check for one clinical provider against the national registry and
 * records the result on their ClinicalExtension. An admin uses it before
 * listing a therapist, so the badge on a profile rests on a registry match
 * rather than on the applicant's own word.
 *
 * It verifies and records; it does not approve. The response carries the
 * verdict so the admin sees it immediately, and the check is written to the
 * audit log so who verified whom, and what came back, is on record.
 */
const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN']

const bodySchema = z.object({ counselorId: z.string().min(1) })

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions)
  const role = session ? (session.user as { role?: string }).role : null
  if (!role || !ADMIN_ROLES.includes(role)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: 'A counselorId is required.' }, { status: 400 })
  }

  const outcome = await verifyClinicalNpi(parsed.data.counselorId)
  if (!outcome.ok) {
    const message =
      outcome.reason === 'no_counselor'
        ? 'No counselor with that id.'
        : outcome.reason === 'no_clinical_extension'
          ? 'That counselor has no clinical credentials on file to verify.'
          : 'That provider has no licensed state on file, so the registry cannot be checked.'
    return NextResponse.json({ error: message, reason: outcome.reason }, { status: 409 })
  }

  await logAudit({
    userId: (session!.user as { id?: string }).id,
    userEmail: session!.user?.email ?? undefined,
    action: 'UPDATE',
    entity: 'ClinicalExtension',
    entityId: parsed.data.counselorId,
    changes: { npiVerification: { new: outcome.result.verdict } },
  })

  return NextResponse.json({
    ok: true,
    verdict: outcome.result.verdict,
    registryName: outcome.result.registryName,
    licensedStates: outcome.result.licensedStates,
    detail: outcome.result.detail,
  })
}
