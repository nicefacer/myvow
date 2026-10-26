/**
 * Where the case queue lives, and that nothing still points at where it used to.
 *
 * The queue moved out of /admin because middleware gated that whole tree on
 * ADMIN and SUPER_ADMIN while the queue's endpoints admit STAFF. It is back at
 * /admin/chatrestore-cases because the gate is what changed: the registry now
 * names this page, so STAFF and VOLUNTEER are admitted to it. This file holds
 * the address half of that arrangement; who may open the page is
 * staff-review-page.test.tsx.
 */
import { readdirSync, readFileSync, statSync } from 'fs'
import { join, relative, sep } from 'path'

jest.mock('next/navigation', () => ({
  redirect: jest.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`)
  }),
  useRouter: () => ({ refresh: jest.fn(), push: jest.fn(), replace: jest.fn() }),
}))
jest.mock('@/lib/session', () => ({ requireUser: jest.fn() }))
jest.mock('@/lib/reviews/queue', () => ({ listQueue: jest.fn() }))
jest.mock('@/lib/reviews/holders', () => ({ describeHolders: jest.fn() }))

import { requireUser } from '@/lib/session'
import { listQueue } from '@/lib/reviews/queue'
import AdminCaseQueuePage from '@/app/admin/chatrestore-cases/page'
import StaffReviewsRedirect from '@/app/staff/dashboard/reviews/page'

const OLD_ADDRESS = '/staff/dashboard/reviews'
const NEW_ADDRESS = '/admin/chatrestore-cases'

beforeEach(() => {
  jest.clearAllMocks()
  ;(listQueue as jest.Mock).mockResolvedValue([])
  ;(requireUser as jest.Mock).mockResolvedValue({
    id: 'staff-1',
    email: 'staff@example.invalid',
    firstName: 'Ada',
    lastName: 'Byron',
    role: 'STAFF',
    avatar: null,
  })
})

describe('the queue at the admin address', () => {
  it('serves the queue rather than forwarding away from it', async () => {
    await expect(AdminCaseQueuePage({ searchParams: Promise.resolve({}) })).resolves.toBeTruthy()
    expect(listQueue).toHaveBeenCalled()
  })
})

describe('the old staff address', () => {
  async function follow(status?: string | string[]): Promise<string> {
    try {
      await StaffReviewsRedirect({
        searchParams: Promise.resolve(status === undefined ? {} : { status }),
      })
    } catch (error) {
      const match = /^NEXT_REDIRECT:(.*)$/.exec((error as Error).message)
      if (match) return match[1]
      throw error
    }
    throw new Error('the old address rendered instead of redirecting')
  }

  it('forwards to the admin address rather than rendering a second copy of the queue', async () => {
    expect(await follow()).toBe(NEW_ADDRESS)
    expect(listQueue).not.toHaveBeenCalled()
  })

  // A bookmarked or shared link to one view of the queue has to land on that
  // view, not on the default one.
  it('carries the status filter across', async () => {
    expect(await follow('PENDING')).toBe(`${NEW_ADDRESS}?status=PENDING`)
  })

  // The value goes into a URL this server hands to the browser, so it is
  // encoded rather than pasted.
  it('encodes what it carries', async () => {
    expect(await follow('a b&c=d')).toBe(`${NEW_ADDRESS}?status=a%20b%26c%3Dd`)
  })

  it('carries nothing when a repeated parameter makes the filter ambiguous', async () => {
    expect(await follow(['PENDING', 'CANCELLED'])).toBe(NEW_ADDRESS)
  })

  it('does not require a session of its own, since the address it forwards to does', async () => {
    await follow()
    expect(requireUser).not.toHaveBeenCalled()
  })
})

/**
 * The sweep that makes the move complete. A link left on the old address still
 * works, through the redirect, so nothing would ever fail loudly -- every click
 * would just cost a hop and, if the redirect were ever removed, a 404. It reads
 * every source file rather than a list of the ones known today so a link added
 * later is caught too.
 */
describe('links to the old address', () => {
  const SRC = join(process.cwd(), 'src')
  const REDIRECT_FILE = join(SRC, 'app', 'staff', 'dashboard', 'reviews', 'page.tsx')

  function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const full = join(dir, name)
      if (statSync(full).isDirectory()) return sourceFiles(full)
      return /\.(tsx?|jsx?|mdx?|json)$/.test(name) ? [full] : []
    })
  }

  it('sweeps a real tree', () => {
    expect(sourceFiles(SRC).length).toBeGreaterThan(100)
    expect(sourceFiles(SRC)).toContain(REDIRECT_FILE)
  })

  it('leaves none outside the redirect itself', () => {
    const offenders = sourceFiles(SRC)
      .filter((file) => file !== REDIRECT_FILE)
      .filter((file) => readFileSync(file, 'utf8').includes(OLD_ADDRESS))
      .map((file) => relative(process.cwd(), file).split(sep).join('/'))

    expect(offenders).toEqual([])
  })
})
