import { withRls } from '@/lib/rls'
import { workspacePageUser } from '@/lib/chatrestore/page-user'
import { WorkspaceShell } from '@/components/ai/WorkspaceShell'
import { CollectionsBrowser } from '@/components/ai/CollectionsBrowser'
import { MAX_COLLECTIONS_PER_USER } from '@/lib/chatrestore/workspace'

export const metadata = { title: 'Collections - ChatRestore' }
export const dynamic = 'force-dynamic'

/**
 * The member's library.
 *
 * The shelf is rendered on the server so the page arrives with content rather
 * than a spinner; item bodies are sealed and are only fetched -- and only
 * decrypted -- when a collection is opened.
 */
export default async function CollectionsPage() {
  const user = await workspacePageUser()

  const collections = await withRls(user.id, user.role, (tx) =>
    tx.chatRestoreCollection.findMany({
      where: { userId: user.id },
      orderBy: { updatedAt: 'desc' },
      take: MAX_COLLECTIONS_PER_USER,
      select: {
        id: true,
        name: true,
        description: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { items: true } },
      },
    })
  )

  return (
    <WorkspaceShell
      user={user}
      active="collections"
      title="Collections"
      subtitle="Your library. A conversation can be closed, locked or deleted, and anything useful in it goes with it -- so what you want to keep lives here instead. Every saved item is encrypted the same way your conversations are."
    >
      <CollectionsBrowser
        initial={collections.map((c) => ({
          id: c.id,
          name: c.name,
          description: c.description,
          itemCount: c._count.items,
          createdAt: c.createdAt.toISOString(),
          updatedAt: c.updatedAt.toISOString(),
        }))}
      />
    </WorkspaceShell>
  )
}
