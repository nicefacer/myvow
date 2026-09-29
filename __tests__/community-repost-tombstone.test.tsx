import { render, screen, act } from '@testing-library/react'

/**
 * Finding 2 (final whole-branch review, Slice 13): CommunityRoomPanel
 * rendered a soft-deleted repost original's full content unconditionally.
 * This lives in its own file (rather than community-ui.test.tsx) so its
 * '@/lib/prisma' mock gets a clean module registry -- sharing a file with
 * another test that also dynamically imports a prisma-backed server
 * component risks a stale cached module instance across tests.
 */
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
  notFound: () => {
    throw new Error('notFound() called unexpectedly')
  },
}))
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href, ...rest }: any) => <a href={href} {...rest}>{children}</a>,
}))
jest.mock('@/app/actions/covenant-community', () => ({
  editCommunityPost: jest.fn(),
  deleteCommunityPost: jest.fn(),
  editCommunityComment: jest.fn(),
  deleteCommunityComment: jest.fn(),
  createCovenantCommunityPost: jest.fn(),
  createCovenantCommunityComment: jest.fn(),
  toggleCommunityPostLike: jest.fn(),
  toggleCommunityPostFollow: jest.fn(),
  repostCommunityPost: jest.fn(),
}))

const now = new Date()

jest.mock('@/lib/prisma', () => ({
  prisma: {
    covenantCommunityRoom: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'room-1',
        name: 'Healing',
        description: 'A safe room',
        managerId: null,
        posts: [
          {
            id: 'post-1',
            content: 'sharing this again',
            title: null,
            roomId: 'room-1',
            userId: 'user-1',
            isAnonymous: false,
            createdAt: now,
            editedAt: null,
            likeCount: 0,
            repostCount: 0,
            repostOfId: 'orig-1',
            user: { id: 'user-1', role: 'MEMBER' },
            repostOf: {
              id: 'orig-1',
              content: 'the original secret content',
              userId: 'user-2',
              isAnonymous: false,
              deletedAt: now,
            },
            media: [],
            comments: [],
          },
        ],
      }),
    },
    user: { findUnique: jest.fn().mockResolvedValue({ id: 'user-1', role: 'MEMBER' }) },
    communityPostLike: { findMany: jest.fn().mockResolvedValue([]) },
    communityPostFollow: { findMany: jest.fn().mockResolvedValue([]) },
  },
}))

jest.mock('@/lib/identity', () => ({
  getIdentities: jest.fn().mockResolvedValue(
    new Map([
      ['user-1', { firstName: 'Grace' }],
      ['user-2', { firstName: 'Original' }],
    ])
  ),
}))

describe('CommunityRoomPanel repost tombstone', () => {
  it('renders a tombstone instead of the original content when repostOf is soft-deleted', async () => {
    const { CommunityRoomPanel } = await import('@/components/community/CommunityRoomPanel')
    const node = await CommunityRoomPanel({ roomId: 'room-1', userId: 'user-1' })
    await act(async () => {
      render(node as any)
    })

    expect(screen.getByText('This post was removed.')).toBeInTheDocument()
    expect(screen.queryByText('the original secret content')).not.toBeInTheDocument()
  })
})
