import { workspacePageUser } from '@/lib/chatrestore/page-user'
import { WorkspaceShell } from '@/components/ai/WorkspaceShell'
import {
  PreviewComposer,
  PreviewOptions,
  PreviewOutcome,
  TrainingNotice,
} from '@/components/ai/PreviewSurface'

export const metadata = { title: 'Vibe Koda - ChatRestore' }
export const dynamic = 'force-dynamic'

/**
 * Vibe Koda -- the coding weight, and the artifacts it produces.
 *
 * Same state as Images: the controls are real and laid out, the model is not
 * serving, and nothing on the page is a sample. No fake file tree, no snippet
 * presented as generated output.
 *
 * Artifacts get no table yet for the reason Images gets no generations table:
 * an artifact's shape (one file, a tree, a running preview, a version chain)
 * is not settled, and a schema written before the model answers is a guess
 * every later migration has to carry.
 */
export default async function VibeKodaPage() {
  const user = await workspacePageUser()

  return (
    <WorkspaceShell
      user={user}
      active="vibe-koda"
      title="Vibe Koda"
      subtitle="The coding weight, and the artifacts panel it writes into. A separate model from Restore, because counselling and code are not the same job and one weight doing both does neither well."
    >
      <div className="space-y-6">
        <TrainingNotice>
          Vibe Koda is still in training. The composer below is the one it will ship with; nothing
          runs until the weight is serving.
        </TrainingNotice>

        <PreviewComposer
          label="What do you want built"
          placeholder="A one-page intake form that saves to a spreadsheet and emails me a copy."
          action="Build it"
          reason="Waiting on the trained weight."
        >
          <PreviewOptions
            label="Artifact"
            options={['Web page', 'Script', 'Component', 'Spreadsheet']}
          />
        </PreviewComposer>

        <PreviewOutcome
          title="What this will do when it serves"
          points={[
            'Write a working artifact and show it beside the conversation, not as a wall of text in it.',
            'Keep every version, so a change that breaks something can be walked back.',
            'Run in a sandbox with no reach into your account, your conversations or your library.',
            'Hand the files over on request -- what it builds is yours to take elsewhere.',
          ]}
        />
      </div>
    </WorkspaceShell>
  )
}
