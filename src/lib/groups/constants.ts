/**
 * Slice 15a: fixed-set constants for the group leader application, shared by
 * the domain layer (src/lib/groups/applications.ts, which re-exports these)
 * and the client-side application form (src/components/groups/GroupsHub.tsx).
 *
 * Deliberately has NO import of `@/lib/prisma` or anything else server-only
 * -- applications.ts pulls in Prisma at module scope, which cannot be
 * bundled into a 'use client' component, so these small fixed sets live in
 * their own client-safe module instead of being duplicated.
 */

/** The fixed set of program activities a group application may select. */
export const PROGRAM_ACTIVITIES = [
  'BIBLE_STUDY',
  'PRAISE',
  'PRAYER',
  'COUNSELLING',
  'SHOW_OF_LOVE',
] as const

export type ProgramActivity = (typeof PROGRAM_ACTIVITIES)[number]

/** Human-readable labels for the fixed activity set, for form UI. */
export const PROGRAM_ACTIVITY_LABEL: Record<ProgramActivity, string> = {
  BIBLE_STUDY: 'Bible study',
  PRAISE: 'Praise',
  PRAYER: 'Prayer',
  COUNSELLING: 'Counselling',
  SHOW_OF_LOVE: 'Show of love',
}

export const GROUP_MODES = ['ONLINE', 'OFFLINE', 'BOTH'] as const
export type GroupApplicationMode = (typeof GROUP_MODES)[number]

/** Human-readable labels for the fixed mode set, for form UI. */
export const GROUP_MODE_LABEL: Record<GroupApplicationMode, string> = {
  ONLINE: 'Online only',
  OFFLINE: 'In person only',
  BOTH: 'Both online and in person',
}
