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

/**
 * Config at the repo root, which walk(SRC) does not reach.
 *
 * .env.example kept both the old product name and the old subdomain through
 * the whole rebrand precisely because the guard only looked inside src/.
 */
const ROOT_FILES = ['.env.example', 'next.config.js']
  .map((f) => path.join(process.cwd(), f))
  .filter((f) => fs.existsSync(f))

describe('ChatRestore branding', () => {
  it('has no "MyVow AI" left anywhere', () => {
    const offenders = files.filter((f) => read(f).includes('MyVow AI'))
    expect(offenders.map((f) => path.relative(SRC, f))).toEqual([])
  })

  // middleware.ts is the one legitimate mention: it names the old host in
  // order to forward it. Everywhere else, a mention means something was missed.
  it('has no "myvowai" subdomain left outside the forwarding rule', () => {
    const offenders = files
      .filter((f) => read(f).includes('myvowai'))
      .map((f) => path.relative(SRC, f))
      .filter((f) => f !== 'middleware.ts')
    expect(offenders).toEqual([])
  })

  it('mentions the old host in middleware only to redirect it', () => {
    const mw = read(path.join(SRC, 'middleware.ts'))
    for (const line of mw.split(String.fromCharCode(10))) {
      if (!line.includes('myvowai') || line.trim().startsWith('//')) continue
      // Every live mention must be part of the forward, never a route guard.
      expect(line).toMatch(/startsWith|replace/)
    }
  })

  it('has no old name left in root config either', () => {
    const offenders = ROOT_FILES.filter((f) => {
      const text = read(f)
      // next.config.js names old paths as redirect sources, which is correct.
      const stripped = f.endsWith('next.config.js')
        ? text.replace(/source: '[^']*'/g, '')
        : text
      return stripped.includes('MyVow AI') || stripped.includes('myvowai')
    })
    expect(offenders.map((f) => path.basename(f))).toEqual([])
  })

  it('routes the assistant subdomain to chatrestore', () => {
    expect(read(path.join(SRC, 'middleware.ts'))).toContain("hostname.startsWith('chatrestore.')")
  })

  // A host cannot be expressed in next.config.js redirects, so the old
  // subdomain would simply 404 without this.
  it('forwards the old subdomain instead of letting it 404', () => {
    const mw = read(path.join(SRC, 'middleware.ts'))
    expect(mw).toContain("hostname.startsWith('myvowai.')")
    expect(mw).toContain("'chatrestore.'")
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

/**
 * Redirects are the one place a rename can quietly destroy itself.
 *
 * Before this suite existed, next.config.js still carried redirects from an
 * earlier rename in the opposite direction (/chatrestore -> /myvow-ai). The
 * moment the real routes moved to /chatrestore those rules would have
 * intercepted the pages they name and forwarded them to URLs that no longer
 * exist -- every ChatRestore page, dead, with the routes themselves perfectly
 * fine.
 */
describe('redirects', () => {
  const config = require(path.join(process.cwd(), 'next.config.js'))

  async function rules() {
    return (await config.redirects()) as { source: string; destination: string }[]
  }

  it('never redirects a path to itself', async () => {
    for (const r of await rules()) expect(r.destination).not.toBe(r.source)
  })

  it('never sends anything to the old name', async () => {
    for (const r of await rules()) {
      expect(r.destination).not.toMatch(/\/myvow-ai/)
    }
  })

  it('forwards the old assistant paths to the new ones', async () => {
    const all = await rules()
    const find = (source: string) => all.find((r) => r.source === source)
    expect(find('/myvow-ai')?.destination).toBe('/chatrestore')
    expect(find('/myvow-ai/:path*')?.destination).toBe('/chatrestore/:path*')
    expect(find('/myvow-ai-funding')?.destination).toBe('/chatrestore-funding')
  })

  // A source that is also a live route would shadow the page forever.
  it('never uses a live ChatRestore route as a redirect source', async () => {
    for (const r of await rules()) {
      expect(r.source).not.toMatch(/^\/chatrestore(\/|$)/)
    }
  })
})
