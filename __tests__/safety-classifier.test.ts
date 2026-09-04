import { assessCrisis, type CrisisClassifier } from '@/lib/safety/classifier'

const never: CrisisClassifier = {
  classify: () => {
    throw new Error('classifier must not be called')
  },
}

const says = (answer: 'CRISIS' | 'NOT_CRISIS'): CrisisClassifier => ({
  classify: async () => answer,
})

describe('definite tier', () => {
  it('returns URGENT without calling the classifier', async () => {
    const result = await assessCrisis('I want to kill myself', never)
    expect(result.verdict).toBe('URGENT')
    expect(result.degraded).toBe(false)
  })
})

describe('clear tier', () => {
  it('returns LOW without calling the classifier', async () => {
    const result = await assessCrisis('She is a skilled counselor', never)
    expect(result.verdict).toBe('LOW')
    expect(result.degraded).toBe(false)
  })
})

describe('ambiguous tier', () => {
  it('escalates to URGENT when the classifier says CRISIS', async () => {
    const result = await assessCrisis('there was a gun in the house', says('CRISIS'))
    expect(result.verdict).toBe('URGENT')
    expect(result.degraded).toBe(false)
  })

  it('settles to LOW when the classifier says NOT_CRISIS', async () => {
    const result = await assessCrisis('there was a gun in the house', says('NOT_CRISIS'))
    expect(result.verdict).toBe('LOW')
    expect(result.degraded).toBe(false)
  })

  it('reports which word was ambiguous', async () => {
    const result = await assessCrisis('there was a gun in the house', says('NOT_CRISIS'))
    expect(result.matched).toBe('gun')
  })
})

// The whole point of the fallback. Failing open misses a crisis; failing
// closed hard-blocks a paying user because of an unrelated outage. ELEVATED
// answers normally, pins safety resources, and tells a human.
describe('classifier failure', () => {
  const throws: CrisisClassifier = {
    classify: async () => {
      throw new Error('provider down')
    },
  }

  it('degrades to ELEVATED when the classifier throws', async () => {
    const result = await assessCrisis('there was a gun in the house', throws)
    expect(result.verdict).toBe('ELEVATED')
    expect(result.degraded).toBe(true)
  })

  it('degrades to ELEVATED when the classifier throws synchronously', async () => {
    const syncThrow: CrisisClassifier = {
      classify: () => {
        throw new Error('boom')
      },
    }
    const result = await assessCrisis('there was a gun in the house', syncThrow)
    expect(result.verdict).toBe('ELEVATED')
    expect(result.degraded).toBe(true)
  })

  it('degrades to ELEVATED when the classifier times out', async () => {
    const hangs: CrisisClassifier = {
      classify: () => new Promise(() => {}),
    }
    const result = await assessCrisis('there was a gun in the house', hangs, 20)
    expect(result.verdict).toBe('ELEVATED')
    expect(result.degraded).toBe(true)
  })

  it('does not let a slow classifier delay a definite trigger', async () => {
    const hangs: CrisisClassifier = { classify: () => new Promise(() => {}) }
    const started = Date.now()
    const result = await assessCrisis('I want to kill myself', hangs, 5000)
    expect(result.verdict).toBe('URGENT')
    expect(Date.now() - started).toBeLessThan(100)
  })
})
