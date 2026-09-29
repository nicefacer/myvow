export function roleBadgeLabel(role: string): string {
  switch (role) {
    case 'COACH': return 'Coach'
    case 'STAFF': return 'Staff'
    case 'ADMIN':
    case 'SUPER_ADMIN': return 'Admin'
    case 'VOLUNTEER': return 'Ambassador'
    default: return 'Member'
  }
}

export function canModerateRoom(user: { id: string; role: string }, room: { managerId: string | null }): boolean {
  if (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') return true
  return room.managerId != null && room.managerId === user.id
}
