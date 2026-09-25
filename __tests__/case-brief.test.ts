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

  /**
   * Named for what it can actually prove.
   *
   * It used to be called "maintains strict Zero-PII compliance", which the
   * module header claimed and the code never enforced. What this checks is that
   * the brief's STRUCTURED fields carry no identity: the profile shape has no
   * name, email or userId on it to read, so none can appear. It says nothing
   * about the free text, and structurally cannot -- the member's own note is
   * embedded verbatim and every extracted fact is model-written prose, either of
   * which may carry a name. The test below states that in the opposite
   * direction, so the honest boundary is pinned from both sides.
   */
  it('carries no identity in its structured fields, and stays plain ASCII', async () => {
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

  /**
   * The counter-example, asserted rather than left to a comment.
   *
   * A member's note is embedded verbatim, so a member who names her husband has
   * put a name in the brief. This is not a defect to fix here -- a name-scrubber
   * over clinical prose drops what it recognises, keeps what it does not, and
   * leaves every reader downstream trusting a guarantee that stopped holding.
   * It is the reason the brief is handled as identifying clinical content:
   * staff only, and out of the member's self-service export.
   *
   * If somebody ever does add a scrubber, this test fails and they have to come
   * and argue with the reasoning above rather than quietly restore a promise the
   * code cannot keep.
   */
  it('passes the member-written text through untouched, names and all', () => {
    const text = formatDeterministicBrief(sampleProfile, 'Daniel moved out on Tuesday.')

    expect(text).toContain('Daniel moved out on Tuesday.')
  })

  /**
   * The first line of a brief is the one thing the review queue shows.
   *
   * QueueTable renders the first non-empty line of `briefText` in its "What was
   * asked" column. The document used to open with '=== CLINICAL INTAKE BRIEF
   * ===', so every brief-bearing row printed the same four words in the one
   * free-text column a pastor triages by -- nine cases, three of them urgent,
   * nine identical cells, and the column carrying no information at all.
   *
   * So the opening line has to distinguish this case from the next one. These
   * three assertions are what the queue's own test leans on, and they are here
   * as well as there because the two halves are what disagreed: the table's
   * fixtures were hand-written prose while the generator emitted a banner, and
   * neither side could see the other was wrong.
   */
  describe('the opening line, which is all the queue shows', () => {
    it('leads with the presenting concern rather than a banner', () => {
      const [first] = formatDeterministicBrief(sampleProfile, 'Please help.').split('\n')

      expect(first).toBe(
        'Presenting Concern: Emotional distance and suspicion of infidelity'
      )
      expect(first).not.toMatch(/===/)
    })

    // A member who has just written a paragraph about her marriage has said
    // more than an assessment field nobody has filled in yet.
    it("falls back to the member's own words when nothing is assessed", () => {
      const sparse: CaseProfileForBrief = {
        id: 'case-sparse-456',
        riskLevel: 'high',
        crisisClassification: null,
        activePathway: null,
        pathwayDay: null,
      }

      const [first] = formatDeterministicBrief(
        sparse,
        'He has not spoken to me in nine days.\nI do not know what to do.'
      ).split('\n')

      // One line, whatever the member's own line breaks were: a second line
      // here would be dropped by the queue and would break the document's
      // "label: value" shape.
      expect(first).toBe(
        "Presenting Concern (member's own words): He has not spoken to me in nine days. I do not know what to do."
      )
    })

    // Two empty cases reading alike is honest -- they are empty. A banner on
    // nine full cases reading alike is not.
    it('says plainly when there is nothing to lead with', () => {
      const [first] = formatDeterministicBrief({
        id: 'case-empty',
        riskLevel: 'moderate',
        crisisClassification: null,
        activePathway: null,
        pathwayDay: null,
      }).split('\n')

      expect(first).toBe('Presenting Concern: none recorded yet - case graded MODERATE')
    })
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
