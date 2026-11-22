/**
 * Drives the REAL document parsers over the real fixtures.
 *
 *   npm run extract:verify
 *
 * This exists because `__tests__/knowledge-extract.test.ts` cannot. pdfjs-dist
 * 4.x is ESM-only and uses `import.meta.url`, which Jest's CommonJS runtime
 * refuses to load, so the unit tests drive the extraction POLICY through a
 * fake reader (src/lib/knowledge/extract.ts, DocumentReaderPort) and the real
 * parser is never exercised there. A dynamic import of ESM works fine in plain
 * Node, which is what this script is.
 *
 * It asserts the three outcomes the parser choice was made on
 * (docs/superpowers/specs/2026-11-18-document-extraction-parser-choice.md),
 * and the third is the one worth a script of its own: a valid PDF with no text
 * layer -- a scan -- parses SUCCESSFULLY and yields nothing. If a future
 * version of pdfjs started throwing for that instead, the contributor would
 * get "we could not read this file" where they should get "this looks like a
 * scan", and no unit test would notice.
 *
 * Exits non-zero on any mismatch, so it can run in a deploy check as well as
 * by hand.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { readFileSync } from 'fs'
import path from 'path'
import { extractDocument, documentReader } from '../src/lib/knowledge/extract'

const FIXTURES = path.resolve(__dirname, '..', '__tests__', 'fixtures')
const read = (name: string) => readFileSync(path.join(FIXTURES, name))

interface Expectation {
  what: string
  buffer: Buffer
  kind: 'PDF' | 'DOCX'
  expect: 'TEXT' | 'NO_TEXT' | 'UNREADABLE'
  /** Required in the extracted text, when text is expected. */
  contains?: string
}

const CASES: Expectation[] = [
  {
    what: 'a PDF with a text layer',
    buffer: read('knowledge-readable.pdf'),
    kind: 'PDF',
    expect: 'TEXT',
    contains: 'covenant of marriage',
  },
  {
    what: 'a Word document',
    buffer: read('knowledge-readable.docx'),
    kind: 'DOCX',
    expect: 'TEXT',
    contains: 'covenant of marriage',
  },
  {
    // The case this script exists for.
    what: 'a scan: a valid PDF with no text layer',
    buffer: read('knowledge-scanned.pdf'),
    kind: 'PDF',
    expect: 'NO_TEXT',
  },
  {
    what: 'random bytes named .pdf',
    buffer: Buffer.alloc(4096, 0xab),
    kind: 'PDF',
    expect: 'UNREADABLE',
  },
  {
    what: 'a truncated PDF header',
    buffer: Buffer.from('%PDF-1.4\ntruncated'),
    kind: 'PDF',
    expect: 'UNREADABLE',
  },
  {
    what: 'a zip that is not a Word package',
    buffer: read('knowledge-not-a-docx.zip'),
    kind: 'DOCX',
    expect: 'UNREADABLE',
  },
]

async function main(): Promise<void> {
  console.log('Real document parsers, over the real fixtures')
  console.log('---------------------------------------------')

  const failures: string[] = []

  for (const testCase of CASES) {
    const started = Date.now()
    // documentReader explicitly, so this can never silently test a fake.
    const result = await extractDocument(
      { buffer: testCase.buffer, kind: testCase.kind },
      documentReader
    )
    const ms = Date.now() - started

    const got = result.ok ? 'TEXT' : result.reason
    const ok =
      got === testCase.expect &&
      (!testCase.contains || (result.ok && result.text.includes(testCase.contains)))

    console.log(
      `${ok ? 'ok  ' : 'FAIL'} ${testCase.what}: expected ${testCase.expect}, got ${got} (${ms}ms)`
    )
    if (result.ok) {
      console.log(`       ${result.text.trim().slice(0, 72)}...`)
    } else {
      console.log(`       ${result.message.slice(0, 72)}...`)
    }
    if (!ok) {
      failures.push(`${testCase.what}: expected ${testCase.expect}, got ${got}`)
    }
  }

  console.log()
  if (failures.length > 0) {
    console.error('MISMATCHES:')
    for (const failure of failures) console.error(`  - ${failure}`)
    process.exitCode = 1
    return
  }
  console.log(`OK: all ${CASES.length} cases behaved as the parser spec says.`)
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
