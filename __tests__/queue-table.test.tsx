import { render, screen, fireEvent, act, within } from '@testing-library/react'
import { format } from 'date-fns'
import {
  QueueTable,
  type QueuePermissions,
  type QueueTableRow,
} from '@/components/reviews/QueueTable'
import { formatDeterministicBrief, type CaseProfileForBrief } from '@/lib/reviews/brief'

/**
 * The table a reviewer actually works the queue from.
 *
 * Six tasks built the machinery underneath this component and none of it was
 * reachable by a person. What is asserted here is the part a pastor touches,
 * and three of those assertions are load-bearing rather than cosmetic:
 *
 *  - an overdue case is marked in WORDS. A queue that signals danger by hue
 *    alone says nothing to a colour-blind reviewer, nothing in a screenshot
 *    pasted into a handover note, and nothing on paper. The tests below read
 *    text content, never a class name, so a future change that moves the
 *    signal back into colour fails here;
 *  - the reveal collects its reason BEFORE it sends. The route requires ten
 *    characters and answers 400 without them, and a reviewer should not learn
 *    that from a failed request in the middle of a safeguarding call;
 *  - a revealed identity is never held past the moment it is looked at.
 *    Caching it would turn one accounted-for reveal into many unaccounted-for
 *    reads, which is precisely what the case_access_events log exists to count.
 */

/**
 * The whole router, not only the method the component happens to call today.
 *
 * `refresh` is what re-reads the queue. `push` and `replace` are the two ways a
 * reviewer's stated reason, or a revealed member, could end up in the address
 * bar -- and a mock that omits them turns such a regression into a TypeError
 * swallowed by the component's own catch, which no assertion below would see.
 */
const mockRefresh = jest.fn()
const mockPush = jest.fn()
const mockReplace = jest.fn()
jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mockRefresh, push: mockPush, replace: mockReplace }),
}))

/** Noon, as every fixture below is positioned against. */
const NOW = Date.parse('2026-09-15T12:00:00.000Z')

const REASON_MIN_LENGTH = 10
const FEEDBACK_MAX_LENGTH = 10_000

/** The signed-in reviewer, and a colleague working the same queue. */
const VIEWER = 'staff-viewer'
const OTHER_REVIEWER = 'staff-colleague'

function row(overrides: Partial<QueueTableRow> = {}): QueueTableRow {
  return {
    id: 'rev-normal',
    subjectRef: 'subj-abcdef123456',
    subjectRefKind: 'SUBJECT',
    priority: 'NORMAL',
    status: 'PENDING',
    dueAt: '2026-09-15T20:00:00.000Z',
    createdAt: '2026-09-15T08:00:00.000Z',
    claimedAt: null,
    reviewerId: null,
    riskLevel: 'low',
    brief: 'Asked for help with a communication pattern.',
    briefSource: 'BRIEF',
    plan: null,
    ...overrides,
  }
}

/** An hour past a 60-minute SLA, which is the worst row the queue can hold. */
const urgentOverdue = row({
  id: 'rev-urgent',
  priority: 'URGENT',
  riskLevel: 'urgent',
  dueAt: '2026-09-15T11:00:00.000Z',
  createdAt: '2026-09-15T10:00:00.000Z',
  brief: 'Partner has threatened to leave.\nSecond paragraph of the brief.',
})

/** A case this reviewer took, which is the only kind they may answer. */
const claimed = row({
  id: 'rev-claimed',
  status: 'CLAIMED',
  claimedAt: '2026-09-15T09:30:00.000Z',
  dueAt: '2026-09-16T08:00:00.000Z',
  reviewerId: VIEWER,
})

/** The same row as a second pastor working the queue sees it. */
const heldByColleague = row({
  id: 'rev-theirs',
  status: 'CLAIMED',
  claimedAt: '2026-09-15T09:30:00.000Z',
  dueAt: '2026-09-16T08:00:00.000Z',
  reviewerId: OTHER_REVIEWER,
})

/** What the page hands a STAFF viewer, and what it hands ADMIN / SUPER_ADMIN. */
const STAFF_PERMISSIONS: QueuePermissions = { cancel: true, release: false }
const SUPERVISOR_PERMISSIONS: QueuePermissions = { cancel: true, release: true }

const TRANSITION_REASON_MIN_LENGTH = 10
const TRANSITION_REASON_MAX_LENGTH = 1_000

function draw(
  rows: QueueTableRow[],
  options: {
    permissions?: QueuePermissions
    holderLabels?: Record<string, { name: string | null; email: string | null }>
  } = {}
) {
  render(
    <QueueTable
      rows={rows}
      now={NOW}
      viewerId={VIEWER}
      reasonMinLength={REASON_MIN_LENGTH}
      feedbackMaxLength={FEEDBACK_MAX_LENGTH}
      emptyMessage="No cases are currently awaiting review."
      permissions={options.permissions ?? STAFF_PERMISSIONS}
      transitionReasonMinLength={TRANSITION_REASON_MIN_LENGTH}
      transitionReasonMaxLength={TRANSITION_REASON_MAX_LENGTH}
      holderLabels={options.holderLabels}
    />
  )
}

function rowFor(id: string): HTMLElement {
  return screen.getByTestId(`queue-row-${id}`)
}

function replyWith(status: number, payload: unknown) {
  global.fetch = jest.fn(async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  })) as unknown as typeof fetch
}

/** Clicks a control and lets the component's promise settle. */
async function press(element: HTMLElement) {
  await act(async () => {
    fireEvent.click(element)
  })
}

beforeEach(() => {
  jest.clearAllMocks()
  replyWith(200, {})
})

describe('what a reviewer is shown', () => {
  it('shows the things a case is triaged on and nothing that names a member', () => {
    draw([urgentOverdue])
    const line = rowFor('rev-urgent')

    expect(within(line).getByText('URGENT')).toBeInTheDocument()
    expect(within(line).getByText('URGENT RISK')).toBeInTheDocument()
    expect(line).toHaveTextContent('Partner has threatened to leave.')
    // Composed with the same formatter rather than pinned to a string, because
    // these are rendered in the reviewer's own timezone and the assertion is
    // about the label being there, not about which side of midnight CI sits on.
    expect(line).toHaveTextContent(
      `Asked ${format(new Date(urgentOverdue.createdAt), 'MMM d, yyyy')}`
    )
  })

  // The brief is a clinical document that can run to paragraphs. A list is for
  // deciding which case to open, so it carries the opening line and the case
  // file carries the rest.
  it('carries the first line of the brief only', () => {
    draw([urgentOverdue])
    expect(rowFor('rev-urgent')).not.toHaveTextContent('Second paragraph')
  })

  it('says how long is left on a case that is still inside its deadline', () => {
    draw([row()])
    expect(rowFor('rev-normal')).toHaveTextContent('Due in 8 hours')
  })

  it('names a claimed case as claimed and says when', () => {
    draw([claimed])
    const line = rowFor('rev-claimed')
    expect(within(line).getByText('CLAIMED')).toBeInTheDocument()
    expect(line).toHaveTextContent(
      `Claimed ${format(new Date(claimed.claimedAt as string), 'MMM d, HH:mm')}`
    )
  })
})

/**
 * The column a pastor triages by, fed the briefs the application really writes.
 *
 * This is the defect the other tests in this file could not see. The fixtures
 * above are hand-written prose -- "Partner has threatened to leave." -- while
 * formatDeterministicBrief opened every real brief with
 * '=== CLINICAL INTAKE BRIEF ==='. The table takes the first non-empty line, so
 * on a live queue of nine cases with three of them urgent, all nine of these
 * cells read the same four words and the column carried nothing. Both halves
 * were tested, both passed, and they were tested against different strings.
 *
 * So the fixtures here are the generator's own output. If the brief ever leads
 * with a constant again -- a banner, a re-added rule, a header line -- these
 * two cells become identical and this fails.
 */
describe('what the brief column carries', () => {
  function profile(concern: string, risk: string): CaseProfileForBrief {
    return {
      id: `case-${concern.slice(0, 6)}`,
      riskLevel: risk,
      crisisClassification: 'HIGH_VOLATILITY',
      activePathway: 'Stand in the Gap',
      pathwayDay: 4,
      assessmentData: { primary_marriage_problem: { value: concern } },
    }
  }

  const infidelity = formatDeterministicBrief(
    profile('Emotional distance and suspicion of infidelity', 'urgent'),
    'Please help us before he walks out.'
  )
  const separation = formatDeterministicBrief(
    profile('He has moved into the spare room and will not speak', 'high'),
    'I do not know how to reach him.'
  )

  function drawBoth() {
    draw([
      row({ id: 'rev-a', priority: 'URGENT', riskLevel: 'urgent', brief: infidelity }),
      row({ id: 'rev-b', priority: 'HIGH', riskLevel: 'high', brief: separation }),
    ])
  }

  it('tells two real briefs apart on the row', () => {
    drawBoth()

    expect(rowFor('rev-a')).toHaveTextContent('Emotional distance and suspicion of infidelity')
    expect(rowFor('rev-b')).toHaveTextContent('He has moved into the spare room and will not speak')
    expect(rowFor('rev-a')).not.toHaveTextContent('spare room')
    expect(rowFor('rev-b')).not.toHaveTextContent('suspicion of infidelity')
  })

  /**
   * Asserted on the rendered cells rather than on the strings, because the
   * failure was never that the briefs were identical -- they differ from the
   * second line onwards. It was that the one line the queue shows was the same
   * on both.
   */
  it('does not print the same cell on every brief-bearing row', () => {
    drawBoth()

    const cellFor = (id: string) => rowFor(id).querySelectorAll('td')[4].textContent

    expect(cellFor('rev-a')).not.toBe(cellFor('rev-b'))
    expect(cellFor('rev-a')).not.toMatch(/===/)
    expect(cellFor('rev-b')).not.toMatch(/===/)
  })

  // A drafted brief and a string the member's browser sent are not the same
  // evidence, and one column held both without saying which.
  it('labels a row that has no brief, and does not label one that has', () => {
    draw([
      row({ id: 'rev-drafted', brief: infidelity, briefSource: 'BRIEF' }),
      row({
        id: 'rev-note',
        brief: 'He has not spoken to me in nine days.',
        briefSource: 'MEMBER_NOTE',
      }),
    ])

    expect(rowFor('rev-note')).toHaveTextContent('Member note - no brief was drafted')
    expect(rowFor('rev-note')).toHaveTextContent('He has not spoken to me in nine days.')
    expect(rowFor('rev-drafted')).not.toHaveTextContent('Member note')
  })
})

describe('marking a breached deadline', () => {
  /**
   * Read off text content with no reference to a class, which is the whole
   * point: the same assertion would pass on a printed copy of the page.
   */
  it('says OVERDUE in words on a breached row', () => {
    draw([urgentOverdue, row()])

    expect(rowFor('rev-urgent')).toHaveTextContent('OVERDUE')
    expect(rowFor('rev-urgent')).toHaveTextContent('1 hour past due')
    expect(rowFor('rev-normal')).not.toHaveTextContent('OVERDUE')
  })

  it('gives the worst row a weight and a rule, not only a hue', () => {
    draw([urgentOverdue, row()])
    const marker = screen.getByTestId('overdue-marker-rev-urgent')

    // Weight and a left rule carry the same signal as the wording for a
    // reviewer skimming the shape of the page rather than reading it.
    expect(marker.className).toMatch(/font-bold/)
    expect(rowFor('rev-urgent')).toHaveAttribute('data-overdue', 'true')
    expect(rowFor('rev-normal')).not.toHaveAttribute('data-overdue')
  })

  /**
   * The rule has to be on a CELL. A border declared on a <tr> is not painted
   * when the table is border-collapse: separate, so on the <tr> it survived
   * only because Tailwind's preflight happens to set collapse globally -- one
   * scoped or dropped reset and a quarter of the overdue marking would go away
   * with nothing failing anywhere.
   */
  it('hangs the rule off a cell, so no CSS reset can take it away', () => {
    draw([urgentOverdue, row()])

    expect(screen.getByTestId('priority-cell-rev-urgent').className).toMatch(/border-l-4/)
    expect(rowFor('rev-urgent').className).not.toMatch(/border-l-4/)
    expect(screen.getByTestId('priority-cell-rev-normal').className).not.toMatch(/border-l-4/)
  })

  // A finished case cannot breach anything. Counting one as overdue is how a
  // queue grows a permanent red row that nobody can clear.
  it('does not call a closed case overdue', () => {
    draw([
      row({
        id: 'rev-done',
        status: 'COMPLETED',
        dueAt: '2026-09-14T08:00:00.000Z',
      }),
    ])
    expect(rowFor('rev-done')).not.toHaveTextContent('OVERDUE')
    expect(rowFor('rev-done')).toHaveTextContent('Closed')
  })
})

describe('how a case is named', () => {
  it('shows a subject pseudonym as one', () => {
    draw([row()])
    expect(rowFor('rev-normal')).toHaveTextContent('subject ref')
  })

  // Two ROW refs say nothing about whether they are the same member, so the
  // label must not read as a person-stable handle.
  it('marks a row-only ref as belonging to the request and not the person', () => {
    draw([row({ id: 'rev-rowref', subjectRefKind: 'ROW', subjectRef: 'rev-rowref' })])
    expect(rowFor('rev-rowref')).toHaveTextContent('request ref only')
    expect(rowFor('rev-rowref')).not.toHaveTextContent('subject ref')
  })
})

describe('claiming a case', () => {
  it('posts to the claim route and re-reads the queue', async () => {
    draw([row()])
    await press(screen.getByRole('button', { name: /claim this case/i }))

    expect(global.fetch).toHaveBeenCalledWith(
      '/api/admin/reviews/rev-normal/claim',
      expect.objectContaining({ method: 'POST' })
    )
    expect(mockRefresh).toHaveBeenCalled()
  })

  // A 409 here means the case moved: somebody else took it, or it was
  // withdrawn. The reviewer has to be told which, in the route's own words.
  it('shows the refusal the route gave and does not pretend the claim landed', async () => {
    replyWith(409, { error: 'Another reviewer holds this case.' })
    draw([row()])

    await press(screen.getByRole('button', { name: /claim this case/i }))

    expect(screen.getByRole('alert')).toHaveTextContent('Another reviewer holds this case.')
    expect(mockRefresh).not.toHaveBeenCalled()
  })

  it('offers no claim on a case somebody already holds', () => {
    draw([claimed])
    expect(screen.queryByRole('button', { name: /claim this case/i })).not.toBeInTheDocument()
  })
})

describe('answering a case', () => {
  it('will not complete a case with nothing written in it', () => {
    draw([claimed])
    expect(screen.getByRole('button', { name: /complete this case/i })).toBeDisabled()
  })

  it('sends the written answer and re-reads the queue', async () => {
    draw([claimed])
    fireEvent.change(screen.getByLabelText(/your answer to the member/i), {
      target: { value: 'Called and spoke with them; safety plan agreed.' },
    })

    await press(screen.getByRole('button', { name: /complete this case/i }))

    expect(global.fetch).toHaveBeenCalledWith(
      '/api/admin/reviews/rev-claimed/complete',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          reviewerFeedback: 'Called and spoke with them; safety plan agreed.',
        }),
      })
    )
    expect(mockRefresh).toHaveBeenCalled()
  })

  it('offers no answer box on a case nobody has claimed', () => {
    draw([row()])
    expect(screen.queryByLabelText(/your answer to the member/i)).not.toBeInTheDocument()
  })
})

/**
 * Two pastors work this queue, and completeReview refuses anybody but the
 * holder of the claim.
 *
 * The box used to be drawn on every CLAIMED row. So the second pastor saw
 * "CLAIMED -- Claimed Sep 15, 09:30" with no indication whose it was, wrote a
 * clinical answer into it, pressed Complete and was told 409 by a route that had
 * known all along. The text survived in local state, so nothing was destroyed --
 * but this file's own standard for `release` is that a control which refuses for
 * most of the people looking at it is worse than no control, and an answer box
 * is a control a reviewer spends real work on before it refuses.
 */
describe('a case somebody else is holding', () => {
  it('offers no answer box on it', () => {
    draw([heldByColleague])

    expect(screen.queryByLabelText(/your answer to the member/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /complete this case/i })).not.toBeInTheDocument()
  })

  it('says so on the row instead of leaving the reviewer to find out', () => {
    draw([heldByColleague])
    const line = rowFor('rev-theirs')

    expect(line).toHaveTextContent('Held by another reviewer')
    // The holder is named by their staff id, which is what the complete
    // endpoint already returns as `heldBy` to this same audience, and is what a
    // supervisor needs in order to go and ask.
    expect(line).toHaveTextContent(OTHER_REVIEWER)
  })

  it('still offers the box on a case this reviewer holds', () => {
    draw([claimed, heldByColleague])

    expect(within(rowFor('rev-claimed')).getByLabelText(/your answer to the member/i)).toBeInTheDocument()
    expect(rowFor('rev-claimed')).toHaveTextContent('Yours')
    expect(within(rowFor('rev-theirs')).queryByLabelText(/your answer to the member/i)).toBeNull()
  })

  // A null reviewerId is nobody's claim. Matching it against an empty viewerId
  // would put the box back on rows the reviewer does not hold, which is this
  // bug again from the other end.
  it('does not treat an unheld case as one this reviewer may answer', () => {
    draw([row({ id: 'rev-odd', status: 'CLAIMED', reviewerId: null })])

    expect(screen.queryByLabelText(/your answer to the member/i)).not.toBeInTheDocument()
    expect(rowFor('rev-odd')).toHaveTextContent('Held by another reviewer')
  })
})

/**
 * The ceiling used to be a `maxLength` on the textarea, which the browser
 * enforces by silently cutting what is pasted. A clinical answer losing its end
 * -- where the plan and the safety advice are -- and nobody being told is worse
 * than a submit that refuses and says why.
 */
describe('an answer that runs past the ceiling', () => {
  const answerBox = () => screen.getByLabelText(/your answer to the member/i)

  it('keeps every character the reviewer pasted', () => {
    draw([claimed])
    const long = 'x'.repeat(FEEDBACK_MAX_LENGTH + 40)
    fireEvent.change(answerBox(), { target: { value: long } })

    expect((answerBox() as HTMLTextAreaElement).value).toHaveLength(FEEDBACK_MAX_LENGTH + 40)
  })

  it('says how much too long it is, and will not send it', () => {
    draw([claimed])
    fireEvent.change(answerBox(), { target: { value: 'x'.repeat(FEEDBACK_MAX_LENGTH + 40) } })

    expect(screen.getByRole('alert')).toHaveTextContent('40 characters too long')
    expect(screen.getByRole('button', { name: /complete this case/i })).toBeDisabled()
  })

  it('shows the count before the limit bites', () => {
    draw([claimed])
    fireEvent.change(answerBox(), { target: { value: 'Called them this morning.' } })

    expect(rowFor('rev-claimed')).toHaveTextContent(`25 of ${FEEDBACK_MAX_LENGTH} characters`)
    expect(screen.getByRole('button', { name: /complete this case/i })).toBeEnabled()
  })
})

describe('revealing who a case belongs to', () => {
  const reveal = () => screen.getByRole('button', { name: /reveal member identity/i })
  const send = () => screen.getByRole('button', { name: /reveal and record/i })

  function stateReason(text: string) {
    fireEvent.change(screen.getByLabelText(/why you need this member's name/i), {
      target: { value: text },
    })
  }

  it('asks for a reason before it will send anything', async () => {
    draw([row()])
    await press(reveal())

    expect(send()).toBeDisabled()
    stateReason('too short')
    expect(send()).toBeDisabled()

    // Not one request has left the page: the reviewer is told what is missing
    // rather than shown the route's 400.
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it('counts padding as nothing, the way the route and the CHECK both do', async () => {
    draw([row()])
    await press(reveal())
    stateReason('          ')
    expect(send()).toBeDisabled()
  })

  it('sends the stated reason and shows the member', async () => {
    replyWith(200, { firstName: 'Ada', lastName: 'Byron', email: 'ada@example.invalid' })
    draw([row()])
    await press(reveal())
    stateReason('Safeguarding referral to local authority')
    await press(send())

    expect(global.fetch).toHaveBeenCalledWith(
      '/api/admin/reviews/rev-normal/identity',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ reason: 'Safeguarding referral to local authority' }),
      })
    )
    expect(screen.getByText('Ada Byron')).toBeInTheDocument()
    expect(screen.getByText('ada@example.invalid')).toBeInTheDocument()
  })

  /**
   * The identity lives in component state for the length of one look and
   * nowhere else. Hiding it must drop it, and looking again must cost another
   * accounted-for reveal -- otherwise the log counts one access where a
   * reviewer made several.
   */
  it('keeps nothing once the reviewer closes it, and asks again next time', async () => {
    replyWith(200, { firstName: 'Ada', lastName: 'Byron', email: 'ada@example.invalid' })
    draw([row()])
    await press(reveal())
    stateReason('Safeguarding referral to local authority')
    await press(send())

    await press(screen.getByRole('button', { name: /hide this member/i }))
    expect(screen.queryByText('Ada Byron')).not.toBeInTheDocument()
    expect(screen.queryByText('ada@example.invalid')).not.toBeInTheDocument()

    await press(reveal())
    stateReason('Follow-up call about the safeguarding referral')
    await press(send())
    expect((global.fetch as jest.Mock).mock.calls).toHaveLength(2)
  })

  it('reports a refused reveal and shows no name', async () => {
    replyWith(429, { error: 'Too many identity reveals' })
    draw([row()])
    await press(reveal())
    stateReason('Safeguarding referral to local authority')
    await press(send())

    expect(screen.getByRole('alert')).toHaveTextContent('Too many identity reveals')
    expect(screen.queryByText(/@example.invalid/)).not.toBeInTheDocument()
  })

  /**
   * The reason a reviewer typed is part of the audit record, not part of the
   * page's address. A query string would put it in browser history, in server
   * logs, and in any referrer header the page emits.
   *
   * Asserted against the router rather than against `window.location`. Nothing
   * in a jsdom test can change the address bar by navigating, so
   * `window.location.search === ''` held whatever the component did; and the
   * realistic regression is a call to `router.push('?reason=...')`, which with
   * a `push`-less mock would have thrown inside send()'s own catch and left
   * every assertion here green. So the router carries all three methods and
   * this checks the two that navigate.
   */
  it('never puts the reason or the member in the address bar', async () => {
    replyWith(200, { firstName: 'Ada', lastName: 'Byron', email: 'ada@example.invalid' })
    draw([row()])
    await press(reveal())
    stateReason('Safeguarding referral to local authority')
    await press(send())

    // The reveal landed, so this is asserted over a component that did the work
    // rather than over one that failed early and navigated nowhere for that
    // reason.
    expect(screen.getByText('Ada Byron')).toBeInTheDocument()

    expect(mockPush).not.toHaveBeenCalled()
    expect(mockReplace).not.toHaveBeenCalled()

    // And if either is ever called for some other reason, neither the stated
    // reason nor the member may be anywhere in what it is handed.
    const navigated = JSON.stringify([...mockPush.mock.calls, ...mockReplace.mock.calls])
    expect(navigated).not.toMatch(/Safeguarding referral/)
    expect(navigated).not.toMatch(/Ada|Byron|ada@example\.invalid/)

    expect(window.location.search).toBe('')
    expect(window.location.hash).toBe('')
  })
})

/**
 * Who sees which of the two moves that take a case out of somebody's hands.
 *
 * The page decides permissions from the viewer's role and the table renders
 * only what they allow, so a STAFF reviewer must never be shown a release
 * control -- the release route answers them 401, and a button that can only
 * fail is a dead button.
 */
describe('which withdraw and release controls a viewer is offered', () => {
  const withdrawIn = (id: string) =>
    within(rowFor(id)).queryByRole('button', { name: /withdraw case from the queue/i })
  const releaseIn = (id: string) =>
    within(rowFor(id)).queryByRole('button', { name: /release claim to the queue/i })

  const done = row({
    id: 'rev-done',
    status: 'COMPLETED',
    claimedAt: '2026-09-15T09:30:00.000Z',
    reviewerId: OTHER_REVIEWER,
  })
  const withdrawn = row({ id: 'rev-withdrawn', status: 'CANCELLED' })

  it('offers a STAFF viewer withdraw on open cases and release on none', () => {
    draw([row(), claimed, heldByColleague, done, withdrawn], { permissions: STAFF_PERMISSIONS })

    expect(withdrawIn('rev-normal')).toBeInTheDocument()
    expect(withdrawIn('rev-claimed')).toBeInTheDocument()
    expect(withdrawIn('rev-theirs')).toBeInTheDocument()

    expect(screen.queryByRole('button', { name: /release/i })).toBeNull()
  })

  it('offers a supervisor both, with release only where there is a claim', () => {
    draw([row(), heldByColleague, done, withdrawn], { permissions: SUPERVISOR_PERMISSIONS })

    expect(withdrawIn('rev-normal')).toBeInTheDocument()
    expect(withdrawIn('rev-theirs')).toBeInTheDocument()
    expect(releaseIn('rev-theirs')).toBeInTheDocument()

    // Nobody holds a waiting case, so there is nothing to release.
    expect(releaseIn('rev-normal')).toBeNull()
  })

  it('offers neither on a case that is already finished', () => {
    draw([done, withdrawn], { permissions: SUPERVISOR_PERMISSIONS })

    for (const id of ['rev-done', 'rev-withdrawn']) {
      expect(withdrawIn(id)).toBeNull()
      expect(releaseIn(id)).toBeNull()
    }
  })

  it('offers neither when the page grants neither', () => {
    draw([row(), heldByColleague], { permissions: { cancel: false, release: false } })

    expect(screen.queryByRole('button', { name: /withdraw/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /release/i })).toBeNull()
  })

  it('keeps an overdue urgent case marked in words beside the new controls', () => {
    draw([urgentOverdue], { permissions: SUPERVISOR_PERMISSIONS })

    expect(within(rowFor('rev-urgent')).getByText(/OVERDUE/)).toBeInTheDocument()
    expect(rowFor('rev-urgent')).toHaveAttribute('data-overdue', 'true')
    expect(withdrawIn('rev-urgent')).toBeInTheDocument()
  })
})

describe('withdrawing a case', () => {
  const open = () => screen.getByRole('button', { name: /withdraw case from the queue/i })
  const proceed = () => screen.getByRole('button', { name: /^continue$/i })
  const confirm = () => screen.getByRole('button', { name: /yes, withdraw the case/i })

  function stateReason(text: string) {
    fireEvent.change(screen.getByLabelText(/why this case is being withdrawn/i), {
      target: { value: text },
    })
  }

  it('will not go further until a reason of the required length is stated', async () => {
    draw([row()])
    await press(open())

    expect(proceed()).toBeDisabled()
    stateReason('too short')
    expect(proceed()).toBeDisabled()
    stateReason('Duplicate of a later request')
    expect(proceed()).toBeEnabled()

    expect(global.fetch).not.toHaveBeenCalled()
  })

  /**
   * Tabs, no-break spaces and an ideographic space are whitespace to JS trim,
   * to the route and to the review_claim_events CHECK. Built from char codes
   * because this repository transliterates non-ASCII in source.
   */
  it('counts padding of any kind as nothing', async () => {
    const pad = [9, 160, 12288, 32].map((code) => String.fromCharCode(code)).join('').repeat(4)
    expect(Array.from(pad)).toHaveLength(16)

    draw([row()])
    await press(open())
    stateReason(pad)
    expect(proceed()).toBeDisabled()
    stateReason(`${pad}short${pad}`)
    expect(proceed()).toBeDisabled()
  })

  it('confirms before sending, and sends nothing if the viewer goes back', async () => {
    draw([row()])
    await press(open())
    stateReason('Member called; already resolved.')
    await press(proceed())

    expect(screen.getByRole('alertdialog')).toHaveTextContent(/cannot be undone/i)
    expect(global.fetch).not.toHaveBeenCalled()

    await press(screen.getByRole('button', { name: /go back/i }))
    expect(global.fetch).not.toHaveBeenCalled()
    // The reason survives going back, so the viewer can amend it.
    expect(screen.getByLabelText(/why this case is being withdrawn/i)).toHaveValue(
      'Member called; already resolved.'
    )
  })

  it('posts only the trimmed reason to the cancel route and re-reads the queue', async () => {
    replyWith(200, { id: 'rev-normal', status: 'CANCELLED' })
    draw([row()])
    await press(open())
    stateReason('   Member called; already resolved.  ')
    await press(proceed())
    await press(confirm())

    expect(global.fetch).toHaveBeenCalledTimes(1)
    const [url, init] = (global.fetch as jest.Mock).mock.calls[0]
    expect(url).toBe('/api/admin/reviews/rev-normal/cancel')
    const body = JSON.parse(init.body)
    expect(body).toEqual({ reason: 'Member called; already resolved.' })
    // The reason is never offered as the member's answer.
    expect(body).not.toHaveProperty('reviewerFeedback')
    expect(mockRefresh).toHaveBeenCalledTimes(1)
  })

  it("shows the refusal in the words of the route and does not re-read the queue", async () => {
    replyWith(409, { error: 'That case moved before this request landed. Reload the queue.' })
    draw([row()])
    await press(open())
    stateReason('Superseded by a later request')
    await press(proceed())
    await press(confirm())

    expect(screen.getByRole('alert')).toHaveTextContent(
      'That case moved before this request landed. Reload the queue.'
    )
    expect(mockRefresh).not.toHaveBeenCalled()
  })

  it('cannot be sent twice while the first request is in flight', async () => {
    let settle: (value: unknown) => void = () => undefined
    global.fetch = jest.fn(
      () =>
        new Promise((resolve) => {
          settle = resolve
        })
    ) as unknown as typeof fetch

    draw([row()])
    await press(open())
    stateReason('Superseded by a later request')
    await press(proceed())
    await press(confirm())

    const sending = screen.getByRole('button', { name: /recording/i })
    expect(sending).toBeDisabled()
    await press(sending)
    expect(global.fetch).toHaveBeenCalledTimes(1)

    await act(async () => {
      settle({ ok: true, status: 200, json: async () => ({}) })
    })
    expect(mockRefresh).toHaveBeenCalledTimes(1)
  })
})

describe('releasing a claim', () => {
  const open = () => screen.getByRole('button', { name: /release claim to the queue/i })
  const proceed = () => screen.getByRole('button', { name: /^continue$/i })
  const confirm = () => screen.getByRole('button', { name: /yes, release the claim/i })

  function stateReason(text: string) {
    fireEvent.change(screen.getByLabelText(/why this claim is being released/i), {
      target: { value: text },
    })
  }

  const holders = {
    [OTHER_REVIEWER]: { name: 'Grace Hopper', email: 'grace@example.invalid' },
  }

  it('shows the supervisor who holds the case, before and at confirmation', async () => {
    draw([heldByColleague], { permissions: SUPERVISOR_PERMISSIONS, holderLabels: holders })
    await press(open())

    expect(screen.getByTestId('release-holder')).toHaveTextContent('Grace Hopper')
    expect(screen.getByTestId('release-holder')).toHaveTextContent(OTHER_REVIEWER)

    stateReason('Reviewer on sick leave; case is urgent')
    await press(proceed())
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).getByTestId('release-holder')).toHaveTextContent('Grace Hopper')
    expect(dialog).toHaveTextContent(/cannot be undone/i)
  })

  it('says plainly when the holder name could not be read, and still shows the account', async () => {
    draw([heldByColleague], { permissions: SUPERVISOR_PERMISSIONS })
    await press(open())

    const holder = screen.getByTestId('release-holder')
    expect(holder).toHaveTextContent(/could not be read/i)
    expect(holder).toHaveTextContent(OTHER_REVIEWER)
  })

  it('requires a reason, confirms, then posts it to the release route', async () => {
    replyWith(200, { id: 'rev-theirs', status: 'PENDING' })
    draw([heldByColleague], { permissions: SUPERVISOR_PERMISSIONS, holderLabels: holders })
    await press(open())

    expect(proceed()).toBeDisabled()
    stateReason('sick')
    expect(proceed()).toBeDisabled()
    stateReason('Reviewer on sick leave; case is urgent')
    await press(proceed())
    expect(global.fetch).not.toHaveBeenCalled()
    await press(confirm())

    const [url, init] = (global.fetch as jest.Mock).mock.calls[0]
    expect(url).toBe('/api/admin/reviews/rev-theirs/release')
    expect(JSON.parse(init.body)).toEqual({ reason: 'Reviewer on sick leave; case is urgent' })
    expect(mockRefresh).toHaveBeenCalledTimes(1)
  })

  it("shows a refused release in the words of the route", async () => {
    replyWith(401, { error: 'Unauthorized' })
    draw([heldByColleague], { permissions: SUPERVISOR_PERMISSIONS })
    await press(open())
    stateReason('Reviewer on sick leave; case is urgent')
    await press(proceed())
    await press(confirm())

    expect(screen.getByRole('alert')).toHaveTextContent('Unauthorized')
    expect(mockRefresh).not.toHaveBeenCalled()
  })
})
