import { serviceClearingDays, digitalClearingDays, clearsAt } from '@/lib/money/clearing'

describe('clearing policy', () => {
  it('defaults services to 3 days and digital sales to same-day', () => {
    expect(serviceClearingDays({} as NodeJS.ProcessEnv)).toBe(3)
    expect(digitalClearingDays({} as NodeJS.ProcessEnv)).toBe(0)
  })

  it('honours a valid override and rejects an invalid one', () => {
    expect(serviceClearingDays({ MONEY_SERVICE_CLEARING_DAYS: '5' } as never)).toBe(5)
    expect(serviceClearingDays({ MONEY_SERVICE_CLEARING_DAYS: '-1' } as never)).toBe(3)
    expect(serviceClearingDays({ MONEY_SERVICE_CLEARING_DAYS: '91' } as never)).toBe(3)
    expect(serviceClearingDays({ MONEY_SERVICE_CLEARING_DAYS: 'soon' } as never)).toBe(3)
  })

  it('clears a service exactly 3 days on, to the millisecond', () => {
    const from = new Date('2026-10-18T12:00:00.000Z')
    expect(clearsAt('SERVICE', from, {} as never).toISOString()).toBe('2026-10-21T12:00:00.000Z')
  })

  it('clears a digital sale at the instant it is credited', () => {
    const from = new Date('2026-10-18T12:00:00.000Z')
    expect(clearsAt('DIGITAL_SALE', from, {} as never).getTime()).toBe(from.getTime())
  })
})
