/**
 * Who gets the live-chat widget, and what it is told about them.
 *
 * Pure: the caller resolves the session and the plan, this decides. Kept
 * database-free so every branch is unit-testable.
 */
import { canAccess, FEATURE_MIN_PLAN, PLAN_LABEL, type Plan } from '@/lib/plans'
import {
  chatwootHmacToken,
  chatwootWidgetConfig,
  liveChatAudience,
} from '@/lib/chatwoot/config'
import { chatwootIdentifierHash } from '@/lib/chatwoot/identity'

export interface LiveChatViewer {
  id: string
  email: string
  displayName: string | null
  plan: Plan
}

export type LiveChatSession =
  | {
      available: true
      baseUrl: string
      websiteToken: string
      /** Absent for a visitor who is not signed in (audience `everyone`). */
      user?: {
        identifier: string
        /** Absent when the inbox has no HMAC token configured. */
        identifierHash?: string
        name: string
        email: string
        plan: string
      }
    }
  | {
      available: false
      reason: 'unconfigured' | 'signin' | 'plan'
      message: string
      requiredPlan?: string
    }

export function liveChatSessionFor(
  viewer: LiveChatViewer | null,
  env: NodeJS.ProcessEnv = process.env
): LiveChatSession {
  const widget = chatwootWidgetConfig(env)
  if (!widget) {
    return {
      available: false,
      reason: 'unconfigured',
      message: 'Live chat is not switched on yet. Please email us or submit a ticket instead.',
    }
  }

  const audience = liveChatAudience(env)
  const required = FEATURE_MIN_PLAN['support.livechat']

  if (!viewer) {
    if (audience === 'everyone') return { available: true, ...widget }
    return {
      available: false,
      reason: 'signin',
      message: 'Sign in to start a chat.',
      requiredPlan: PLAN_LABEL[required],
    }
  }

  if (audience === 'paid' && !canAccess(viewer.plan, 'support.livechat')) {
    return {
      available: false,
      reason: 'plan',
      message: `Live chat with a person is included with ${PLAN_LABEL[required]} and Miracle Mirror. Tickets, email and the support assistant are free on every plan.`,
      requiredPlan: PLAN_LABEL[required],
    }
  }

  const hmac = chatwootHmacToken(env)
  return {
    available: true,
    ...widget,
    user: {
      identifier: viewer.id,
      ...(hmac ? { identifierHash: chatwootIdentifierHash(viewer.id, hmac) } : {}),
      name: viewer.displayName?.trim() || viewer.email.split('@')[0],
      email: viewer.email,
      plan: PLAN_LABEL[viewer.plan],
    },
  }
}
