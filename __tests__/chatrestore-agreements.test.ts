/**
 * @jest-environment node
 */
import {
  MAX_AGREEMENTS_PER_TURN,
  agreementsFrom,
  newAgreementReference,
  openAgreementSummary,
  recordAgreements,
  type AgreementStore,
} from '@/lib/chatrestore/agreements'

/**
 * Every agreement a member makes is filed with a reference staff can quote
 * and the member never sees. The migration pins the reference format with a
 * CHECK constraint; this pins the generator to the same pattern.
 */
const REFERENCE = /^AGR-[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}$/

describe('newAgreementReference', () => {
  it('matches the shape the database enforces', () => {
    for (let i = 0; i < 200; i++) expect(newAgreementReference()).toMatch(REFERENCE)
  })

  it('does not repeat', () => {
    const seen = new Set(Array.from({ length: 2000 }, () => newAgreementReference()))
    expect(seen.size).toBe(2000)
  })
})

describe('agreementsFrom', () => {
  it('keeps well-formed agreements, trimmed', () => {
    expect(
      agreementsFrom({ agreements: [{ kind: 'assignment', summary: '  Pray together on Sunday.  ' }] })
    ).toEqual([{ kind: 'assignment', summary: 'Pray together on Sunday.' }])
  })

  // A kind outside the list would fail the database CHECK and take the whole
  // insert with it.
  it('drops what is malformed rather than repairing it', () => {
    expect(
      agreementsFrom({
        agreements: [
          { kind: 'marriage_contract', summary: 'x' },
          { kind: 'next_step', summary: '   ' },
          { kind: 'next_step' },
          'agreed',
        ],
      })
    ).toEqual([])
  })

  it('caps a turn that claims too many', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ kind: 'next_step', summary: `step ${i}` }))
    expect(agreementsFrom({ agreements: many })).toHaveLength(MAX_AGREEMENTS_PER_TURN)
  })

  it('returns nothing for a turn without agreements', () => {
    expect(agreementsFrom({})).toEqual([])
    expect(agreementsFrom(null)).toEqual([])
  })
})

describe('recordAgreements', () => {
  function store() {
    const calls: unknown[] = []
    const db: AgreementStore = {
      conversationAgreement: {
        createMany: async (args) => {
          calls.push(args)
          return { count: args.data.length }
        },
      },
    }
    return { db, calls }
  }

  it('seals each summary and files it under a fresh reference', async () => {
    const { db, calls } = store()
    const refs = await recordAgreements({
      db,
      userId: 'u1',
      conversationId: 'c1',
      turn: { agreements: [{ kind: 'handoff_consent', summary: 'Wants to see a woman pastor.' }] },
    })

    expect(refs).toHaveLength(1)
    expect(refs[0]).toMatch(REFERENCE)
    const row = (calls[0] as { data: Array<Record<string, unknown>> }).data[0]
    expect(row).toMatchObject({ referenceCode: refs[0], userId: 'u1', conversationId: 'c1', kind: 'handoff_consent' })
    // Sealed, never stored as plain text.
    expect(Buffer.isBuffer(row.encryptedSummary)).toBe(true)
    expect((row.encryptedSummary as Buffer).toString('utf8')).not.toContain('woman pastor')
    expect(openAgreementSummary({ encryptedSummary: row.encryptedSummary as Buffer })).toBe(
      'Wants to see a woman pastor.'
    )
  })

  it('writes nothing when there is nothing to file', async () => {
    const { db, calls } = store()
    expect(await recordAgreements({ db, userId: 'u1', conversationId: null, turn: { agreements: [] } })).toEqual([])
    expect(calls).toHaveLength(0)
  })
})
