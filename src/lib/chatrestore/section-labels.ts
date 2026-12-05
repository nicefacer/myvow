import type { AiContextClass } from '@prisma/client'

/**
 * The headings above a generated answer that name the reader as its subject.
 *
 * audienceInstructionFor (src/lib/ai-prompt-config.ts) moved what the model
 * writes when a pastor or coach is thinking through someone else's marriage:
 * the prayer becomes one for the couple, the assignment is theirs, the
 * follow-up questions are ones the practitioner can put to the people
 * involved. The headings did not move with it, so the content came out right
 * and the label above it still read "A prayer for you".
 *
 * Only these four are here. "Next steps", "What to avoid", "Scripture", "To
 * study further" and "Worth weighing" read correctly whoever is looking at
 * them, and a heading that did not need to change is one more string to keep
 * in step for nothing.
 */
export interface SectionLabels {
  groundingAction: string
  assignment: string
  prayer: string
  followUps: string
}

/**
 * The headings for a thread that is not about the person reading it, or null
 * when it is.
 *
 * Null rather than a personal-support set on purpose. The two chat surfaces
 * word their member-facing headings slightly differently -- one says "Right
 * now" where the other says "Take a deep breath" -- and that copy is theirs.
 * Returning null lets each keep it and fall back to it, so this module holds
 * only the wording that had nowhere else to live.
 */
export function practitionerLabels(contextClass: AiContextClass): SectionLabels | null {
  if (contextClass === 'PERSONAL_SUPPORT') return null

  // One set for both non-personal classes. A coach and a staff member differ
  // in what they are doing, but not in the thing that was wrong with these
  // headings: neither of them is the person in the marriage.
  return {
    groundingAction: 'Attend to first',
    assignment: 'Assignment for them',
    prayer: 'A prayer for them',
    followUps: 'Questions you could ask',
  }
}
