import {
  mintCertificateToken,
  hashCertificate,
  publicCertificateView,
  CERTIFICATE_PUBLIC_FIELDS,
} from '@/lib/courses/certificates'

describe('mintCertificateToken', () => {
  it('is 64 hex characters, from 32 random bytes', () => {
    expect(mintCertificateToken()).toMatch(/^[0-9a-f]{64}$/)
  })

  // Sequential or short tokens would let anyone walk the certificate space.
  it('does not repeat', () => {
    const seen = new Set(Array.from({ length: 500 }, () => mintCertificateToken()))
    expect(seen.size).toBe(500)
  })
})

describe('hashCertificate', () => {
  const face = {
    recipientNames: 'David & Emma Adeyemi',
    courseTitle: 'Building a Biblical Home Blueprint',
    completedOn: '2026-09-01',
  }

  it('is stable', () => {
    expect(hashCertificate(face)).toBe(hashCertificate(face))
  })

  it('changes when any field changes', () => {
    expect(hashCertificate({ ...face, recipientNames: 'David Adeyemi' })).not.toBe(
      hashCertificate(face)
    )
    expect(hashCertificate({ ...face, completedOn: '2026-09-02' })).not.toBe(hashCertificate(face))
    expect(hashCertificate({ ...face, courseTitle: 'Something else' })).not.toBe(
      hashCertificate(face)
    )
  })
})

describe('publicCertificateView', () => {
  const stored = {
    recipientNames: 'David & Emma Adeyemi',
    courseTitle: 'Building a Biblical Home Blueprint',
    completedOn: new Date('2026-09-01T00:00:00Z'),
    issuedAt: new Date('2026-09-02T00:00:00Z'),
    contentHash: 'b'.repeat(64),
    // Fields that must never leave the server:
    enrollmentId: 'secret-enrollment',
    reviewedByUserId: 'secret-reviewer',
    purchaserSubjectId: 'secret-subject',
  }

  // Verification must confirm a certificate is genuine without becoming a
  // lookup tool for who has done marriage preparation.
  it('REGRESSION: returns only the certificate face', () => {
    const view = publicCertificateView(stored)
    expect(Object.keys(view).sort()).toEqual([...CERTIFICATE_PUBLIC_FIELDS].sort())
  })

  it('REGRESSION: leaks no internal identifier', () => {
    const serialised = JSON.stringify(publicCertificateView(stored))
    for (const secret of ['secret-enrollment', 'secret-reviewer', 'secret-subject']) {
      expect(serialised).not.toContain(secret)
    }
  })

  it('includes what a minister needs to trust it', () => {
    const view = publicCertificateView(stored)
    expect(view.recipientNames).toBe('David & Emma Adeyemi')
    expect(view.courseTitle).toBe('Building a Biblical Home Blueprint')
    expect(view.completedOn).toBe('2026-09-01')
  })
})
