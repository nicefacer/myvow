/**
 * Whether a message must bypass the ChatRestore volume cap entirely: SOS
 * disclosures, ambiguous-but-possibly-crisis wording, and "I need a human"
 * requests (the coach-handoff path). Safety is never gated, on any plan, so
 * this check runs before the rolling-window volume check
 * (src/lib/chatrestore/volume.ts) rather than after it.
 *
 * Deliberately cheap and synchronous -- the same local classifier
 * (classifyTier) the chat pipeline already trusts to run ahead of the model,
 * so a provider outage can never affect whether a safety message counts
 * against someone's limit. AMBIGUOUS counts as exempt, not just DEFINITE:
 * the cost of a false exemption is one uncounted message; the cost of a
 * false negative is blocking someone who may be in danger. The full,
 * authoritative safety classification still runs afterward in
 * guardChatRequest regardless of this result.
 */
import { classifyTier, detectHelpSeeking } from '@/lib/safety/matcher'

export function isSafetyExemptMessage(text: string): boolean {
  const tier = classifyTier(text)
  if (tier.tier !== 'CLEAR') return true
  return detectHelpSeeking(text)
}
