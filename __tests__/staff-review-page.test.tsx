/**
 * The server surfaces the queue is reached through, and what each of them
 * decides before it renders anything.
 *
 * The component the reviewer touches has its own suite in queue-table.test.tsx.
 * What is asserted here is everything that happens above it: who is allowed to
 * see the queue at all, what a hand-edited `?status=` is read as, whether the
 * staff dashboard's tile counts what it claims to count. Where the queue is
 * addressed, and that the old address still leads to it, is
 * review-queue-address.test.ts.
 */
import { fireEvent, render, screen } from '@testing-library/react'

/**
 * `redirect` throws in Next -- it is how a server component stops rendering --
 * so the mock throws too. A recording mock that returned normally would let the
 * page fall through and read the queue it had just refused, and the assertion
 * that matters most below is that nothing is read after a refusal.
 */
jest.mock('next/navigation', () => ({
  redirect: jest.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`)
  }),
  // The table under this page is a client component and calls useRouter.
  useRouter: () => ({ refresh: jest.fn(), push: jest.fn(), replace: jest.fn() }),
}))
jest.mock('@/lib/session', () => ({ requireUser: jest.fn() }))
jest.mock('@/lib/reviews/queue', () => ({ listQueue: jest.fn() }))
// The one place the page reads a staff name. Mocked so the assertions below can
// say exactly who it was asked about -- and that a STAFF viewer asks nothing.
jest.mock('@/lib/reviews/holders', () => ({ describeHolders: jest.fn() }))
// The dashboard asks whether the viewer holds the two admin pages its tiles link
// to; the grant lookup itself is covered against a real database elsewhere.
jest.mock('@/lib/admin-pages/access', () => ({ canOpenAdminPage: jest.fn() }))
jest.mock('next-auth', () => ({ getServerSession: jest.fn() }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/prisma', () => ({
  prisma: {
    beneficiary: { count: jest.fn() },
    event: { count: jest.fn() },
    humanReview: { count: jest.fn() },
  },
}))

import { redirect } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/session'
import { listQueue, type QueueRow } from '@/lib/reviews/queue'
import { describeHolders } from '@/lib/reviews/holders'
import { canOpenAdminPage } from '@/lib/admin-pages/access'
import StaffReviewQueuePage from '@/app/admin/chatrestore-cases/page'
import StaffDashboardPage from '@/app/staff/dashboard/page'
import { GET as listReviews } from '@/app/api/admin/reviews/route'

const asRedirect = () => redirect as unknown as jest.Mock
const asRequireUser = () => requireUser as unknown as jest.Mock
const asListQueue = () => listQueue as unknown as jest.Mock
const reviewCount = () => prisma.humanReview.count as unknown as jest.Mock

function signedInAs(role: string, id = 'staff-1') {
  asRequireUser().mockResolvedValue({
    id,
    email: `${role.toLowerCase()}@example.invalid`,
    firstName: 'Ada',
    lastName: 'Byron',
    role,
    avatar: null,
  })
}

function queueRow(overrides: Partial<QueueRow> = {}): QueueRow {
  return {
    id: 'rev-1',
    subjectRef: '11111111-2222-3333-4444-555555555555',
    subjectRefKind: 'SUBJECT',
    priority: 'URGENT',
    status: 'PENDING',
    dueAt: new Date('2026-09-15T20:00:00.000Z'),
    createdAt: new Date('2026-09-15T08:00:00.000Z'),
    claimedAt: null,
    reviewerId: null,
    riskLevel: 'urgent',
    brief: 'Partner has threatened to leave.',
    briefSource: 'BRIEF',
    plan: null,
    ...overrides,
  }
}

/** Renders the queue page, or returns the address it refused the caller to. */
async function openQueue(status?: string): Promise<string | null> {
  try {
    render(
      await StaffReviewQueuePage({
        searchParams: Promise.resolve(status === undefined ? {} : { status }),
      })
    )
    return null
  } catch (error) {
    const match = /^NEXT_REDIRECT:(.*)$/.exec((error as Error).message)
    if (!match) throw error
    return match[1]
  }
}

const asDescribeHolders = () => describeHolders as unknown as jest.Mock

beforeEach(() => {
  jest.clearAllMocks()
  asListQueue().mockResolvedValue([])
  asDescribeHolders().mockResolvedValue({})
  signedInAs('STAFF')
})

/**
 * The page's own gate, which until now did not exist.
 *
 * `requireUser` asserts a session and an existing user row and returns; it
 * checks nothing about role. So the whole of the authorisation on the
 * pseudonymous clinical queue sat in src/middleware.ts's prefix table, and this
 * slice's own thesis is that the router is not what decides. Any edit to that
 * `matcher`, or a route resolving outside it, would have handed every brief,
 * risk grade, plan and deadline to any signed-in MEMBER with nothing in the
 * page objecting -- while every API route the page drives already carried its
 * own STAFF_ROLES check.
 */
describe('who may open the review queue', () => {
  it.each(['STAFF', 'ADMIN', 'SUPER_ADMIN'])('admits %s, as its endpoints do', async (role) => {
    signedInAs(role)
    expect(await openQueue()).toBeNull()
    expect(asListQueue()).toHaveBeenCalled()
  })

  it.each(['MEMBER', 'VOLUNTEER', 'COACH', 'USER', ''])(
    'refuses %j whatever the middleware would have done',
    async (role) => {
      signedInAs(role)
      expect(await openQueue()).toBe('/unauthorized')
    }
  )

  // The refusal has to happen before the read, not beside it. A page that
  // fetches the queue and then declines to render it has already pulled every
  // brief out of the database for somebody who may not see them.
  it('reads no case at all for a caller it refuses', async () => {
    signedInAs('MEMBER')
    await openQueue()

    expect(asListQueue()).not.toHaveBeenCalled()
    expect(asRedirect()).toHaveBeenCalledWith('/unauthorized')
  })
})

/**
 * `raw in ReviewStatus` was true for every key on Object.prototype. So
 * `?status=toString` was cast to a ReviewStatus, matched no row, and the page
 * printed "No cases in this state." -- which is exactly the empty table reading
 * as "there are no cases" that the filter's own comment says it exists to
 * prevent.
 */
describe('a hand-edited status filter', () => {
  const rows = [queueRow(), queueRow({ id: 'rev-2', status: 'COMPLETED' })]

  it.each(['toString', 'constructor', 'valueOf', 'hasOwnProperty', 'nonsense'])(
    'reads %j as the all-cases view rather than as an empty queue',
    async (status) => {
      asListQueue().mockResolvedValue(rows)
      await openQueue(status)

      expect(screen.queryByText('No cases in this state.')).not.toBeInTheDocument()
      expect(screen.getByTestId('queue-row-rev-1')).toBeInTheDocument()
      expect(screen.getByTestId('queue-row-rev-2')).toBeInTheDocument()
    }
  )

  it('still honours a real status', async () => {
    asListQueue().mockResolvedValue(rows)
    await openQueue('COMPLETED')

    expect(screen.queryByTestId('queue-row-rev-1')).not.toBeInTheDocument()
    expect(screen.getByTestId('queue-row-rev-2')).toBeInTheDocument()
  })
})

/**
 * The same construct in the listing endpoint fails differently and worse: the
 * value reaches Prisma as an enum member that does not exist, which throws, and
 * the route's catch turns a malformed query string into a 500.
 */
describe('GET /api/admin/reviews with a prototype key for a status', () => {
  function get(status: string) {
    return listReviews({
      nextUrl: new URL(`http://localhost/api/admin/reviews?status=${status}`),
    } as never)
  }

  beforeEach(() => {
    ;(getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'staff-1', role: 'STAFF' } })
  })

  it.each(['toString', 'constructor', 'valueOf'])('answers 400, not 500, for %j', async (status) => {
    const res = await get(status)

    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ error: 'Unknown review status' })
    expect(asListQueue()).not.toHaveBeenCalled()
  })

  it('still lists for a real status', async () => {
    asListQueue().mockResolvedValue([queueRow()])
    const res = await get('PENDING')

    expect(res.status).toBe(200)
    expect(asListQueue()).toHaveBeenCalledWith({ status: 'PENDING' })
  })
})

/**
 * The tile on the staff dashboard, and the second number under it.
 *
 * The headline count is PENDING plus overdue claims. On its own it cannot tell
 * a normal morning from a day somebody has to reorganise: nine waiting with
 * nothing late and nine waiting with six late are the same number. The URGENT
 * SLA is sixty minutes, so that difference is the whole of what the tile is
 * for.
 */
describe('the staff dashboard review tile', () => {
  function counts(open: number, overdue: number) {
    ;(prisma.beneficiary.count as jest.Mock).mockResolvedValue(12)
    ;(prisma.event.count as jest.Mock).mockResolvedValue(3)
    reviewCount().mockResolvedValueOnce(open).mockResolvedValueOnce(overdue)
  }

  it('counts the open work as PENDING plus the claims that went past their deadline', async () => {
    counts(9, 6)
    render(await StaffDashboardPage())

    expect(reviewCount().mock.calls[0][0].where).toEqual({
      OR: [{ status: 'PENDING' }, { status: 'CLAIMED', dueAt: { lt: expect.any(Date) } }],
    })
  })

  // Both open states, not only CLAIMED: a PENDING case past its deadline is the
  // plainer failure of the two, because nobody has picked it up at all.
  it('counts as overdue every open case past its deadline', async () => {
    counts(9, 6)
    render(await StaffDashboardPage())

    expect(reviewCount().mock.calls[1][0].where).toEqual({
      status: { in: ['PENDING', 'CLAIMED'] },
      dueAt: { lt: expect.any(Date) },
    })
  })

  // One clock for both queries, so the tile cannot count a case as open against
  // one "now" and as overdue against another.
  it('asks both questions against the same moment', async () => {
    counts(9, 6)
    render(await StaffDashboardPage())

    const onTheOpenCount = reviewCount().mock.calls[0][0].where.OR[1].dueAt.lt
    const onTheOverdueCount = reviewCount().mock.calls[1][0].where.dueAt.lt

    expect(onTheOpenCount).toBeInstanceOf(Date)
    expect(onTheOpenCount.getTime()).toBe(onTheOverdueCount.getTime())
  })

  /**
   * Said in words, not in colour alone -- the same standard the queue's own
   * overdue marking is held to. A tile whose only difference at nine in the
   * morning is that it turned red says nothing on paper, nothing in a
   * screenshot pasted into a handover note, and nothing to a colour-blind
   * reader.
   */
  it('says how many are late, in words', async () => {
    counts(9, 6)
    render(await StaffDashboardPage())

    expect(screen.getByText('9')).toBeInTheDocument()
    expect(screen.getByText('6 past their deadline')).toBeInTheDocument()
  })

  // A tile that never reads clear is a tile nobody reads. Nothing late has to
  // be sayable too.
  it('says so plainly when nothing is late', async () => {
    counts(4, 0)
    render(await StaffDashboardPage())

    expect(screen.getByText('None past deadline')).toBeInTheDocument()
    expect(screen.queryByText(/past their deadline/)).not.toBeInTheDocument()
  })

  it('points the tile at the queue where it is served, not at the address that forwards to it', async () => {
    counts(4, 0)
    render(await StaffDashboardPage())

    const tile = screen.getByText('Cases awaiting review').closest('a')
    expect(tile).toHaveAttribute('href', '/admin/chatrestore-cases')
  })

  // These two tiles link into /admin, where a staff member without the page is
  // sent to /unauthorized. The number is shown to everyone; the link only to
  // whoever can follow it.
  describe('the Beneficiaries and Upcoming events tiles', () => {
    const grants = (held: string[]) =>
      (canOpenAdminPage as jest.Mock).mockImplementation(async (_user, key: string) =>
        held.includes(key)
      )

    it('link to the page when the viewer holds it', async () => {
      counts(4, 0)
      grants(['beneficiaries', 'events'])
      render(await StaffDashboardPage())

      expect(screen.getByText('Beneficiaries').closest('a')).toHaveAttribute(
        'href',
        '/admin/beneficiaries'
      )
      expect(screen.getByText('Upcoming events').closest('a')).toHaveAttribute(
        'href',
        '/admin/events'
      )
    })

    it('show the number without a link when the viewer does not', async () => {
      counts(4, 0)
      grants([])
      render(await StaffDashboardPage())

      expect(screen.getByText('Beneficiaries').closest('a')).toBeNull()
      expect(screen.getByText('Upcoming events').closest('a')).toBeNull()
      expect(screen.getByText('12')).toBeInTheDocument()
      expect(screen.getByText('3')).toBeInTheDocument()
    })

    it('decide each tile on its own page', async () => {
      counts(4, 0)
      grants(['events'])
      render(await StaffDashboardPage())

      expect(screen.getByText('Beneficiaries').closest('a')).toBeNull()
      expect(screen.getByText('Upcoming events').closest('a')).toHaveAttribute(
        'href',
        '/admin/events'
      )
    })
  })
})

/**
 * The page is what knows the viewer's role, so it is what decides which of the
 * two new controls a person is offered. Asserted through the rendered page
 * rather than the table alone, because a table that is handed the wrong
 * permissions renders the wrong buttons perfectly.
 */
describe('which queue moves the page offers each role', () => {
  const rows = () => [
    queueRow(),
    queueRow({
      id: 'rev-held',
      status: 'CLAIMED',
      claimedAt: new Date('2026-09-15T09:00:00.000Z'),
      reviewerId: 'staff-holder',
    }),
  ]

  it('gives a STAFF reviewer withdraw and never release, and reads no staff names', async () => {
    signedInAs('STAFF')
    asListQueue().mockResolvedValue(rows())
    await openQueue()

    expect(screen.getAllByRole('button', { name: /withdraw case from the queue/i })).toHaveLength(2)
    expect(screen.queryByRole('button', { name: /release/i })).not.toBeInTheDocument()
    expect(asDescribeHolders()).not.toHaveBeenCalled()
  })

  it.each(['ADMIN', 'SUPER_ADMIN'])(
    'gives %s withdraw on every open case and release on the claimed one',
    async (role) => {
      signedInAs(role)
      asListQueue().mockResolvedValue(rows())
      asDescribeHolders().mockResolvedValue({
        'staff-holder': { name: 'Grace Hopper', email: 'grace@example.invalid' },
      })
      await openQueue()

      expect(screen.getAllByRole('button', { name: /withdraw case from the queue/i })).toHaveLength(2)
      const releases = screen.getAllByRole('button', { name: /release claim to the queue/i })
      expect(releases).toHaveLength(1)
      // Only the holders of claimed rows are looked up.
      expect(asDescribeHolders()).toHaveBeenCalledWith(['staff-holder'])

      fireEvent.click(releases[0])
      expect(await screen.findByTestId('release-holder')).toHaveTextContent('Grace Hopper')
    }
  )
})
