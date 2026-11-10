import { Globe } from 'lucide-react'
import { roleBadgeLabel } from '@/lib/community/access'

/**
 * The author line shown above a post or comment: first name + a role badge
 * (Coach/Staff/Admin/Ambassador/Member via roleBadgeLabel), or a neutral
 * "Anonymous" when the author chose to post anonymously.
 *
 * Deliberately never "Anonymous Sister" -- the room is open to anyone
 * (coaches, staff, ambassadors), not only members, so a gendered/familial
 * label baked into anonymity is wrong for this audience.
 */
export function PostAuthorLine({
  firstName,
  role,
  isAnonymous,
  createdAt,
  edited = false,
}: {
  firstName: string
  role: string
  isAnonymous: boolean
  createdAt: string | Date
  edited?: boolean
}) {
  return (
    <div className="flex items-center gap-2 text-sm font-semibold text-mv-plum mb-3">
      {isAnonymous ? (
        <span className="text-mv-ink/65 font-normal">Anonymous</span>
      ) : (
        <>
          <span>{firstName}</span>
          <span className="text-[11px] uppercase tracking-wide font-bold px-1.5 py-0.5 rounded-full bg-mv-plum/10 text-mv-plum/80">
            {roleBadgeLabel(role)}
          </span>
        </>
      )}
      <span className="text-mv-ink/30 font-normal ml-auto flex items-center gap-1.5 text-xs">
        {edited && <span className="italic normal-case">Edited</span>}
        <Globe className="w-3 h-3" /> {new Date(createdAt).toLocaleString()}
      </span>
    </div>
  )
}
