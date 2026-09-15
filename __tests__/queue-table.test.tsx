import { render, screen, fireEvent, act, within } from '@testing-library/react'
import { format } from 'date-fns'
import { QueueTable, type QueueTableRow } from '@/components/reviews/QueueTable'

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

const mockRefresh = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mockRefresh }) }))

/** Noon, as every fixture below is positioned against. */
const NOW = Date.parse('2026-09-15T12:00:00.000Z')

const REASON_MIN_LENGTH = 10
const FEEDBACK_MAX_LENGTH = 10_000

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
    riskLevel: 'low',
    brief: 'Asked for help with a communication pattern.',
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

const claimed = row({
  id: 'rev-claimed',
  status: 'CLAIMED',
  claimedAt: '2026-09-15T09:30:00.000Z',
  dueAt: '2026-09-16T08:00:00.000Z',
})

function draw(rows: QueueTableRow[]) {
  render(
    <QueueTable
      rows={rows}
      now={NOW}
      reasonMinLength={REASON_MIN_LENGTH}
      feedbackMaxLength={FEEDBACK_MAX_LENGTH}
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
    draw([urgentOverdue])
    const marker = screen.getByTestId('overdue-marker-rev-urgent')

    // Weight and a left rule carry the same signal as the wording for a
    // reviewer skimming the shape of the page rather than reading it.
    expect(marker.className).toMatch(/font-bold/)
    expect(rowFor('rev-urgent').className).toMatch(/border-l-4/)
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

  // The reason a reviewer typed is part of the audit record, not part of the
  // page's address. A query string would put it in browser history, in server
  // logs, and in any referrer header the page emits.
  it('never puts the reason or the member in the address bar', async () => {
    replyWith(200, { firstName: 'Ada', lastName: 'Byron', email: 'ada@example.invalid' })
    draw([row()])
    await press(reveal())
    stateReason('Safeguarding referral to local authority')
    await press(send())

    expect(window.location.search).toBe('')
    expect(window.location.hash).toBe('')
  })
})
