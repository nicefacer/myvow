/**
 * Where Group Oversight lives for each role.
 *
 * Slice 25a: the view used to be a standalone page at /oversight/groups,
 * outside every dashboard, so following the sidebar link took the user out of
 * their portal chrome. It now renders inside each eligible role's own
 * dashboard. /oversight/groups survives only as a redirect to the right one,
 * so bookmarks and notification links keep working.
 *
 * Pure module: no database or session access, safe to unit test and to import
 * from client code.
 */
export const OVERSIGHT_PATHS = {
  COACH: '/coach/provider-dashboard/group-oversight',
  VOLUNTEER: '/ambassador/dashboard/group-oversight',
  ADMIN: '/admin/group-oversight',
  SUPER_ADMIN: '/admin/group-oversight',
} as const

/**
 * The in-dashboard oversight page for a role, or null when the role has no
 * oversight access (callers 404, matching requireOversightUser's fail-closed
 * rule). Mirrors OVERSIGHT_ROLES in ./oversight.ts.
 */
export function oversightPathFor(role: string | null | undefined): string | null {
  if (!role) return null
  return (OVERSIGHT_PATHS as Record<string, string>)[role] ?? null
}
