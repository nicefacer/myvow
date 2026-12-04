/**
 * The boundary is the feature.
 *
 * SIE exists so that MyVow's biblical competence survives a change of
 * model. That claim is worth nothing if it rests on good intentions, so it
 * is asserted here: no file under src/lib/sie may import a provider SDK, the
 * AI SDK, or anything under src/lib/ai. If someone reaches for a model
 * inside the engine to make a hard problem easier, this test fails and says
 * why.
 *
 * It also checks the two places the mode list is duplicated into client
 * components, so the labels a member sees cannot drift from the
 * instructions the model is given.
 */
import { readFileSync, readdirSync, statSync } from 'fs'
import path from 'path'
import { MODES } from '@/lib/sie/modes'

const SIE_DIR = path.join(process.cwd(), 'src/lib/sie')

function sieFiles(dir: string = SIE_DIR): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry)
    if (statSync(full).isDirectory()) return sieFiles(full)
    return full.endsWith('.ts') ? [full] : []
  })
}

/**
 * Imports that would make the engine depend on one model.
 *
 * `@/lib/ai` covers the provider clients and the prompt config; the vendor
 * packages cover a direct reach past them.
 */
const FORBIDDEN = [
  '@/lib/ai/',
  '@/lib/ai-prompt-config',
  "from 'ai'",
  'from "ai"',
  '@ai-sdk/',
  'openai',
  'together-ai',
  'anthropic',
  '@huggingface',
  'langchain',
]

describe('SIE module boundary', () => {
  it('finds the engine files', () => {
    const files = sieFiles()
    expect(files.length).toBeGreaterThan(8)
  })

  it('imports no model SDK or provider client anywhere', () => {
    const offences: string[] = []
    for (const file of sieFiles()) {
      const source = readFileSync(file, 'utf8')
      // Import statements only; the word "openai" in a comment explaining
      // why it is absent should not fail the test.
      const imports = source
        .split('\n')
        .filter((line) => /^\s*(import|export)\s.*from\s/.test(line) || /require\(/.test(line))
        .join('\n')
      for (const forbidden of FORBIDDEN) {
        if (imports.toLowerCase().includes(forbidden.toLowerCase())) {
          offences.push(`${path.relative(process.cwd(), file)} imports ${forbidden}`)
        }
      }
    }
    expect(offences).toEqual([])
  })

  it('depends on nothing outside the corpus, prisma and itself', () => {
    const allowedPrefixes = ['@/lib/sie/', '@/lib/scripture/', '@/lib/prisma', 'fs', 'path', 'zlib']
    const offences: string[] = []
    for (const file of sieFiles()) {
      const source = readFileSync(file, 'utf8')
      for (const match of source.matchAll(/from\s+'([^']+)'/g)) {
        const spec = match[1]
        // Relative and bare node builtins aside, every import must be on
        // the allowlist. A new dependency here is a design decision and
        // should have to be made deliberately.
        if (spec.startsWith('.')) continue
        if (allowedPrefixes.some((p) => spec === p || spec.startsWith(p))) continue
        offences.push(`${path.relative(process.cwd(), file)} imports ${spec}`)
      }
    }
    expect(offences).toEqual([])
  })
})

describe('mode list duplication', () => {
  /** Labels as the two client components spell them. */
  function labelsIn(file: string): string[] {
    const source = readFileSync(path.join(process.cwd(), file), 'utf8')
    return Object.values(MODES)
      .map((m) => m.label)
      .filter((label) => source.includes(label))
  }

  it('agrees with the chat interface', () => {
    // The prompt instructions and the safety floor must not reach a client
    // bundle, so the labels are duplicated. The duplication is only safe if
    // a change to one side fails here.
    const labels = labelsIn('src/components/chatrestore/ChatInterface.tsx')
    expect(labels.sort()).toEqual(Object.values(MODES).map((m) => m.label).sort())
  })

  it('agrees with the AI workspace', () => {
    const labels = labelsIn('src/components/ai/Workspace.tsx')
    expect(labels.sort()).toEqual(Object.values(MODES).map((m) => m.label).sort())
  })

  it('offers no mode the engine does not define', () => {
    for (const file of [
      'src/components/chatrestore/ChatInterface.tsx',
      'src/components/ai/Workspace.tsx',
    ]) {
      const source = readFileSync(path.join(process.cwd(), file), 'utf8')
      // A selectable id in either component must be one of the three. The
      // old four are allowed to appear in prose explaining the change.
      for (const legacy of ['PREPARATION', 'BOUNDARY', 'DECISION']) {
        const selectable = new RegExp(`id:\\s*'${legacy}'`)
        expect(source).not.toMatch(selectable)
      }
    }
  })
})
