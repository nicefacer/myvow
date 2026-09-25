import { getIdentity } from '@/lib/identity'

/**
 * Names for the staff accounts currently holding claimed cases.
 *
 * A supervisor releasing a claim is undoing somebody's work on a member's
 * case, and a bare account id does not tell them whose. This resolves the
 * holders -- staff, never members -- through the identity module, which is the
 * one place allowed to open a sealed name. The member side of every row stays
 * pseudonymous; nothing here is keyed by or returns anything about a member.
 *
 * Only the page's supervisor view calls this, because release is the only
 * control that needs it, and resolving colleagues' names for every reviewer on
 * every render would be reading identities nobody asked for.
 */

/** A holder as the release control shows them. `name` is null when it could not be read. */
export interface HolderLabel {
  name: string | null
  email: string | null
}

export async function describeHolders(
  staffUserIds: readonly string[]
): Promise<Record<string, HolderLabel>> {
  const unique = Array.from(new Set(staffUserIds))
  const entries = await Promise.all(
    unique.map(async (id): Promise<[string, HolderLabel]> => {
      try {
        const identity = await getIdentity(id)
        if (!identity) return [id, { name: null, email: null }]
        const name = `${identity.firstName} ${identity.lastName}`.trim()
        return [id, { name: name || null, email: identity.email }]
      } catch (error) {
        // Degraded to "name unavailable" rather than failing the whole queue:
        // a key problem opening one colleague's sealed name must not hide every
        // member's case from the people working them. The control still shows
        // the account id, which is enough to act on. Logged by shape only --
        // the id is a staff key, and no name was read.
        console.error('[reviews] holder name unavailable', {
          staffUserId: id,
          error: (error as Error)?.name ?? 'unknown',
        })
        return [id, { name: null, email: null }]
      }
    })
  )
  return Object.fromEntries(entries)
}
