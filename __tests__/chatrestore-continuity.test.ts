/**
 * @jest-environment node
 */
import {
  buildPreviousConversationBlock,
  previousConversationContext,
  type ContinuityStore,
} from '@/lib/chatrestore/continuity'
import { sealMessage } from '@/lib/ai-chat-crypto'
import { encryptToBytes } from '@/lib/encryption'

/**
 * ChatRestore remembers the last conversation and asks how things have gone.
 * The block is what the model is given to do that with.
 */
const NOW = new Date('2026-11-06T12:00:00Z')
const THREE_DAYS_AGO = new Date('2026-11-03T09:00:00Z')

describe('buildPreviousConversationBlock', () => {
  it('carries what she was carrying, the steps, the assignment and what she agreed to', () => {
    const block = buildPreviousConversationBlock(
      {
        at: THREE_DAYS_AGO,
        situationSummary: 'Husband has gone quiet since the move.',
        nextSteps: ['Ask for ten minutes on Sunday evening.'],
        practicalAssignment: 'Write down one thing you miss about him.',
        agreements: ['Agreed to ask for ten minutes on Sunday.'],
      },
      NOW
    )
    expect(block).toMatch(/^PREVIOUS CONVERSATION \(3 days ago\):/)
    expect(block).toContain('What they were carrying: Husband has gone quiet since the move.')
    expect(block).toContain('- Ask for ten minutes on Sunday evening.')
    expect(block).toContain('The assignment: Write down one thing you miss about him.')
    expect(block).toContain('- Agreed to ask for ten minutes on Sunday.')
    expect(block).toMatch(/how things have gone since then/)
  })

  it('says nothing when there is nothing worth remembering', () => {
    expect(buildPreviousConversationBlock(null, NOW)).toBe('')
    expect(buildPreviousConversationBlock({ at: THREE_DAYS_AGO, nextSteps: [] }, NOW)).toBe('')
  })

  // The block goes into every first message; a runaway field must not bloat it.
  it('clips long fields and long lists', () => {
    const block = buildPreviousConversationBlock(
      { at: NOW, situationSummary: 'x'.repeat(5000), nextSteps: Array.from({ length: 10 }, (_, i) => `step ${i}`) },
      NOW
    )
    expect(block).toMatch(/earlier today/)
    expect(block.length).toBeLessThan(1000)
    expect(block).not.toContain('step 4')
  })
})

describe('previousConversationContext', () => {
  it('reads the last sealed assistant turn and its agreements', async () => {
    const sealed = sealMessage('hello', {
      situation_summary: 'Arguing about money.',
      next_steps: ['Agree a weekly budget talk.'],
      practical_assignment: '',
    })
    let threadQuery: any
    const db: ContinuityStore = {
      aiConversation: {
        findFirst: async (args) => {
          threadQuery = args
          return {
            id: 'prev',
            messages: [{ createdAt: THREE_DAYS_AGO, content: null, structured: null, ...sealed }],
          }
        },
      },
      conversationAgreement: {
        findMany: async () => [{ encryptedSummary: encryptToBytes('Agreed to a budget talk on Friday.') }],
      },
    }

    const block = await previousConversationContext({ db, userId: 'u1', currentThreadId: 'now', now: NOW })
    expect(block).toContain('Arguing about money.')
    expect(block).toContain('- Agreed to a budget talk on Friday.')
    // Only her own personal-support threads, never the one she is in.
    expect(threadQuery.where).toMatchObject({
      userId: 'u1',
      id: { not: 'now' },
      contextClass: 'PERSONAL_SUPPORT',
    })
  })

  it('fails quietly, because memory is an enhancement', async () => {
    const db: ContinuityStore = {
      aiConversation: { findFirst: async () => { throw new Error('db down') } },
      conversationAgreement: { findMany: async () => [] },
    }
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {})
    expect(await previousConversationContext({ db, userId: 'u1', currentThreadId: 'now' })).toBe('')
    spy.mockRestore()
  })
})
