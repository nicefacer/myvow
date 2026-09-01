import { buildTriagePayload, type TriageInput } from '@/lib/escrow/triage-payload'

const input: TriageInput = {
  claimType: 'QUALITY_SHORTFALL',
  requestedRefundBps: 3000,
  serviceTitle: 'Four-session marriage intensive',
  serviceDescription: 'Four 60-minute sessions over four weeks.',
  scopeIncluded: 'Four 60-minute video sessions and a written plan.',
  scopeExclusions: 'No legal or financial advice. No emergency cover.',
  clientStatement: 'Only two sessions happened and I never received the written plan.',
  counselorReply: 'The client cancelled two sessions at short notice.',
  bookedAt: '2026-08-01T10:00:00Z',
  counselorCompletedAt: '2026-08-29T10:00:00Z',
  claimFiledAt: '2026-08-30T10:00:00Z',
  counselorPriorClaims: 3,
  counselorPriorUpheld: 1,
}

describe('buildTriagePayload', () => {
  it('is deterministic, so the hash proves what the model saw', () => {
    expect(buildTriagePayload(input).inputHash).toBe(buildTriagePayload(input).inputHash)
  })

  it('produces a 64-character hex hash', () => {
    expect(buildTriagePayload(input).inputHash).toMatch(/^[0-9a-f]{64}$/)
  })

  it('changes the hash when any input changes', () => {
    const other = buildTriagePayload({ ...input, requestedRefundBps: 3001 })
    expect(other.inputHash).not.toBe(buildTriagePayload(input).inputHash)
  })

  it('includes the scope agreement, which is what the claim is judged against', () => {
    expect(buildTriagePayload(input).payload).toContain('written plan')
  })

  it('records the counselor dispute history', () => {
    const parsed = JSON.parse(buildTriagePayload(input).payload)
    expect(parsed.counselorPriorClaims).toBe(3)
    expect(parsed.counselorPriorUpheld).toBe(1)
  })

  // The regression test guarding the design's most important boundary.
  // The dispute is about service delivery. The counseling transcript is PHI in
  // the clinical lane, and sending it to an automated adjudicator would breach
  // the disclosure the client acknowledged 72 hours earlier.
  it('REGRESSION: carries no field that could hold counseling content', () => {
    const parsed = JSON.parse(buildTriagePayload(input).payload)
    const keys = Object.keys(parsed).join(',').toLowerCase()
    for (const forbidden of [
      'message',
      'transcript',
      'sessioncontent',
      'session_content',
      'counselingmessage',
      'chat',
      'conversation',
    ]) {
      expect(keys).not.toContain(forbidden)
    }
  })

  it('REGRESSION: the payload key set is exactly the approved list', () => {
    const parsed = JSON.parse(buildTriagePayload(input).payload)
    expect(Object.keys(parsed).sort()).toEqual(
      [
        'bookedAt',
        'claimFiledAt',
        'claimType',
        'clientStatement',
        'counselorCompletedAt',
        'counselorPriorClaims',
        'counselorPriorUpheld',
        'counselorReply',
        'requestedRefundBps',
        'scopeExclusions',
        'scopeIncluded',
        'serviceDescription',
        'serviceTitle',
      ].sort()
    )
  })

  it('tolerates a counselor who never replied', () => {
    const parsed = JSON.parse(buildTriagePayload({ ...input, counselorReply: null }).payload)
    expect(parsed.counselorReply).toBeNull()
  })

  it('tolerates a service with no scope agreement written', () => {
    const parsed = JSON.parse(
      buildTriagePayload({ ...input, scopeIncluded: null, scopeExclusions: null }).payload
    )
    expect(parsed.scopeIncluded).toBeNull()
  })
})
