import { act, fireEvent, render, screen } from '@testing-library/react'
import { PublishingBar } from '@/components/course-builder/PublishingBar'
import { EnrollButton } from '@/components/learn/EnrollButton'
import type { BuilderCourse } from '@/components/course-builder/types'

jest.mock('next/link', () => ({ __esModule: true, default: ({ children, href, ...rest }: any) => <a href={href} {...rest}>{children}</a> }))
const push = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: jest.fn() }) }))
let sessionStatus = 'unauthenticated'
jest.mock('next-auth/react', () => ({ useSession: () => ({ status: sessionStatus }) }))

const base = { id: 'c1', title: 'T', status: 'DRAFT', visibility: 'PUBLIC', liveReleaseId: null, reviewNote: null } as unknown as BuilderCourse

function client() {
  return { publishing: jest.fn(async () => ({ status: 'IN_REVIEW' })) } as any
}

describe('PublishingBar', () => {
  it('offers submit for a ready draft and runs it after flushing edits', async () => {
    const c = client()
    const flush = jest.fn(async () => undefined)
    const onChanged = jest.fn(async () => undefined)
    render(<PublishingBar course={base} client={c} readyToSubmit flush={flush} onChanged={onChanged} />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Submit for review/ }))
    })
    expect(flush).toHaveBeenCalled()
    expect(c.publishing).toHaveBeenCalledWith('submit')
    expect(onChanged).toHaveBeenCalled()
  })

  it('will not submit until the checklist is done', () => {
    render(<PublishingBar course={base} client={client()} readyToSubmit={false} flush={async () => undefined} onChanged={async () => undefined} />)
    expect(screen.getByRole('button', { name: /Submit for review/ })).toBeDisabled()
  })

  it('shows the right actions for each state, and the reviewer note', () => {
    const { rerender } = render(<PublishingBar course={{ ...base, status: 'IN_REVIEW' }} client={client()} readyToSubmit flush={async () => undefined} onChanged={async () => undefined} />)
    expect(screen.getByRole('button', { name: /Withdraw from review/ })).toBeInTheDocument()
    rerender(<PublishingBar course={{ ...base, status: 'PUBLISHED', liveReleaseId: 'r1' }} client={client()} readyToSubmit flush={async () => undefined} onChanged={async () => undefined} />)
    expect(screen.getByRole('button', { name: /Make changes/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Students/ })).toHaveAttribute('href', '/coach/provider-dashboard/courses/c1/students')
    expect(screen.getByText(/^Live/)).toBeInTheDocument()
    rerender(<PublishingBar course={{ ...base, status: 'CHANGES_REQUESTED', reviewNote: 'Add safety resources.' }} client={client()} readyToSubmit flush={async () => undefined} onChanged={async () => undefined} />)
    expect(screen.getByText('Add safety resources.')).toBeInTheDocument()
    rerender(<PublishingBar course={{ ...base, status: 'ARCHIVED' }} client={client()} readyToSubmit flush={async () => undefined} onChanged={async () => undefined} />)
    expect(screen.getByRole('button', { name: /Restore/ })).toBeInTheDocument()
  })

  it('asks before unpublishing', async () => {
    const c = client()
    render(<PublishingBar course={{ ...base, status: 'PUBLISHED', liveReleaseId: 'r1' }} client={c} readyToSubmit flush={async () => undefined} onChanged={async () => undefined} />)
    fireEvent.click(screen.getByRole('button', { name: /^Unpublish$/ }))
    expect(c.publishing).not.toHaveBeenCalled()
    expect(screen.getByText(/keep access to the version they have/)).toBeInTheDocument()
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: /^Unpublish$/ }).at(-1)!)
    })
    expect(c.publishing).toHaveBeenCalledWith('unpublish')
  })
})

describe('EnrollButton', () => {
  beforeEach(() => push.mockReset())

  it('sends signed-out visitors to sign in and back', () => {
    sessionStatus = 'unauthenticated'
    render(<EnrollButton courseId="c1" slug="rebuilding-trust-ab12" label="Enrol now" />)
    fireEvent.click(screen.getByRole('button', { name: 'Enrol now' }))
    expect(push).toHaveBeenCalledWith('/auth/c/login?callbackUrl=%2Flearn%2Frebuilding-trust-ab12')
  })

  it('opens the course after a free enrolment', async () => {
    sessionStatus = 'authenticated'
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ status: 'ACTIVE', courseId: 'c1' }) })) as any
    render(<EnrollButton courseId="c1" slug="s" label="Enrol for free" />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Enrol for free' }))
    })
    expect(push).toHaveBeenCalledWith('/client/dashboard/courses/c1')
  })
})
