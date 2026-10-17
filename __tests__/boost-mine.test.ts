/**
 * The pure parts of the boost store's content list.
 *
 * listMyBoostable itself needs a database (boost-ownership.integration covers
 * the scoping); these are the decisions that do not: what counts as a live
 * boost, and the order the store shows rows in.
 */
import { isBoostLive, sortForStore, MINE_TYPES, MINE_TYPE_LABEL, MINE_IS_WALLET_PAYABLE, type BoostableRow } from '@/lib/boost/mine'
import { WALLET_BOOST_TYPES, isWalletBoostType } from '@/lib/boost/ownership'

const NOW = new Date('2026-10-16T12:00:00.000Z')

function row(title: string, boostedUntil: string | null): BoostableRow {
  return { entityType: 'EVENT', entityId: `id-${title}`, title, boostedUntil }
}

describe('isBoostLive', () => {
  it('is false for null and for nonsense', () => {
    expect(isBoostLive(null, NOW)).toBe(false)
    expect(isBoostLive(undefined, NOW)).toBe(false)
    expect(isBoostLive('not a date', NOW)).toBe(false)
  })

  it('is false at the instant it expires, not just after', () => {
    // Strictly in the future: a boost whose end is now has ended.
    expect(isBoostLive(NOW.toISOString(), NOW)).toBe(false)
    expect(isBoostLive(new Date(NOW.getTime() - 1).toISOString(), NOW)).toBe(false)
    expect(isBoostLive(new Date(NOW.getTime() + 1).toISOString(), NOW)).toBe(true)
  })

  it('accepts a Date as well as an ISO string', () => {
    expect(isBoostLive(new Date(NOW.getTime() + 86_400_000), NOW)).toBe(true)
  })
})

describe('sortForStore', () => {
  it('puts live boosts first, then sorts by title', () => {
    const future = new Date(NOW.getTime() + 86_400_000).toISOString()
    const past = new Date(NOW.getTime() - 86_400_000).toISOString()
    const sorted = sortForStore(
      [row('zebra', null), row('apple', past), row('mango', future)],
      NOW
    )
    expect(sorted.map((r) => r.title)).toEqual(['mango', 'apple', 'zebra'])
  })

  it('treats an expired boost exactly like none at all', () => {
    const past = new Date(NOW.getTime() - 1).toISOString()
    const sorted = sortForStore([row('b', past), row('a', null)], NOW)
    expect(sorted.map((r) => r.title)).toEqual(['a', 'b'])
  })

  it('does not mutate its input', () => {
    const input = [row('b', null), row('a', null)]
    sortForStore(input, NOW)
    expect(input.map((r) => r.title)).toEqual(['b', 'a'])
  })
})

describe('the store only offers what the wallet can actually pay for', () => {
  it.each(MINE_TYPES)('%s is a wallet-payable boost type', (type) => {
    expect(isWalletBoostType(type)).toBe(true)
    expect(MINE_IS_WALLET_PAYABLE[type]).toBe(type)
  })

  it('leaves PROGRAM out, which is payable but has no member owner', () => {
    // A Program is an NGO programme -- budget, beneficiaries, staff -- with no
    // owner column, so it is never a member's to boost even though
    // api/boost/payment can price it for an admin.
    expect(WALLET_BOOST_TYPES).toContain('PROGRAM')
    expect(MINE_TYPES as readonly string[]).not.toContain('PROGRAM')
  })

  it('labels every type it offers', () => {
    for (const type of MINE_TYPES) expect(MINE_TYPE_LABEL[type]).toBeTruthy()
  })
})
