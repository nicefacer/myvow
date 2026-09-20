/**
 * The model registry and the Together AI clients.
 *
 * MyVow runs Meta Llama 3.1 on Together AI and nothing on OpenAI. These pin
 * the two things a wrong edit here would break silently: which Together model
 * each product id resolves to (a blank override must fall back, never resolve
 * to an empty string Together would 404 on), and that a missing key fails by
 * name for TOGETHER_API_KEY rather than for OpenAI.
 */
import { RESTORE_8B, RESTORE_70B, togetherModelFor, overrideEnvVar } from '@/lib/ai/models'

function withEnv(vars: Record<string, string | undefined>, fn: () => void) {
  const prior: Record<string, string | undefined> = {}
  for (const k of Object.keys(vars)) {
    prior[k] = process.env[k]
    if (vars[k] === undefined) delete process.env[k]
    else process.env[k] = vars[k]
  }
  try {
    fn()
  } finally {
    for (const k of Object.keys(prior)) {
      if (prior[k] === undefined) delete process.env[k]
      else process.env[k] = prior[k]
    }
  }
}

describe('model resolution', () => {
  it('defaults each product id to the base Llama 3.1 Instruct Turbo checkpoint', () => {
    withEnv({ MYVOW_RESTORE_8B_MODEL: undefined, MYVOW_RESTORE_70B_MODEL: undefined }, () => {
      expect(togetherModelFor(RESTORE_8B)).toBe('meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo')
      expect(togetherModelFor(RESTORE_70B)).toBe('meta-llama/Meta-Llama-3.1-70B-Instruct-Turbo')
    })
  })

  it('takes an override, so a fine-tune id drops in without a code change', () => {
    withEnv({ MYVOW_RESTORE_70B_MODEL: 'myorg/myvow-restore-70b-ft-2026' }, () => {
      expect(togetherModelFor(RESTORE_70B)).toBe('myorg/myvow-restore-70b-ft-2026')
    })
  })

  it('falls back on a blank or whitespace override rather than resolving to empty', () => {
    withEnv({ MYVOW_RESTORE_8B_MODEL: '   ' }, () => {
      expect(togetherModelFor(RESTORE_8B)).toBe('meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo')
    })
  })

  it('the product ids are the ones the pricing page and the Prisma default use', () => {
    expect(RESTORE_8B).toBe('myvow-restore-8b')
    expect(RESTORE_70B).toBe('myvow-restore-70b')
  })

  it('names the override variable for each id', () => {
    expect(overrideEnvVar(RESTORE_8B)).toBe('MYVOW_RESTORE_8B_MODEL')
    expect(overrideEnvVar(RESTORE_70B)).toBe('MYVOW_RESTORE_70B_MODEL')
  })
})

describe('the Together key', () => {
  it('fails by name for TOGETHER_API_KEY, never for OpenAI', () => {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { togetherApiKey, hasTogetherKey } = require('@/lib/ai/together')
      withEnv({ TOGETHER_API_KEY: undefined }, () => {
        expect(hasTogetherKey()).toBe(false)
        expect(() => togetherApiKey()).toThrow(/TOGETHER_API_KEY/)
        expect(() => togetherApiKey()).not.toThrow(/OPENAI/)
      })
    })
  })

  it('reports present when set', () => {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { hasTogetherKey, togetherApiKey } = require('@/lib/ai/together')
      withEnv({ TOGETHER_API_KEY: 'test-key' }, () => {
        expect(hasTogetherKey()).toBe(true)
        expect(togetherApiKey()).toBe('test-key')
      })
    })
  })
})
