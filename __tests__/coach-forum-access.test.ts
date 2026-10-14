/**
 * @jest-environment node
 */
import { canView, canPost, canComment, canModerate, type ForumRole } from '@/lib/coach-forum/access'

const roles: ForumRole[] = ['OWNER', 'MEMBER', 'BANNED', 'NONE']

describe('canView', () => {
  it('owner always views, even a disabled forum', () => {
    expect(canView('OWNER', { isActive: false })).toBe(true)
    expect(canView('OWNER', { isActive: true })).toBe(true)
  })
  it('member views only an active forum', () => {
    expect(canView('MEMBER', { isActive: true })).toBe(true)
    expect(canView('MEMBER', { isActive: false })).toBe(false)
  })
  it('banned and none never view', () => {
    for (const isActive of [true, false]) {
      expect(canView('BANNED', { isActive })).toBe(false)
      expect(canView('NONE', { isActive })).toBe(false)
    }
  })
})

describe('canPost', () => {
  it('member posts only when active and members may post', () => {
    expect(canPost('MEMBER', { isActive: true, membersCanPost: true })).toBe(true)
    expect(canPost('MEMBER', { isActive: true, membersCanPost: false })).toBe(false)
    expect(canPost('MEMBER', { isActive: false, membersCanPost: true })).toBe(false)
  })
  it('owner always posts', () => {
    expect(canPost('OWNER', { isActive: false, membersCanPost: false })).toBe(true)
  })
  it('banned and none never post', () => {
    expect(canPost('BANNED', { isActive: true, membersCanPost: true })).toBe(false)
    expect(canPost('NONE', { isActive: true, membersCanPost: true })).toBe(false)
  })
})

describe('canComment', () => {
  it('member comments only when active and comments allowed', () => {
    expect(canComment('MEMBER', { isActive: true, allowComments: true })).toBe(true)
    expect(canComment('MEMBER', { isActive: true, allowComments: false })).toBe(false)
    expect(canComment('MEMBER', { isActive: false, allowComments: true })).toBe(false)
  })
  it('owner always comments', () => {
    expect(canComment('OWNER', { isActive: false, allowComments: false })).toBe(true)
  })
  it('banned and none never comment', () => {
    expect(canComment('BANNED', { isActive: true, allowComments: true })).toBe(false)
    expect(canComment('NONE', { isActive: true, allowComments: true })).toBe(false)
  })
})

describe('canModerate', () => {
  it('only the owner moderates', () => {
    expect(roles.filter(canModerate)).toEqual(['OWNER'])
  })
})
