import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * That the chat surfaces actually ask who they are talking to.
 *
 * practitionerLabels is unit-tested, but a correct module nothing calls fixes
 * nothing: the bug was a heading hardcoded in JSX, and the way it comes back
 * is a hardcoded heading, not a wrong label table. So this reads the two
 * surfaces and insists the four headings go through the module.
 *
 * In the idiom of scripture-conformance.test.ts: the thing worth pinning is a
 * property of the source, so the source is what is read.
 */
const SURFACES = [
  'src/components/ai/Workspace.tsx',
  'src/components/chatrestore/ChatInterface.tsx',
] as const

function read(relative: string): string {
  return readFileSync(join(process.cwd(), relative), 'utf8')
}

describe.each(SURFACES)('%s', (surface) => {
  const source = read(surface)

  it('asks practitionerLabels who the reader is', () => {
    expect(source).toMatch(/import \{ practitionerLabels \}/)
    expect(source).toMatch(/practitionerLabels\(contextClass\)/)
  })

  // The headings this surface renders, each paired with the literal that was
  // there before. A literal still reachable without a fallback is the bug.
  const headings: [string, string][] = [
    ['prayer', 'A prayer for you'],
    ['assignment', 'Your assignment'],
    ['assignment', 'This week'],
    ['groundingAction', 'Take a deep breath'],
    ['groundingAction', 'Right now'],
    ['followUps', 'You could tell me'],
  ]

  for (const [key, literal] of headings) {
    const present = source.includes(literal)
    const test = present ? it : it.skip
    test(`offers "${literal}" only as the fallback behind ${key}`, () => {
      // The literal may appear, but only on the right-hand side of the
      // nullish fallback for its own label.
      const guarded = new RegExp(
        `practitioner\\?\\.${key} \\?\\? '${literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'`
      )
      expect(source).toMatch(guarded)
    })
  }
})

describe('the label module', () => {
  it('is the only place the practitioner wording lives', () => {
    for (const surface of SURFACES) {
      const source = read(surface)
      expect(source).not.toMatch(/A prayer for them/)
      expect(source).not.toMatch(/Assignment for them/)
    }
  })
})
