/**
 * The two human_escalation.category values the chat prompt asks the model to
 * emit (see system_instruction in src/lib/ai-prompt-config.ts).
 *
 * Their own module rather than exported from the prompt config because the
 * client's crisis lock needs them, and importing the config there would ship
 * every system prompt in the browser bundle. The route, the crisis lock and
 * the review queue all compare against these, so each sees the exact spelling
 * the model was told to use.
 */
export const EMERGENCY_SCREEN_CATEGORY = 'TRIGGER_EMERGENCY_SCREEN'
export const MARKETPLACE_MATCHING_CATEGORY = 'PROMPT_MARKETPLACE_MATCHING'
