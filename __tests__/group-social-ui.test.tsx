import { render, screen, waitFor, fireEvent } from '@testing-library/react'

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
}))
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href, ...rest }: any) => <a href={href} {...rest}>{children}</a>,
}))
jest.mock('@/components/chat/ChatPanel', () => ({ ChatPanel: () => <div /> }))
jest.mock('@/components/chat/MemberMenu', () => ({ MemberMenu: () => <div /> }))

import { FriendsHub } from '@/components/friends/FriendsHub'
import { BlogHub } from '@/components/blog/BlogHub'
import { GroupsHub } from '@/components/groups/GroupsHub'

const MY_GROUPS = [
  { id: 'g1', name: 'Faithful Hearts', description: null, inviteCode: 'ABC', memberCount: 4, role: 'MEMBER' },
  { id: 'g2', name: 'Prayer Warriors', description: null, inviteCode: 'DEF', memberCount: 9, role: 'OWNER' },
]

type Handler = (url: string, init?: RequestInit) => unknown
let handlers: Record<string, Handler>
let calls: { url: string; init?: RequestInit }[]

function res(body: unknown, ok = true) {
  return { ok, json: async () => body } as Response
}

beforeEach(() => {
  calls = []
  handlers = {}
  ;(globalThis as any).fetch = jest.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    // Exact match first, then the longest matching prefix.
    const key =
      Object.keys(handlers).find((k) => url === k) ??
      Object.keys(handlers)
        .filter((k) => url.startsWith(k))
        .sort((a, b) => b.length - a.length)[0]
    if (!key) return res({})
    return res(handlers[key](url, init))
  })
})

function postCall(url: string) {
  return calls.find((c) => c.url === url && c.init?.method === 'POST')
}

describe('friend-post composer group tagging', () => {
  beforeEach(() => {
    handlers['/api/friends/feed'] = () => ({ posts: [] })
    handlers['/api/groups'] = () => ({ groups: MY_GROUPS })
    handlers['/api/friends/posts'] = () => ({ post: { id: 'p1' } })
  })

  it('offers only the callers groups and a group-only toggle disabled until one is chosen', async () => {
    render(<FriendsHub basePath="/client/dashboard" currentUserId="u1" />)
    const select = (await screen.findByLabelText('Tag a group')) as HTMLSelectElement
    const options = Array.from(select.options).map((o) => o.text)
    expect(options).toEqual(['No group', 'Faithful Hearts', 'Prayer Warriors'])

    const toggle = screen.getByLabelText('Share with this group only') as HTMLInputElement
    expect(toggle.disabled).toBe(true)
    fireEvent.change(select, { target: { value: 'g2' } })
    expect(toggle.disabled).toBe(false)
  })

  it('includes groupId and groupOnly in the create POST', async () => {
    render(<FriendsHub basePath="/client/dashboard" currentUserId="u1" />)
    const select = await screen.findByLabelText('Tag a group')
    fireEvent.change(select, { target: { value: 'g1' } })
    fireEvent.click(screen.getByLabelText('Share with this group only'))
    fireEvent.change(screen.getByPlaceholderText(/Share an encouragement/), { target: { value: 'Hello group' } })
    fireEvent.click(screen.getByRole('button', { name: 'Post' }))

    await waitFor(() => expect(postCall('/api/friends/posts')).toBeTruthy())
    expect(JSON.parse(postCall('/api/friends/posts')!.init!.body as string)).toEqual({
      content: 'Hello group',
      groupId: 'g1',
      groupOnly: true,
    })
  })

  it('omits the group fields and hides the selector when the user has no groups', async () => {
    handlers['/api/groups'] = () => ({ groups: [] })
    render(<FriendsHub basePath="/client/dashboard" currentUserId="u1" />)
    await waitFor(() => expect(calls.some((c) => c.url === '/api/groups')).toBe(true))
    expect(screen.queryByLabelText('Tag a group')).not.toBeInTheDocument()

    fireEvent.change(screen.getByPlaceholderText(/Share an encouragement/), { target: { value: 'Plain post' } })
    fireEvent.click(screen.getByRole('button', { name: 'Post' }))
    await waitFor(() => expect(postCall('/api/friends/posts')).toBeTruthy())
    expect(JSON.parse(postCall('/api/friends/posts')!.init!.body as string)).toEqual({ content: 'Plain post' })
  })
})

describe('blog editor group tagging', () => {
  it('includes groupId and groupOnly in the blog create POST', async () => {
    handlers['/api/blog'] = () => ({ posts: [], post: { status: 'PUBLISHED' } })
    handlers['/api/groups'] = () => ({ groups: MY_GROUPS })
    render(<BlogHub basePath="/client/dashboard" currentPlan="STANDER" />)

    fireEvent.click(screen.getByRole('button', { name: 'Write' }))
    const select = await screen.findByLabelText('Tag a group')
    fireEvent.change(select, { target: { value: 'g2' } })
    fireEvent.click(screen.getByLabelText('Share with this group only'))
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'My title' } })
    fireEvent.change(screen.getByLabelText('Content'), { target: { value: 'Body text' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))

    await waitFor(() => expect(postCall('/api/blog')).toBeTruthy())
    expect(JSON.parse(postCall('/api/blog')!.init!.body as string)).toMatchObject({
      title: 'My title',
      content: 'Body text',
      groupId: 'g2',
      groupOnly: true,
    })
  })
})

describe('open group view', () => {
  beforeEach(() => {
    handlers['/api/groups'] = () => ({ groups: MY_GROUPS })
    handlers['/api/groups/g1'] = () => ({
      group: {
        id: 'g1',
        name: 'Faithful Hearts',
        description: null,
        inviteCode: 'ABC',
        isOwner: false,
        memberCount: 4,
        friendsInGroup: 3,
        members: [],
        posts: [],
      },
    })
    handlers['/api/groups/g1/posts-tagged'] = () => ({
      friendPosts: [
        { id: 'fp1', content: 'A tagged friend post', author: 'Ruth', groupOnly: false, createdAt: '2026-10-01T00:00:00Z' },
      ],
      articles: [
        {
          id: 'a1',
          title: 'Tagged Article Title',
          slug: 'tagged-article',
          excerpt: 'Article snippet',
          author: 'Naomi',
          groupOnly: true,
          publishedAt: '2026-10-02T00:00:00Z',
        },
      ],
    })
  })

  it('shows the friends-in-group count and the shared posts list', async () => {
    render(<GroupsHub currentPlan={'FREE' as any} basePath="/client/dashboard" />)
    fireEvent.click((await screen.findAllByRole('button', { name: 'Open' }))[0])

    expect(await screen.findByText('3 of your friends are here')).toBeInTheDocument()
    expect(await screen.findByText('Shared posts')).toBeInTheDocument()
    expect(screen.getByText('A tagged friend post')).toBeInTheDocument()
    expect(screen.getByText(/Ruth/)).toBeInTheDocument()
    const link = screen.getByRole('link', { name: 'Tagged Article Title' })
    expect(link).toHaveAttribute('href', '/client/dashboard/blog/tagged-article')
    expect(screen.getByText('Article snippet')).toBeInTheDocument()
    expect(screen.getByText(/Naomi/)).toBeInTheDocument()
  })

  it('hides the count when none of your friends are in the group', async () => {
    handlers['/api/groups/g1'] = () => ({
      group: {
        id: 'g1',
        name: 'Faithful Hearts',
        description: null,
        inviteCode: 'ABC',
        isOwner: false,
        memberCount: 4,
        friendsInGroup: 0,
        members: [],
        posts: [],
      },
    })
    render(<GroupsHub currentPlan={'FREE' as any} />)
    fireEvent.click((await screen.findAllByRole('button', { name: 'Open' }))[0])
    await screen.findByRole('heading', { name: 'Faithful Hearts' })
    expect(screen.queryByText(/of your friends/)).not.toBeInTheDocument()
  })
})
