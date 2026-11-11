import { withRls } from '@/lib/rls'
import { workspacePageUser } from '@/lib/chatrestore/page-user'
import { WorkspaceShell } from '@/components/ai/WorkspaceShell'
import { ProjectsBoard } from '@/components/ai/ProjectsBoard'
import { MAX_PROJECTS_PER_USER } from '@/lib/chatrestore/workspace'

export const metadata = { title: 'Projects - ChatRestore' }
export const dynamic = 'force-dynamic'

/**
 * Projects -- folders for conversations.
 *
 * Counts only, never thread titles: a title is generated from the member's
 * first message, so listing them here would print the content of her
 * conversations on a page about organising them. See the note in
 * src/components/ai/ProjectsBoard.tsx.
 */
export default async function ProjectsPage() {
  const user = await workspacePageUser()

  const projects = await withRls(user.id, user.role, (tx) =>
    tx.chatRestoreProject.findMany({
      where: { userId: user.id, archivedAt: null },
      orderBy: { updatedAt: 'desc' },
      take: MAX_PROJECTS_PER_USER,
      select: {
        id: true,
        name: true,
        description: true,
        color: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { conversations: true } },
      },
    })
  )

  return (
    <WorkspaceShell
      user={user}
      active="projects"
      title="Projects"
      subtitle="Keep separate things separate. Someone working through a move, a conversation with in-laws and a boundary at the same time should not have all three in one list."
    >
      <ProjectsBoard
        initial={projects.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
          color: p.color,
          conversationCount: p._count.conversations,
          createdAt: p.createdAt.toISOString(),
          updatedAt: p.updatedAt.toISOString(),
        }))}
      />
    </WorkspaceShell>
  )
}
