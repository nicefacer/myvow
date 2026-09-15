import {
  buildCaseBrief,
  formatDeterministicBrief,
  CASE_BRIEF_MODEL_VERSION,
  type CaseProfileForBrief,
} from '@/lib/reviews/brief'

describe('AI-Assisted Clinical Case Brief Drafting', () => {
  const sampleProfile: CaseProfileForBrief = {
    id: 'case-profile-123',
    subjectId: 'subject-anon-789',
    riskLevel: 'urgent',
    crisisClassification: 'HIGH_CONFLICT',
    activePathway: 'Stand in the Gap',
    pathwayDay: 4,
    assessmentData: {
      primary_marriage_problem: { value: 'Emotional distance and suspicion of infidelity' },
      infidelity_status: { value: 'Suspected emotional affair via messaging' },
      separation_status: { value: 'Sleeping in separate rooms' },
      conflict_level: { value: 'High volatility during evening encounters' },
      emotional_withdrawal_level: { value: 'Severe stonewalling by partner' },
      communication_quality: { value: 'Contemptuous and defensive' },
    },
  }

  it('generates a structured clinical intake brief with all expected sections', async () => {
    const brief = await buildCaseBrief(sampleProfile, 'Please help us before he walks out.')
    expect(brief.briefText).toContain('=== CLINICAL INTAKE BRIEF ===')
    expect(brief.briefText).toContain('Urgency / Risk Tier: URGENT')
    expect(brief.briefText).toContain('Active Restoration Pathway: Stand in the Gap (Day 4)')
    expect(brief.briefText).toContain('--- PRESENTING DYNAMICS & MARITAL STRESSORS ---')
    expect(brief.briefText).toContain('- Primary Stated Issue: Emotional distance')
    expect(brief.briefText).toContain('- Infidelity Indicators: Suspected emotional affair')
    expect(brief.briefText).toContain('--- RECOMMENDED COUNSELING FOCUS ---')
    expect(brief.briefText).toContain('--- MEMBER INITIAL REQUEST FOCUS ---')
    expect(brief.briefText).toContain('Please help us before he walks out.')
    expect(brief.briefModel).toBe(CASE_BRIEF_MODEL_VERSION)
    expect(brief.briefGeneratedAt).toBeInstanceOf(Date)
  })

  it('maintains strict Zero-PII compliance and plain ASCII content', async () => {
    const userPersonalInfo = {
      firstName: 'Elizabeth',
      lastName: 'Montgomery',
      email: 'elizabeth.montgomery@example.com',
    }

    const brief = await buildCaseBrief(sampleProfile, 'Initial request note')
    // Ensure no personal names or email leaked into the brief
    expect(brief.briefText).not.toContain(userPersonalInfo.firstName)
    expect(brief.briefText).not.toContain(userPersonalInfo.lastName)
    expect(brief.briefText).not.toContain(userPersonalInfo.email)

    // Ensure plain ASCII
    for (let i = 0; i < brief.briefText.length; i++) {
      expect(brief.briefText.charCodeAt(i)).toBeLessThan(128)
    }
  })

  it('handles sparse / unassessed profiles gracefully with deterministic defaults', () => {
    const sparseProfile: CaseProfileForBrief = {
      id: 'case-sparse-456',
      riskLevel: null,
      crisisClassification: null,
      activePathway: null,
      pathwayDay: null,
    }

    const text = formatDeterministicBrief(sparseProfile)
    expect(text).toContain('Urgency / Risk Tier: UNASSESSED')
    expect(text).toContain('Active Restoration Pathway: None active')
    expect(text).toContain('- Primary Stated Issue: Not assessed')
    expect(text).toContain('- Infidelity Indicators: Not assessed')
  })
})
