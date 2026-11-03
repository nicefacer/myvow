/**
 * The workspace's own shape: its navigation, and the fixed vocabularies the
 * Projects and Collections surfaces are allowed to store.
 *
 * This replaces COMING_SOON_NAV in src/components/ai/Workspace.tsx, which
 * rendered six disabled items with a "Soon" pill. That was the honest thing to
 * do while nothing served them -- a nav item that 404s costs more trust than
 * one admitting it is not ready, and this product is for people already short
 * of trust. Now that the pages exist, the nav is real, and it lives here so
 * the chat sidebar and the six pages cannot disagree about what the workspace
 * contains or which item is highlighted.
 *
 * `status` is the remaining honesty. Three of the six keep state and do their
 * job; three are built but wait on a weight that is still training, and they
 * say so on the page rather than in a disabled button, because a page that
 * explains what is coming is worth reaching and a greyed-out label is not.
 *
 * Plain ASCII only, like the rest of this repository.
 */

/** Lucide icon names, resolved by the components that render the nav. */
export type WorkspaceIcon =
  | 'ImageIcon'
  | 'Library'
  | 'FolderOpen'
  | 'Plug'
  | 'Wand2'
  | 'CalendarClock'

export interface WorkspaceNavItem {
  /** Stable key, used to mark the active item. */
  key: string
  label: string
  /** Path within the ChatRestore host, under the /app workspace. */
  href: string
  icon: WorkspaceIcon
  /**
   * 'live'    -- serves real data the member owns.
   * 'preview' -- the page is built and useful to read, but the model behind it
   *              is still in training, so it cannot produce anything yet.
   */
  status: 'live' | 'preview'
}

export const WORKSPACE_NAV: readonly WorkspaceNavItem[] = [
  { key: 'images', label: 'Images', href: '/app/images', icon: 'ImageIcon', status: 'preview' },
  { key: 'collections', label: 'Collections', href: '/app/collections', icon: 'Library', status: 'live' },
  { key: 'projects', label: 'Projects', href: '/app/projects', icon: 'FolderOpen', status: 'live' },
  { key: 'connectors', label: 'Connectors', href: '/app/connectors', icon: 'Plug', status: 'live' },
  { key: 'vibe-koda', label: 'Vibe Koda', href: '/app/vibe-koda', icon: 'Wand2', status: 'preview' },
  { key: 'plan', label: 'Plan', href: '/app/plan', icon: 'CalendarClock', status: 'preview' },
] as const

/**
 * Accents a project may carry.
 *
 * A token, never a hex or a Tailwind class: the column stores one of these
 * strings, so restyling the palette is a change here and not a data migration.
 * `swatch` and `ring` are the classes the UI maps them to.
 */
export const PROJECT_COLORS = [
  { token: 'rose', label: 'Rose', swatch: 'bg-mv-rose', ring: 'ring-mv-rose' },
  { token: 'amber', label: 'Amber', swatch: 'bg-amber-400', ring: 'ring-amber-400' },
  { token: 'emerald', label: 'Emerald', swatch: 'bg-emerald-400', ring: 'ring-emerald-400' },
  { token: 'sky', label: 'Sky', swatch: 'bg-sky-400', ring: 'ring-sky-400' },
  { token: 'violet', label: 'Violet', swatch: 'bg-violet-400', ring: 'ring-violet-400' },
  { token: 'slate', label: 'Slate', swatch: 'bg-slate-400', ring: 'ring-slate-400' },
] as const

export type ProjectColor = (typeof PROJECT_COLORS)[number]['token']

/** Whether a string is a colour this app will store. */
export function isProjectColor(value: unknown): value is ProjectColor {
  return typeof value === 'string' && PROJECT_COLORS.some((c) => c.token === value)
}

/** The classes for a stored token, falling back to the default accent. */
export function projectColor(token: string) {
  return PROJECT_COLORS.find((c) => c.token === token) ?? PROJECT_COLORS[0]
}

/**
 * The kinds of thing a member can keep in a collection.
 *
 * Mirrors the ChatRestoreSavedKind enum in prisma/schema.prisma. Kept here as
 * well so the UI can label and order them without importing the Prisma client
 * into a browser bundle; the test in __tests__/chatrestore-workspace.test.ts
 * fails if the two drift apart.
 */
export const SAVED_KINDS = [
  { value: 'SCRIPTURE', label: 'Scripture' },
  { value: 'PRAYER', label: 'Prayer' },
  { value: 'GUIDANCE', label: 'Guidance' },
  { value: 'ASSIGNMENT', label: 'Assignment' },
  { value: 'NOTE', label: 'Note' },
] as const

export type SavedKind = (typeof SAVED_KINDS)[number]['value']

export function isSavedKind(value: unknown): value is SavedKind {
  return typeof value === 'string' && SAVED_KINDS.some((k) => k.value === value)
}

/** The label for a stored kind. */
export function savedKindLabel(value: string): string {
  return SAVED_KINDS.find((k) => k.value === value)?.label ?? 'Note'
}

/* ---------------------------------------------------------------------------
   Limits.

   Both are per member and deliberately generous -- they are there to bound a
   runaway client or a scripted abuse of the endpoints, not to ration the
   product. A member who hits one is told the number.
   --------------------------------------------------------------------------- */

export const MAX_PROJECTS_PER_USER = 100
export const MAX_COLLECTIONS_PER_USER = 100
export const MAX_ITEMS_PER_COLLECTION = 500

/** The longest a name or a saved item's title may be. */
export const MAX_NAME_LENGTH = 120
/** The longest a project or collection description may be. */
export const MAX_DESCRIPTION_LENGTH = 500
/** The longest body a saved item may carry, before sealing. */
export const MAX_ITEM_BODY_LENGTH = 20_000
