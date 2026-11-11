/**
 * The workspace's own vocabularies, and the two places they must agree with.
 *
 * SAVED_KINDS and PROJECT_COLORS are declared in TypeScript so the UI can
 * label and order them without importing the Prisma client into a browser
 * bundle. That duplication is deliberate and it is exactly the kind that rots:
 * an enum value added to prisma/schema.prisma and not here renders as "Note",
 * and one added here and not there is a 500 from the database the first time
 * somebody picks it. These tests read the schema file and fail the build when
 * the two drift apart.
 *
 * The nav is checked for the same reason: WORKSPACE_NAV is what both the chat
 * sidebar and the six pages render from, and a page whose route does not exist
 * is the dead link the old disabled-with-a-pill nav was there to avoid.
 */

import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import {
  MAX_COLLECTIONS_PER_USER,
  MAX_ITEMS_PER_COLLECTION,
  MAX_PROJECTS_PER_USER,
  PROJECT_COLORS,
  SAVED_KINDS,
  WORKSPACE_NAV,
  isProjectColor,
  isSavedKind,
  projectColor,
  savedKindLabel,
} from '@/lib/chatrestore/workspace'
import { CONNECTORS, connectorFor, isSwitchable } from '@/lib/chatrestore/connectors'

const REPO = join(__dirname, '..')
const schema = readFileSync(join(REPO, 'prisma', 'schema.prisma'), 'utf8')

describe('saved kinds', () => {
  it('match the ChatRestoreSavedKind enum in the schema', () => {
    const block = schema.match(/enum ChatRestoreSavedKind \{([^}]*)\}/)
    expect(block).not.toBeNull()

    const inSchema = block![1]
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('//') && !line.startsWith('///'))

    expect([...inSchema].sort()).toEqual([...SAVED_KINDS.map((k) => k.value)].sort())
  })

  it('accepts only the kinds it ships', () => {
    for (const kind of SAVED_KINDS) expect(isSavedKind(kind.value)).toBe(true)
    expect(isSavedKind('SOMETHING_ELSE')).toBe(false)
    expect(isSavedKind(null)).toBe(false)
    expect(isSavedKind(undefined)).toBe(false)
    expect(isSavedKind(7)).toBe(false)
  })

  it('labels every kind, and falls back rather than rendering a raw enum', () => {
    expect(savedKindLabel('SCRIPTURE')).toBe('Scripture')
    expect(savedKindLabel('WHAT')).toBe('Note')
  })
})

describe('project colours', () => {
  // The column stores one of these tokens, so restyling the palette must be a
  // change to this list and never a data migration.
  it('are tokens, not hexes or Tailwind classes', () => {
    for (const colour of PROJECT_COLORS) {
      expect(colour.token).toMatch(/^[a-z]+$/)
      expect(colour.token).not.toContain('#')
      expect(colour.token).not.toContain('-')
    }
  })

  it('matches the default the schema writes for a new project', () => {
    const column = schema.match(/color\s+String\s+@default\("([^"]+)"\)/)
    expect(column).not.toBeNull()
    expect(isProjectColor(column![1])).toBe(true)
  })

  it('accepts only the tokens it ships', () => {
    for (const colour of PROJECT_COLORS) expect(isProjectColor(colour.token)).toBe(true)
    expect(isProjectColor('chartreuse')).toBe(false)
    expect(isProjectColor('bg-red-500')).toBe(false)
  })

  // A stored token this release no longer ships must still render.
  it('falls back for a token it does not know', () => {
    expect(projectColor('retired-token')).toEqual(PROJECT_COLORS[0])
    expect(projectColor('rose').token).toBe('rose')
  })
})

describe('the workspace nav', () => {
  it('names the six surfaces the product owner asked for', () => {
    expect(WORKSPACE_NAV.map((n) => n.label)).toEqual([
      'Images',
      'Collections',
      'Projects',
      'Connectors',
      'Vibe Koda',
      'Plan',
    ])
  })

  // The whole point of replacing the disabled stubs: every item now goes
  // somewhere real. A nav item that 404s costs more trust than one that says
  // it is not ready.
  it('has a page on disk behind every item', () => {
    for (const item of WORKSPACE_NAV) {
      const route = item.href.replace(/^\/app/, '')
      const file = join(REPO, 'src', 'app', 'ai', 'app', route, 'page.tsx')
      expect(existsSync(file)).toBe(true)
    }
  })

  it('keys every href into the workspace, so none escapes the host', () => {
    for (const item of WORKSPACE_NAV) {
      expect(item.href.startsWith('/app/')).toBe(true)
    }
  })

  it('marks exactly the three surfaces whose weights are still training', () => {
    const preview = WORKSPACE_NAV.filter((n) => n.status === 'preview').map((n) => n.key)
    expect(preview).toEqual(['images', 'vibe-koda', 'plan'])

    const live = WORKSPACE_NAV.filter((n) => n.status === 'live').map((n) => n.key)
    expect(live).toEqual(['collections', 'projects', 'connectors'])
  })

  it('has unique keys, since the active item is matched on them', () => {
    const keys = WORKSPACE_NAV.map((n) => n.key)
    expect(new Set(keys).size).toBe(keys.length)
  })
})

describe('the connector catalogue', () => {
  it('states a reach for every entry, in a sentence rather than a label', () => {
    for (const connector of CONNECTORS) {
      // The decision a member makes here is a permission; "integrates with
      // your calendar" is not enough to make it on.
      expect(connector.reach.length).toBeGreaterThan(40)
      expect(connector.summary.length).toBeGreaterThan(10)
    }
  })

  it('has unique keys, since a row is stored against one', () => {
    const keys = CONNECTORS.map((c) => c.key)
    expect(new Set(keys).size).toBe(keys.length)
  })

  // Crisis escalation is never behind a paywall and never behind a toggle
  // either: a switch that can turn off the route to a human is a switch that
  // gets found by the wrong person on the wrong evening.
  it('refuses to switch a safety-floor connector', () => {
    const mandatory = CONNECTORS.filter((c) => c.mandatory)
    expect(mandatory.map((c) => c.key)).toContain('human-escalation')
    for (const connector of mandatory) {
      expect(isSwitchable(connector.key)).toBe(false)
    }
  })

  it('refuses to switch something with nothing behind it yet', () => {
    for (const connector of CONNECTORS.filter((c) => c.availability === 'coming')) {
      expect(isSwitchable(connector.key)).toBe(false)
    }
  })

  it('allows the ones that are available and optional', () => {
    const switchable = CONNECTORS.filter(
      (c) => c.availability === 'available' && !c.mandatory
    ).map((c) => c.key)
    expect(switchable.length).toBeGreaterThan(0)
    for (const key of switchable) expect(isSwitchable(key)).toBe(true)
  })

  // An unknown key must be refused rather than stored: a row naming a
  // connector this release does not ship would promise reach that does not
  // exist, and would survive into the release that does ship that key.
  it('refuses a key it does not ship', () => {
    expect(connectorFor('not-a-connector')).toBeUndefined()
    expect(isSwitchable('not-a-connector')).toBe(false)
    expect(isSwitchable('')).toBe(false)
  })
})

describe('the limits', () => {
  // They bound a runaway client, not the product, so they are generous and a
  // member who hits one is told the number.
  it('are high enough not to ration ordinary use', () => {
    expect(MAX_PROJECTS_PER_USER).toBeGreaterThanOrEqual(50)
    expect(MAX_COLLECTIONS_PER_USER).toBeGreaterThanOrEqual(50)
    expect(MAX_ITEMS_PER_COLLECTION).toBeGreaterThanOrEqual(100)
  })
})

describe('the schema', () => {
  // All three keep on User rather than through subjectId: none is a clinical
  // record. The one thing that can be is a saved item's body, and it is sealed
  // for exactly that reason.
  it('seals a saved items body and leaves its title readable', () => {
    const model = schema.match(/model ChatRestoreCollectionItem \{([\s\S]*?)\n\}/)
    expect(model).not.toBeNull()
    expect(model![1]).toMatch(/encryptedBody\s+Bytes\?/)
    expect(model![1]).toMatch(/title\s+String/)
    expect(model![1]).not.toMatch(/\n\s+body\s+String/)
  })

  // Deleting a folder must never be a way to lose a conversation.
  it('unfiles conversations when a project is deleted rather than deleting them', () => {
    const model = schema.match(/model AiConversation \{([\s\S]*?)\n\}/)
    expect(model).not.toBeNull()
    expect(model![1]).toContain('onDelete: SetNull')
  })

  it('enforces row level security on all four new tables', () => {
    const migration = readFileSync(
      join(REPO, 'prisma', 'migrations', '20261102120000_chatrestore_workspace', 'migration.sql'),
      'utf8'
    )
    for (const table of [
      'chatrestore_projects',
      'chatrestore_collections',
      'chatrestore_collection_items',
      'chatrestore_connectors',
    ]) {
      expect(migration).toContain(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`)
      expect(migration).toContain(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`)
    }
  })
})
