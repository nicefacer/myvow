import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { hashTerms } from '@/lib/pricing/rosca'
import {
  buildGrantTerms,
  GRANT_TERMS_VERSION,
  suggestAttribution,
  NO_PERMISSIONS,
} from '@/lib/knowledge/permission-grant'
import { requireActor, serverError } from '@/lib/knowledge/http'

/**
 * POST /api/knowledge/contributors/:id/resources/terms
 *
 * The permission wording to display before an upload, with its hash.
 *
 * A POST rather than a GET because the wording depends on what is being
 * contributed: the title, the authors, the licence, and which of the seven
 * permissions are ticked all appear in it. The contributor therefore sees the
 * exact sentences they are agreeing to, including the ones that say what is
 * NOT permitted, and the upload route recomputes the hash from the submitted
 * text and refuses a mismatch -- which is what stops a client posting wording
 * it never displayed.
 *
 * The server builds the text from its own view of the facts (it reads the
 * contributor's and the denomination's names itself) rather than from the
 * request, so a client cannot have a friendlier set of terms recorded as the
 * agreement.
 */

const bodySchema = z.object({
  title: z.string().trim().min(1).max(300),
  authorNames: z.array(z.string().trim().min(1).max(200)).max(10).default([]),
  licenseKind: z.enum([
    'PUBLIC_DOMAIN',
    'CC_BY',
    'CC_BY_SA',
    'CC_BY_NC',
    'CC_BY_NC_SA',
    'PERMISSION_GRANTED',
    'CUSTOM',
  ]),
  rightsBasis: z.enum([
    'OWN_WORK',
    'WORK_FOR_HIRE',
    'WRITTEN_PERMISSION',
    'ESTATE_PERMISSION',
    'PUBLIC_DOMAIN',
    'OPEN_LICENSE',
  ]),
  permissions: z
    .object({
      allowIndexing: z.boolean(),
      allowQuotation: z.boolean(),
      allowFullTextDisplay: z.boolean(),
      allowRedistribution: z.boolean(),
      allowModelTraining: z.boolean(),
      allowCommercialUse: z.boolean(),
      allowDerivatives: z.boolean(),
    })
    .default(NO_PERMISSIONS),
  attributionText: z.string().trim().max(300).optional(),
  issuedOn: z.string().trim().optional(),
})

export async function POST(
  req: Request,
  { params }: { params: Promise<{ contributorId: string }> }
) {
  const { contributorId } = await params
  const auth = await requireActor(contributorId)
  if ('error' in auth) return auth.error

  let raw: unknown
  try {
    raw = await req.json()
  } catch {
    return NextResponse.json({ error: 'The request could not be read.' }, { status: 400 })
  }
  const parsed = bodySchema.safeParse(raw)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Please check the highlighted fields.' }, { status: 400 })
  }

  try {
    const contributor = await prisma.knowledgeContributor.findUnique({
      where: { id: contributorId },
      select: {
        displayName: true,
        defaultAttributionText: true,
        denomination: { select: { name: true } },
      },
    })
    if (!contributor) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const issuedOn = parsed.data.issuedOn ? new Date(parsed.data.issuedOn) : null
    const attributionText =
      parsed.data.attributionText?.trim() ||
      suggestAttribution({
        authorNames: parsed.data.authorNames,
        contributorName: contributor.displayName,
        contributorPreferred: contributor.defaultAttributionText,
        issuedOn: issuedOn && !Number.isNaN(issuedOn.getTime()) ? issuedOn : null,
      })

    const termsText = buildGrantTerms({
      contributorName: contributor.displayName,
      denominationName: contributor.denomination.name,
      resourceTitle: parsed.data.title,
      authorNames: parsed.data.authorNames,
      licenseKind: parsed.data.licenseKind,
      rightsBasis: parsed.data.rightsBasis,
      permissions: parsed.data.permissions,
      attributionText,
    })

    return NextResponse.json({
      termsText,
      termsHash: hashTerms(termsText),
      termsVersion: GRANT_TERMS_VERSION,
      attributionText,
    })
  } catch (err) {
    return serverError('grant terms', err)
  }
}
