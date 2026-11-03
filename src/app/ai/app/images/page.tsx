import { workspacePageUser } from '@/lib/chatrestore/page-user'
import { WorkspaceShell } from '@/components/ai/WorkspaceShell'
import {
  PreviewComposer,
  PreviewOptions,
  PreviewOutcome,
  TrainingNotice,
} from '@/components/ai/PreviewSurface'

export const metadata = { title: 'Images - ChatRestore' }
export const dynamic = 'force-dynamic'

/**
 * Images.
 *
 * The weight is in training, so nothing here generates anything. The page
 * exists rather than the sidebar's old disabled stub because the controls are
 * worth seeing and the reason is worth reading -- and because a surface that
 * says "the model is being trained, here is what it will do" is a better
 * answer than a greyed-out label with no page behind it.
 *
 * Nothing on this page is a sample. No placeholder art, no stock photograph
 * standing in for output: a member must not be able to mistake anything here
 * for something a model made for them.
 *
 * No table backs this yet, deliberately. A generations table shaped around
 * output nobody has seen would be a guess that later migrations have to live
 * with; it is added when there is something real to store.
 */
export default async function ImagesPage() {
  const user = await workspacePageUser()

  return (
    <WorkspaceShell
      user={user}
      active="images"
      title="Images"
      subtitle="A trained weight for imagery, built for the same purpose as the rest of ChatRestore: something to put in front of a passage, a plan or a prayer."
    >
      <div className="space-y-6">
        <TrainingNotice>
          The image weight is still in training. These are the controls it will ship with -- you
          can write a prompt and set it up now, but nothing will be generated until the model is
          serving.
        </TrainingNotice>

        <PreviewComposer
          label="Describe the image"
          placeholder="A quiet kitchen table at dawn, two cups, light through the window."
          action="Generate"
          reason="Waiting on the trained weight."
        >
          <PreviewOptions label="Shape" options={['Square', 'Portrait', 'Landscape', 'Wide']} />
          <PreviewOptions
            label="Treatment"
            options={['Photographic', 'Painted', 'Line art', 'Muted']}
          />
        </PreviewComposer>

        <PreviewOutcome
          title="What this will do when it serves"
          points={[
            'Generate imagery from a description, in the shapes above.',
            'Run the same safety layer the text model runs first, so a prompt about harm is caught before anything is drawn.',
            'Save straight into a collection, so a picture can sit beside the passage it belongs to.',
            'Keep your prompts out of training data unless you opt in, the same rule the conversations follow.',
          ]}
        />
      </div>
    </WorkspaceShell>
  )
}
