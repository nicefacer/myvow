import { render, screen, waitFor, fireEvent, act } from '@testing-library/react'

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
}))
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href, ...rest }: any) => <a href={href} {...rest}>{children}</a>,
}))

import { PostAuthorLine } from '@/components/community/PostAuthorLine'
import { PostOwnerMenu } from '@/components/community/PostOwnerMenu'
import { CommunitySearchBar } from '@/components/community/CommunitySearchBar'

jest.mock('@/app/actions/covenant-community', () => ({
  editCommunityPost: jest.fn(),
  deleteCommunityPost: jest.fn(),
  editCommunityComment: jest.fn(),
  deleteCommunityComment: jest.fn(),
}))

describe('PostAuthorLine', () => {
  it('shows a first name and role badge for a non-anonymous post', () => {
    render(<PostAuthorLine firstName="Grace" role="COACH" isAnonymous={false} createdAt={new Date().toISOString()} />)
    expect(screen.getByText('Grace')).toBeInTheDocument()
    expect(screen.getByText('Coach')).toBeInTheDocument()
  })

  it('shows neutral "Anonymous" for an anonymous post, never "Sister"', () => {
    const { container } = render(
      <PostAuthorLine firstName="Grace" role="MEMBER" isAnonymous createdAt={new Date().toISOString()} />
    )
    expect(container).toHaveTextContent('Anonymous')
    expect(container).not.toHaveTextContent('Sister')
    expect(screen.queryByText('Grace')).not.toBeInTheDocument()
    expect(screen.queryByText('Member')).not.toBeInTheDocument()
  })
})

describe('CommunityPanel landing', () => {
  it('renders the "Myvow Covenant Safe Community" heading and welcome line', async () => {
    jest.doMock('@/lib/prisma', () => ({
      prisma: {
        covenantCommunityRoom: { findMany: jest.fn().mockResolvedValue([]) },
        covenantCommunityPost: { findMany: jest.fn().mockResolvedValue([]) },
      },
    }))
    jest.doMock('@/lib/identity', () => ({ getIdentities: jest.fn().mockResolvedValue(new Map()) }))
    // The landing page also mounts MyPostsTab/CommunitySearchBar, both of
    // which fetch client-side on mount -- stub a harmless empty response so
    // that effect settles instead of hitting a real network call.
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ posts: [], nextCursor: null }) }) as any

    const { CommunityPanel } = await import('@/components/community/CommunityPanel')
    const node = await CommunityPanel({})
    await act(async () => {
      render(node as any)
    })

    expect(screen.getByText('Myvow Covenant Safe Community')).toBeInTheDocument()
    expect(screen.getByText(/Welcome to Myvow Covenant Safe Community/)).toBeInTheDocument()

    jest.dontMock('@/lib/prisma')
    jest.dontMock('@/lib/identity')
  })
})

describe('PostOwnerMenu', () => {
  it('shows Edit/Delete only on the caller\'s own post', () => {
    render(
      <PostOwnerMenu id="p1" kind="post" initialContent="Hello room" canEdit canDelete>
        <p>Hello room</p>
      </PostOwnerMenu>
    )
    expect(screen.getByRole('button', { name: /Edit/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Delete/ })).toBeInTheDocument()
  })

  it('hides Edit/Delete on someone else\'s post', () => {
    render(
      <PostOwnerMenu id="p2" kind="post" initialContent="Not mine" canEdit={false} canDelete={false}>
        <p>Not mine</p>
      </PostOwnerMenu>
    )
    expect(screen.queryByRole('button', { name: /Edit/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument()
    expect(screen.getByText('Not mine')).toBeInTheDocument()
  })

  it('shows only Delete when the viewer can moderate but does not own the post', () => {
    render(
      <PostOwnerMenu id="p3" kind="post" initialContent="Someone else's" canEdit={false} canDelete>
        <p>Someone else&apos;s</p>
      </PostOwnerMenu>
    )
    expect(screen.queryByRole('button', { name: /Edit/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Delete/ })).toBeInTheDocument()
  })
})

describe('CommunitySearchBar', () => {
  beforeEach(() => {
    jest.useFakeTimers()
  })
  afterEach(() => {
    jest.useRealTimers()
    jest.restoreAllMocks()
  })

  it('debounces and calls the autocomplete search endpoint, then lists suggestions', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ suggestions: [{ id: 's1', title: 'Prayer request' }] }),
    })
    global.fetch = fetchMock as any

    render(<CommunitySearchBar roomId="room-1" />)
    fireEvent.change(screen.getByLabelText('Search the community'), { target: { value: 'prayer' } })

    // Not called yet -- still debouncing.
    expect(fetchMock).not.toHaveBeenCalled()

    await act(async () => {
      jest.advanceTimersByTime(300)
    })
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))

    const calledUrl = fetchMock.mock.calls[0][0] as string
    expect(calledUrl).toContain('/api/community/search')
    expect(calledUrl).toContain('autocomplete=1')
    expect(calledUrl).toContain('roomId=room-1')

    await waitFor(() => expect(screen.getByText('Prayer request')).toBeInTheDocument())
  })
})
