/**
 * The deterministic between-sessions note.
 *
 * Pure, so the document a clinician reads is asserted exactly. The properties
 * that matter: it is total (never throws, whatever the case holds), it is
 * deterministic (same inputs, same bytes), it leads on whether anything
 * happened that changes how the session opens, and it never presents a
 * model-extracted value as a clinical finding.
 */
import {
  SESSION_NOTE_GENERATOR_VERSION,
  formatSessionNote,
  type SessionNoteInput,
} from '@/lib/counselor/session-note-body'

const QUIET_ACTIVITY = {
  memberMessageCount: 14,
  assignmentsCompleted: 3,
  assignmentsSkipped: 1,
  escalationsRaised: 0,
}

function input(overrides: Partial<SessionNoteInput> = {}): SessionNoteInput {
  return {
    periodStart: new Date('2026-10-01T09:30:00Z'),
    periodEnd: new Date('2026-10-15T18:45:00Z'),
    snapshot: {
      riskLevel: 'moderate',
      crisisClassification: 'HIGH_CONFLICT',
      activePathway: 'Stand in the Gap',
      pathwayDay: 4,
      escalationStatus: null,
      assessmentData: {
        primary_marriage_problem: {
          value: 'Emotional distance and suspicion of infidelity',
          confidenceScore: 82,
        },
        separation_status: 'Sleeping in separate rooms',
      },
    },
    activity: QUIET_ACTIVITY,
    memberNote: null,
    ...overrides,
  }
}

describe('formatSessionNote', () => {
  it('opens on the absence of escalation and the risk tier', () => {
    const [first] = formatSessionNote(input()).split('\n')
    expect(first).toBe('Since your last session: no safety escalation. Risk tier at drafting: MODERATE.')
  })

  it('opens on escalations when any were raised, singular', () => {
    const [first] = formatSessionNote(
      input({ activity: { ...QUIET_ACTIVITY, escalationsRaised: 1 } })
    ).split('\n')
    expect(first).toBe('Since your last session: 1 safety escalation raised. Risk tier at drafting: MODERATE.')
  })

  it('pluralises more than one escalation', () => {
    const [first] = formatSessionNote(
      input({ activity: { ...QUIET_ACTIVITY, escalationsRaised: 3 } })
    ).split('\n')
    expect(first).toContain('3 safety escalations raised')
  })

  it('reports an open escalation even when none was raised in the period', () => {
    // The escalation was raised before this window but is still unanswered,
    // which is exactly what a counselor must not walk into unaware.
    const [first] = formatSessionNote(
      input({
        snapshot: { ...input().snapshot, escalationStatus: 'PENDING' },
      })
    ).split('\n')
    expect(first).toContain('an escalation is open and awaiting review')
  })

  it('states the period as dates, never as times', () => {
    const body = formatSessionNote(input())
    expect(body).toContain('Period covered: 2026-10-01 to 2026-10-15')
    // The hour a member opened the app is not clinical information.
    expect(body).not.toContain('09:30')
    expect(body).not.toContain('18:45')
  })

  it('prints the model confidence beside an extracted value', () => {
    expect(formatSessionNote(input())).toContain(
      '- Primary stated issue: Emotional distance and suspicion of infidelity (model confidence 82%)'
    )
  })

  it('accepts a bare string fact as well as the scored object', () => {
    expect(formatSessionNote(input())).toContain('- Separation / living status: Sleeping in separate rooms')
  })

  it('labels the dynamics block as extracted rather than assessed', () => {
    expect(formatSessionNote(input())).toContain(
      '--- PRESENTING DYNAMICS (model-extracted, not clinically assessed) ---'
    )
  })

  it('says "Not assessed" rather than leaving a field blank', () => {
    const body = formatSessionNote(input())
    expect(body).toContain('- Infidelity indicators: Not assessed')
  })

  it('tells the counselor how to read the document', () => {
    const body = formatSessionNote(input())
    expect(body).toContain('not a clinical assessment')
    expect(body).toContain('not a trajectory')
  })

  it('carries the activity counts', () => {
    const body = formatSessionNote(input())
    expect(body).toContain('- Messages to ChatRestore: 14')
    expect(body).toContain('- Plan assignments completed: 3')
    expect(body).toContain('- Plan assignments skipped: 1')
    expect(body).toContain('- Safety escalations raised: 0')
  })

  it("includes the member's covering note when there is one", () => {
    const body = formatSessionNote(input({ memberNote: 'He agreed to come on Thursday.' }))
    expect(body).toContain('--- WHAT THE MEMBER WANTED YOU TO KNOW ---')
    expect(body).toContain('"He agreed to come on Thursday."')
  })

  it('omits the member block entirely when the note is blank', () => {
    for (const memberNote of [null, '', '   ']) {
      expect(formatSessionNote(input({ memberNote }))).not.toContain(
        '--- WHAT THE MEMBER WANTED YOU TO KNOW ---'
      )
    }
  })

  it('truncates a very long covering note', () => {
    const body = formatSessionNote(input({ memberNote: 'x'.repeat(900) }))
    expect(body).toContain('x'.repeat(500))
    expect(body).not.toContain('x'.repeat(501))
  })

  it('renders a case with nothing on it at all', () => {
    const body = formatSessionNote(
      input({
        snapshot: {
          riskLevel: null,
          crisisClassification: null,
          activePathway: null,
          pathwayDay: null,
          escalationStatus: null,
          assessmentData: undefined,
        },
        activity: {
          memberMessageCount: 0,
          assignmentsCompleted: 0,
          assignmentsSkipped: 0,
          escalationsRaised: 0,
        },
      })
    )
    expect(body).toContain('Risk tier at drafting: UNASSESSED.')
    expect(body).toContain('Crisis classification: none')
    expect(body).toContain('Active restoration pathway: None active')
    expect(body).toContain('- Primary stated issue: Not assessed')
  })

  it('survives assessmentData that is not an object', () => {
    for (const assessmentData of [null, 'nonsense', 42, ['a', 'b']]) {
      expect(() => formatSessionNote(input({ snapshot: { ...input().snapshot, assessmentData } }))).not.toThrow()
    }
  })

  it('survives an assessment field whose value is not a string', () => {
    const body = formatSessionNote(
      input({
        snapshot: {
          ...input().snapshot,
          assessmentData: {
            primary_marriage_problem: { value: 99, confidenceScore: 70 },
            conflict_level: { value: null },
            safety_concerns: {},
          },
        },
      })
    )
    expect(body).toContain('- Primary stated issue: Not assessed')
    expect(body).toContain('- Conflict volatility: Not assessed')
    expect(body).toContain('- Safety concerns: Not assessed')
  })

  it('collapses newlines inside an extracted value onto one line', () => {
    // A multi-line value would otherwise break the document's label: value
    // shape for everything reading it.
    const body = formatSessionNote(
      input({
        snapshot: {
          ...input().snapshot,
          assessmentData: { primary_marriage_problem: 'he left\n\nthen came back' },
        },
      })
    )
    expect(body).toContain('- Primary stated issue: he left then came back')
  })

  it('is deterministic', () => {
    expect(formatSessionNote(input())).toBe(formatSessionNote(input()))
  })

  it('pins a generator version so an old note can be read in its own terms', () => {
    expect(SESSION_NOTE_GENERATOR_VERSION).toBe('between-sessions-note-v1')
  })
})
