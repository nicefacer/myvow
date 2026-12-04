/**
 * Seeds the founding denomination, its subject taxonomy, and the acquisition
 * programme's starting list of sources.
 *
 *   npm run knowledge:seed
 *
 * Idempotent. The denomination is upserted by slug, the taxonomy by slug per
 * denomination, and each prospect by (denomination, name), so running it again
 * after editing this file updates rather than duplicates.
 *
 * ABOUT THE PROSPECT LIST. It is institution names and public web addresses
 * only. No contact names, no email addresses and no phone numbers are seeded,
 * deliberately: a named person's work contact details are theirs, they change,
 * and a stale list of them in a database is worse than no list. Staff add a
 * contact when they have actually spoken to somebody.
 *
 * The list is also a STARTING POINT and not a verified directory. Institutions
 * merge, close and rename; a web address here may be out of date. Verify each
 * entry before contacting it, and correct it in the portal rather than here --
 * upsertProspect keys on the name, so a correction made in the product
 * survives the next run of this script only if the name is unchanged.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import './load-env'
import { PrismaClient } from '@prisma/client'
import {
  CHURCHES_OF_CHRIST_CATEGORIES,
  type CategorySeed,
} from '../src/lib/knowledge/taxonomy'
import { FOUNDING_DENOMINATION_SLUG } from '../src/lib/knowledge/tenancy'

const prisma = new PrismaClient()

const DENOMINATION = {
  slug: FOUNDING_DENOMINATION_SLUG,
  name: 'Churches of Christ',
  shortName: 'Churches of Christ',
  summary:
    'We are building the Churches of Christ library first: preaching, lectures, class material and periodical archives, contributed by the congregations, schools, libraries and families who hold them.',
}

type ProspectKind =
  | 'CONGREGATION'
  | 'UNIVERSITY'
  | 'PUBLICATION'
  | 'LECTURESHIP'
  | 'LIBRARY'
  | 'PREACHER'
  | 'PERSONAL_ARCHIVE'
  | 'PARACHURCH'
  | 'OTHER'

interface ProspectSeed {
  kind: ProspectKind
  name: string
  website?: string
  region?: string
  notes?: string
}

/**
 * The starting list, by source category.
 *
 * Grouped the way the acquisition work actually divides, because each group
 * needs a different conversation: a university has a library and an archivist,
 * a lectureship has a director and a recording contract, a periodical has a
 * publisher and back issues it may still sell, and a family archive has
 * somebody's grief in it and no institution at all.
 */
const PROSPECTS: readonly ProspectSeed[] = [
  // --- The paper of record ------------------------------------------------
  {
    kind: 'PUBLICATION',
    name: 'The Christian Chronicle',
    website: 'https://christianchronicle.org',
    notes:
      'International newspaper for Churches of Christ, published at Oklahoma Christian University. Archive of news coverage; ask about back issues and about introductions to congregations it covers.',
  },
  {
    kind: 'PUBLICATION',
    name: 'Gospel Advocate',
    website: 'https://gospeladvocate.com',
    notes: 'Long-running periodical and publisher. Ask about the periodical archive separately from current books.',
  },
  {
    kind: 'PUBLICATION',
    name: '21st Century Christian',
    website: 'https://21stcc.com',
    notes: 'Publisher, including class curriculum. Curriculum rights are usually separate from periodical rights.',
  },

  // --- Universities and schools of preaching ------------------------------
  { kind: 'UNIVERSITY', name: 'Abilene Christian University', website: 'https://acu.edu', region: 'Texas' },
  { kind: 'UNIVERSITY', name: 'Harding University', website: 'https://harding.edu', region: 'Arkansas' },
  { kind: 'UNIVERSITY', name: 'Lipscomb University', website: 'https://lipscomb.edu', region: 'Tennessee' },
  { kind: 'UNIVERSITY', name: 'Pepperdine University', website: 'https://pepperdine.edu', region: 'California' },
  {
    kind: 'UNIVERSITY',
    name: 'Freed-Hardeman University',
    website: 'https://fhu.edu',
    region: 'Tennessee',
  },
  {
    kind: 'UNIVERSITY',
    name: 'Oklahoma Christian University',
    website: 'https://oc.edu',
    region: 'Oklahoma',
  },
  { kind: 'UNIVERSITY', name: 'Faulkner University', website: 'https://faulkner.edu', region: 'Alabama' },
  {
    kind: 'UNIVERSITY',
    name: 'Lubbock Christian University',
    website: 'https://lcu.edu',
    region: 'Texas',
  },
  {
    kind: 'UNIVERSITY',
    name: 'Heritage Christian University',
    website: 'https://hcu.edu',
    region: 'Alabama',
    notes: 'Preacher training. Likely to hold sermon and lecture recordings as well as coursework.',
  },
  {
    kind: 'UNIVERSITY',
    name: 'Southwestern Christian College',
    website: 'https://swcc.edu',
    region: 'Texas',
    notes:
      'Historically black college associated with Churches of Christ. Its preaching archive covers a tradition under-represented in every other collection on this list, which makes it a priority rather than an afterthought.',
  },
  { kind: 'UNIVERSITY', name: 'Florida College', website: 'https://floridacollege.edu', region: 'Florida' },
  {
    kind: 'UNIVERSITY',
    name: 'York University',
    website: 'https://york.edu',
    region: 'Nebraska',
    notes: 'Formerly York College. Confirm the current name before writing.',
  },

  // --- Lectureships -------------------------------------------------------
  {
    kind: 'LECTURESHIP',
    name: 'Pepperdine Bible Lectures',
    website: 'https://pepperdine.edu',
    notes:
      'Decades of recorded lectures. Ask who holds the recording rights: often the university, sometimes the speaker.',
  },
  {
    kind: 'LECTURESHIP',
    name: 'Harding University Lectureship',
    website: 'https://harding.edu',
  },
  {
    kind: 'LECTURESHIP',
    name: 'Freed-Hardeman University Annual Bible Lectureship',
    website: 'https://fhu.edu',
  },
  {
    kind: 'LECTURESHIP',
    name: 'Spiritual Sword Lectureship',
    notes: 'Held by the Getwell Road church of Christ, Memphis. Published lecture volumes as well as recordings.',
  },
  {
    kind: 'LECTURESHIP',
    name: 'Tulsa International Soul Winning Workshop',
    region: 'Oklahoma',
    notes: 'Large annual gathering with a long recording history.',
  },

  // --- Libraries and archives --------------------------------------------
  {
    kind: 'LIBRARY',
    name: 'Center for Restoration Studies, Abilene Christian University',
    website: 'https://acu.edu/library',
    notes:
      'The major archive of the Restoration Movement. Likely the single most valuable conversation on this list, and the one most likely to have conditions attached.',
  },
  {
    kind: 'LIBRARY',
    name: 'Disciples of Christ Historical Society',
    website: 'https://discipleshistory.org',
    notes:
      'Covers the wider Restoration Movement, including Churches of Christ. Holds periodicals and personal papers.',
  },
  {
    kind: 'LIBRARY',
    name: 'Brackett Library, Harding University',
    website: 'https://harding.edu/library',
    notes: 'Special collections and the lectureship recordings.',
  },
  {
    kind: 'LIBRARY',
    name: 'Beaman Library, Lipscomb University',
    website: 'https://lipscomb.edu/library',
  },

  // --- Missions and training ----------------------------------------------
  {
    kind: 'PARACHURCH',
    name: 'Truth for Today World Mission School',
    website: 'https://biblecourses.com',
    notes: 'Teaching material already published free of charge, which usually makes the rights conversation short.',
  },

  // --- The categories that have no institution behind them -----------------
  {
    kind: 'PERSONAL_ARCHIVE',
    name: 'Family sermon archives (open call)',
    notes:
      'Not an institution: a placeholder for the single largest and most fragile source. Cassettes and reel-to-reel in a widow\'s cupboard, with no catalogue and nobody to ask. Reached through congregations and through the Chronicle rather than directly, and every one of these needs the estate-permission path and a careful conversation.',
  },
  {
    kind: 'CONGREGATION',
    name: 'Congregations (open call)',
    notes:
      'Not an institution: a placeholder for the long tail. Reached through the universities, the lectureships and the Chronicle, two introductions at a time. Most hold a decade of recordings and have never been asked.',
  },
] as const

async function seedCategories(denominationId: string): Promise<{ created: number; updated: number }> {
  let created = 0
  let updated = 0

  async function upsert(seed: CategorySeed, parentId: string | null, order: number): Promise<string> {
    const existing = await prisma.knowledgeCategory.findUnique({
      where: { denominationId_slug: { denominationId, slug: seed.slug } },
      select: { id: true },
    })
    if (existing) {
      await prisma.knowledgeCategory.update({
        where: { id: existing.id },
        data: {
          label: seed.label,
          description: seed.description ?? null,
          parentId,
          sortOrder: order,
          active: true,
        },
      })
      updated += 1
      return existing.id
    }
    const row = await prisma.knowledgeCategory.create({
      data: {
        denominationId,
        slug: seed.slug,
        label: seed.label,
        description: seed.description ?? null,
        parentId,
        sortOrder: order,
      },
      select: { id: true },
    })
    created += 1
    return row.id
  }

  for (let i = 0; i < CHURCHES_OF_CHRIST_CATEGORIES.length; i += 1) {
    const parent = CHURCHES_OF_CHRIST_CATEGORIES[i]
    const parentId = await upsert(parent, null, i * 100)
    const children = parent.children ?? []
    for (let j = 0; j < children.length; j += 1) {
      await upsert(children[j], parentId, i * 100 + j + 1)
    }
  }

  return { created, updated }
}

async function main(): Promise<void> {
  const denomination = await prisma.denomination.upsert({
    where: { slug: DENOMINATION.slug },
    update: {
      name: DENOMINATION.name,
      shortName: DENOMINATION.shortName,
      summary: DENOMINATION.summary,
      isActive: true,
    },
    create: { ...DENOMINATION },
    select: { id: true, slug: true, name: true },
  })
  console.log(`denomination: ${denomination.name} (${denomination.slug})`)

  const categories = await seedCategories(denomination.id)
  console.log(`taxonomy: ${categories.created} created, ${categories.updated} updated`)

  let createdProspects = 0
  let updatedProspects = 0
  for (const seed of PROSPECTS) {
    const existing = await prisma.acquisitionProspect.findFirst({
      where: { denominationId: denomination.id, name: seed.name },
      select: { id: true },
    })
    const data = {
      kind: seed.kind,
      website: seed.website ?? null,
      region: seed.region ?? null,
      notes: seed.notes ?? null,
    }
    if (existing) {
      await prisma.acquisitionProspect.update({ where: { id: existing.id }, data })
      updatedProspects += 1
    } else {
      await prisma.acquisitionProspect.create({
        data: { denominationId: denomination.id, name: seed.name, ...data },
      })
      createdProspects += 1
    }
  }
  console.log(`prospects: ${createdProspects} created, ${updatedProspects} updated`)
  console.log('No contact names or email addresses were seeded. Staff add those from the portal.')
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
