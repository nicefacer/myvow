import { roleBadgeLabel, canModerateRoom } from '@/lib/community/access'

it('maps roles to badge labels', () => {
  expect(roleBadgeLabel('COACH')).toBe('Coach')
  expect(roleBadgeLabel('STAFF')).toBe('Staff')
  expect(roleBadgeLabel('ADMIN')).toBe('Admin')
  expect(roleBadgeLabel('SUPER_ADMIN')).toBe('Admin')
  expect(roleBadgeLabel('VOLUNTEER')).toBe('Ambassador')
  expect(roleBadgeLabel('MEMBER')).toBe('Member')
  expect(roleBadgeLabel('GUEST')).toBe('Member')
})

it('lets the assigned manager and admins moderate, no one else', () => {
  expect(canModerateRoom({ id: 'm', role: 'MEMBER' }, { managerId: 'm' })).toBe(true)
  expect(canModerateRoom({ id: 'x', role: 'ADMIN' }, { managerId: 'm' })).toBe(true)
  expect(canModerateRoom({ id: 'x', role: 'SUPER_ADMIN' }, { managerId: null })).toBe(true)
  expect(canModerateRoom({ id: 'x', role: 'MEMBER' }, { managerId: 'm' })).toBe(false)
})
