import crypto from 'crypto'

/**
 * What the draft-assessment model is allowed to see, and how it is hashed.
 *
 * Deliberately separate from draft-assessment.ts, which imports the AI SDK --
 * Jest cannot parse its ESM, and this boundary is the point of the module, so
 * it is kept somewhere tests can reach.
 *
 * The model reads course reflections and nothing else: never counseling
 * content, never a case profile, and never the objective score. A payload
 * carrying a score would let the draft read as a verdict, which is precisely
 * what the deterministic scoring exists to prevent.
 */
export interface DraftInput {
  courseTitle: string
  reflections: { prompt: string; answer: string }[]
}

export function buildDraftPayload(input: DraftInput): { payload: string; inputHash: string } {
  // Explicit key order so the hash does not move because a field was added in
  // a different place.
  const ordered = {
    courseTitle: input.courseTitle,
    reflections: input.reflections.map((r) => ({ prompt: r.prompt, answer: r.answer })),
  }
  const payload = JSON.stringify(ordered)
  return { payload, inputHash: crypto.createHash('sha256').update(payload, 'utf8').digest('hex') }
}
