/**
 * Which pipeline turns an uploaded sermon's audio into searchable passages.
 *
 *   in-app          (default) the sermon-jobs cron transcribes and embeds.
 *   azure-functions the Azure Function triggered by the upload does, and
 *                   reports back through /api/webhooks/azure-functions.
 *
 * Exactly one may own a sermon. With both running, every sermon would be
 * transcribed twice at twice the cost, and the two would delete and rewrite
 * each other's passages. So the choice is one setting read in both places:
 * ingestion queues no in-app transcription when the Function owns audio, and
 * the webhook refuses every report when it does not.
 *
 * In-app is the default because it needs nothing beyond storage credentials;
 * the Function needs an Event Grid subscription and its own deployment, and
 * choosing it before those exist would leave every audio sermon pending.
 *
 * Pasted-transcript sermons always use the in-app embed job: they have no
 * object for the Function to be triggered by.
 */
export type AudioPipeline = 'in-app' | 'azure-functions'

export function audioPipeline(env: NodeJS.ProcessEnv = process.env): AudioPipeline {
  const raw = (env.SERMON_AUDIO_PIPELINE ?? '').trim()
  if (raw === '' || raw === 'in-app') return 'in-app'
  if (raw === 'azure-functions') return 'azure-functions'
  // A typo must not silently pick one: that is how both end up running.
  throw new Error('SERMON_AUDIO_PIPELINE must be "in-app" or "azure-functions".')
}
