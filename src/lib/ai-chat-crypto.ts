import type { AiChatMessage, AiContextClass, Role } from '@prisma/client'
import { PHI_KEY_VERSION, decryptFromBytes, encryptToBytes } from '@/lib/encryption'

/**
 * The ChatRestore assistant is used by everyone on the platform — members,
 * coaches, staff, admins and ambassadors — but what they type means different
 * things in law. This module holds the two rules that follow from that:
 * how a thread is classified, and how its contents are sealed.
 */

/**
 * The capacity a person is presumed to be acting in.
 *
 * A member has only one capacity, so their threads are always personal
 * support. Everyone else holds a professional or business capacity by default
 * and has to opt in to personal support deliberately — which is the point.
 * Nobody should acquire a marriage case file because they opened the assistant
 * to draft a newsletter or think through a client.
 */
export function defaultContextClassFor(role: Role): AiContextClass {
  switch (role) {
    case 'COACH':
      return 'PROVIDER_WORKBENCH'
    case 'STAFF':
    case 'ADMIN':
    case 'SUPER_ADMIN':
    // Ambassadors are VOLUNTEER-role accounts promoting the ministry.
    case 'VOLUNTEER':
      return 'BUSINESS_OPERATIONS'
    case 'MEMBER':
    case 'GUEST':
    default:
      return 'PERSONAL_SUPPORT'
  }
}

/**
 * Whether a role is allowed to request a given class.
 *
 * Members and guests hold no professional capacity, so they cannot move their
 * threads out of PERSONAL_SUPPORT — that would launder a clinical record into
 * an ordinary business one. Mirrors the `ai_conversations_capacity_guard`
 * trigger; the database is the authority, this just gives a clean 400 instead
 * of a 500.
 */
export function canUseContextClass(role: Role, requested: AiContextClass): boolean {
  if (role === 'MEMBER' || role === 'GUEST') return requested === 'PERSONAL_SUPPORT'
  return true
}

/**
 * Whether a thread may produce clinical artifacts: a CovenantCaseProfile,
 * extracted assessment facts, a restoration plan, or a case-linked safety
 * escalation.
 *
 * Only ever true for personal support. A coach describing a client's affair is
 * handling that client's information, not disclosing their own — mining it into
 * the coach's record would attribute one person's crisis to another and build a
 * health record nobody consented to.
 */
export function permitsClinicalArtifacts(contextClass: AiContextClass): boolean {
  return contextClass === 'PERSONAL_SUPPORT'
}

/** Sealed columns for a new message row. */
export function sealMessage(content: string, structured?: object | null) {
  return {
    encryptedContent: encryptToBytes(content ?? ''),
    encryptedStructured: structured ? encryptToBytes(JSON.stringify(structured)) : null,
    keyVersion: PHI_KEY_VERSION,
    // Plaintext columns are deliberately left unset. New rows are born sealed;
    // only rows written before this change carry plaintext.
  }
}

type ReadableMessage = Pick<
  AiChatMessage,
  'content' | 'structured' | 'encryptedContent' | 'encryptedStructured'
>

/**
 * Reads a message's text, preferring the sealed copy and falling back to
 * plaintext for rows the backfill has not reached.
 */
export function openMessageContent(message: ReadableMessage): string {
  if (message.encryptedContent) return decryptFromBytes(message.encryptedContent)
  return message.content ?? ''
}

/** Reads the structured assistant payload, same precedence. */
export function openMessageStructured(message: ReadableMessage): unknown {
  if (message.encryptedStructured) {
    return JSON.parse(decryptFromBytes(message.encryptedStructured))
  }
  return message.structured ?? null
}
