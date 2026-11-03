import { withRls } from '@/lib/rls'
import { workspacePageUser } from '@/lib/chatrestore/page-user'
import { WorkspaceShell } from '@/components/ai/WorkspaceShell'
import { ConnectorsPanel } from '@/components/ai/ConnectorsPanel'
import { CONNECTORS } from '@/lib/chatrestore/connectors'

export const metadata = { title: 'Connectors - ChatRestore' }
export const dynamic = 'force-dynamic'

/**
 * Connectors -- plugs, MCP servers and data sources.
 *
 * The catalogue is code, never rows: what a connector reaches is a decision
 * that ships with a release and gets read in review, not a value a request can
 * write (src/lib/chatrestore/connectors.ts). The database holds one thing per
 * connector, which is whether this member switched it on.
 */
export default async function ConnectorsPage() {
  const user = await workspacePageUser()

  const rows = await withRls(user.id, user.role, (tx) =>
    tx.chatRestoreConnector.findMany({
      where: { userId: user.id },
      select: { key: true, enabled: true, connectedAt: true },
    })
  )
  const state = new Map(rows.map((r) => [r.key, r]))

  return (
    <WorkspaceShell
      user={user}
      active="connectors"
      title="Connectors"
      subtitle="What the model is allowed to reach. Each one says in plain words what it can see or do before you switch it on, and two of them are part of the safety floor rather than a preference."
    >
      <ConnectorsPanel
        initial={CONNECTORS.map((connector) => {
          const row = state.get(connector.key)
          return {
            key: connector.key,
            name: connector.name,
            kind: connector.kind,
            summary: connector.summary,
            reach: connector.reach,
            availability: connector.availability,
            mandatory: Boolean(connector.mandatory),
            enabled: connector.mandatory ? true : Boolean(row?.enabled),
            connectedAt: row?.connectedAt?.toISOString() ?? null,
          }
        })}
      />
    </WorkspaceShell>
  )
}
