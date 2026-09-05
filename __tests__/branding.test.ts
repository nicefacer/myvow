import fs from 'fs'
import path from 'path'

/**
 * Three products share this codebase: MyVow (the main app), ChatRestore (the
 * chat assistant, on chatrestore.<host>) and Matrimony+ (the coach
 * marketplace). These guard the boundaries a rename is most likely to blur.
 */

const SRC = path.join(process.cwd(), 'src')

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (/\.(ts|tsx|json)$/.test(entry.name)) out.push(full)
  }
  return out
}

const files = walk(SRC)
const read = (f: string) => fs.readFileSync(f, 'utf8')

describe('ChatRestore branding', () => {
  it('has no "MyVow AI" left anywhere', () => {
    const offenders = files.filter((f) => read(f).includes('MyVow AI'))
    expect(offenders.map((f) => path.relative(SRC, f))).toEqual([])
  })

  it('has no "myvowai" subdomain left anywhere', () => {
    const offenders = files.filter((f) => read(f).includes('myvowai'))
    expect(offenders.map((f) => path.relative(SRC, f))).toEqual([])
  })

  it('routes the assistant subdomain to chatrestore', () => {
    expect(read(path.join(SRC, 'middleware.ts'))).toContain("hostname.startsWith('chatrestore.')")
  })
})

describe('MyVow keeps its own name', () => {
  // The rename must not have eaten the company. These are MyVow the platform,
  // not the assistant.
  it('still names MyVow in the clinical and pastoral disclosures', () => {
    const text = read(path.join(SRC, 'lib', 'disclosure-text.ts'))
    expect(text).toContain('**MyVow is not an emergency service.**')
    expect(text).toContain('**MyVow cannot promise you that privilege applies.**')
  })
})
