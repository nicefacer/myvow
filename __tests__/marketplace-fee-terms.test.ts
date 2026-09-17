/**
 * @jest-environment node
 */

/**
 * What counselors are told about the fee, and what their acceptance records.
 *
 * The fee is 17% platform take PLUS the payment processor's actual
 * transaction fee, both deducted from the counselor's payout. The earlier
 * wording ("merchant fees included") described a different deal; nothing a
 * counselor reads may still say it. The worked example is computed with the
 * ledger's own arithmetic, so it is pinned here against the figures the user
 * stated: $100.00 -> $17.00 + $3.20 -> $79.80.
 */
import fs from 'fs'
import path from 'path'

jest.mock('next-auth', () => ({ getServerSession: jest.fn().mockResolvedValue(null) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/cap', () => ({ verifyCapToken: jest.fn().mockResolvedValue({ success: true }) }))
jest.mock('@/lib/audit', () => ({ logAudit: jest.fn() }))
jest.mock('@/lib/prisma', () => ({
  prisma: {
    coachApplication: { findFirst: jest.fn(), create: jest.fn() },
  },
}))

import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import {
  CLINICAL_SPECIALTIES,
  FEE_EXAMPLE,
  FEE_TERMS_VERSION,
  MARKETPLACE_BENEFITS,
  PROFESSIONAL_DESIGNATIONS,
  TAKE_RATE_SHORT_TERMS,
  TAKE_RATE_TERMS,
} from '@/lib/coach-marketplace'
import { POST } from '@/app/api/coach/apply/route'

const ROOT = path.join(__dirname, '..')

/** Phrases that describe the old, fee-inclusive deal. */
const INCLUSIVE_WORDING = [
  /merchant fees included/i,
  /fees included/i,
  /inclusive of (merchant|card|processing)/i,
  /no separate card (charge|fee)/i,
  /card fee is (inside|included)/i,
]

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (/\.(tsx?|md|mdx)$/.test(entry.name)) out.push(full)
  }
  return out
}

describe('fee terms shown to counselors', () => {
  it('state the worked example exactly: $100.00 -> $17.00 + $3.20 -> $79.80', () => {
    expect(FEE_EXAMPLE).toEqual({
      grossCents: 10_000,
      platformTakeCents: 1_700,
      processorFeeCents: 320,
      counselorPayoutCents: 7_980,
    })
    expect(TAKE_RATE_TERMS).toContain('$100.00')
    expect(TAKE_RATE_TERMS).toContain('$17.00')
    expect(TAKE_RATE_TERMS).toContain('$3.20')
    expect(TAKE_RATE_TERMS).toContain('$79.80')
    expect(TAKE_RATE_TERMS).toContain('2.9% + 30')
  })

  it('say the processor fee is the actual charge and is also deducted', () => {
    expect(TAKE_RATE_TERMS).toMatch(/17% platform fee/)
    expect(TAKE_RATE_TERMS).toMatch(/processor's actual transaction fee/)
    expect(TAKE_RATE_TERMS).toMatch(/not fixed in advance/)
    expect(TAKE_RATE_SHORT_TERMS).toMatch(/processor's actual transaction fee/)
    // The refund and floor decisions are part of what is agreed.
    expect(TAKE_RATE_TERMS).toMatch(/partly refunded/)
    expect(TAKE_RATE_TERMS).toMatch(/never less than zero/)
  })

  it('never still say the fee includes merchant or card fees', () => {
    const copy = [
      TAKE_RATE_TERMS,
      TAKE_RATE_SHORT_TERMS,
      ...MARKETPLACE_BENEFITS.flatMap((b) => [b.title, b.body]),
    ]
    for (const text of copy) {
      for (const pattern of INCLUSIVE_WORDING) expect(text).not.toMatch(pattern)
    }
  })

  it('no source file under src/ still carries the fee-inclusive wording', () => {
    const offenders: string[] = []
    for (const file of walk(path.join(ROOT, 'src'))) {
      const text = fs.readFileSync(file, 'utf8')
      if (INCLUSIVE_WORDING.some((p) => p.test(text))) offenders.push(path.relative(ROOT, file))
    }
    expect(offenders).toEqual([])
  })

  it('are plain ASCII', () => {
    for (const text of [TAKE_RATE_TERMS, TAKE_RATE_SHORT_TERMS]) {
      expect([...text].filter((c) => c.codePointAt(0)! > 127)).toEqual([])
    }
  })
})

describe('the application records which fee terms were accepted', () => {
  const create = () => prisma.coachApplication.create as jest.Mock
  const findFirst = () => prisma.coachApplication.findFirst as jest.Mock

  function body(overrides: Record<string, unknown> = {}) {
    return {
      fullName: 'Grace Counselor',
      email: 'grace@example.test',
      title: 'LMFT',
      motivation: 'I want to serve couples who are ready for help.',
      designation: PROFESSIONAL_DESIGNATIONS[0],
      licenseState: 'TX',
      licenseNumber: 'LMFT-12345',
      clinicalSpecialties: [CLINICAL_SPECIALTIES[0]],
      theologyFramework: 'x'.repeat(90),
      gridlockApproach: 'y'.repeat(90),
      networks: [],
      privateOfficeCertified: true,
      escrowAccepted: true,
      feeTermsVersion: FEE_TERMS_VERSION,
      ...overrides,
    }
  }

  let ipCounter = 0
  function request(payload: unknown) {
    ipCounter += 1
    return new NextRequest('http://localhost/api/coach/apply', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': `203.0.113.${ipCounter}` },
      body: JSON.stringify(payload),
    })
  }

  beforeEach(() => {
    create().mockReset()
    findFirst().mockReset()
    findFirst().mockResolvedValue(null)
    create().mockResolvedValue({ id: 'app-1' })
  })

  it('stores the current terms version and the time of acceptance', async () => {
    const before = Date.now()
    const res = await POST(request(body()))
    expect(res.status).toBe(201)

    const data = create().mock.calls[0][0].data
    expect(data.acceptedTakeRate).toBe(17)
    expect(data.acceptedFeeTermsVersion).toBe(FEE_TERMS_VERSION)
    expect(data.acceptedFeeTermsAt).toBeInstanceOf(Date)
    expect(data.acceptedFeeTermsAt.getTime()).toBeGreaterThanOrEqual(before)
  })

  it('refuses a submission made against different terms, and records nothing', async () => {
    const res = await POST(request(body({ feeTermsVersion: '2026-01-01.old-terms' })))
    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatch(/fee terms changed/)
    expect(create()).not.toHaveBeenCalled()
  })

  it('refuses a submission that names no terms version', async () => {
    const payload = body()
    delete (payload as Record<string, unknown>).feeTermsVersion
    const res = await POST(request(payload))
    expect(res.status).toBe(400)
    expect(create()).not.toHaveBeenCalled()
  })
})
