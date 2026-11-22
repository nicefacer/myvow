/**
 * The subject headings a contributor files material under.
 *
 * Per denomination, not platform-wide. The headings that make a corpus
 * navigable are the ones that tradition actually uses -- a Churches of Christ
 * library wants "Restoration history" and "The Lord's Supper"; imposing that
 * list on another fellowship would make the headings wrong everywhere -- so
 * the taxonomy is data, seeded per tenant, and this file is the shape plus the
 * founding tenant's starting list.
 *
 * The seed list is a starting point and is expected to be edited by the people
 * who know the material. It is not doctrine, and nothing in retrieval depends
 * on a particular heading existing.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import type { CategorySource } from '@prisma/client'

export interface CategorySeed {
  slug: string
  label: string
  description?: string
  children?: CategorySeed[]
}

/**
 * The Churches of Christ starting taxonomy.
 *
 * Two kinds of heading, deliberately mixed: the subjects any congregation
 * preaches on, and the ones this fellowship's own archive is distinctively
 * rich in -- the Restoration Movement's history, its periodical literature,
 * its lectureships, its missions. A taxonomy of only the first kind would make
 * a Christian Chronicle archive and a 1950s gospel meeting look like the same
 * thing.
 */
export const CHURCHES_OF_CHRIST_CATEGORIES: readonly CategorySeed[] = [
  {
    slug: 'marriage-and-family',
    label: 'Marriage and family',
    description: 'Marriage, parenting, divorce and remarriage, the home.',
    children: [
      { slug: 'marriage-restoration', label: 'Marriage restoration and reconciliation' },
      { slug: 'divorce-and-remarriage', label: 'Divorce and remarriage' },
      { slug: 'parenting-and-the-home', label: 'Parenting and the home' },
      { slug: 'singleness-and-widowhood', label: 'Singleness and widowhood' },
    ],
  },
  {
    slug: 'scripture-and-exposition',
    label: 'Scripture and exposition',
    description: 'Expository preaching and class material, book by book.',
    children: [
      { slug: 'old-testament', label: 'Old Testament' },
      { slug: 'gospels-and-acts', label: 'Gospels and Acts' },
      { slug: 'epistles', label: 'Epistles' },
      { slug: 'revelation-and-prophecy', label: 'Revelation and prophecy' },
    ],
  },
  {
    slug: 'the-church',
    label: 'The church',
    description: 'Worship, the Lord\'s Supper, eldership, fellowship, discipline.',
    children: [
      { slug: 'worship', label: 'Worship' },
      { slug: 'the-lords-supper', label: "The Lord's Supper" },
      { slug: 'elders-and-deacons', label: 'Elders and deacons' },
      { slug: 'fellowship-and-unity', label: 'Fellowship and unity' },
    ],
  },
  {
    slug: 'salvation-and-discipleship',
    label: 'Salvation and discipleship',
    children: [
      { slug: 'baptism', label: 'Baptism' },
      { slug: 'grace-and-faith', label: 'Grace and faith' },
      { slug: 'repentance-and-restoration', label: 'Repentance and restoration' },
      { slug: 'christian-living', label: 'Christian living' },
    ],
  },
  {
    slug: 'restoration-history',
    label: 'Restoration history',
    description:
      'The Restoration Movement, its people, its divisions and its periodical literature.',
    children: [
      { slug: 'movement-biography', label: 'Preachers and biography' },
      { slug: 'periodicals-and-journals', label: 'Periodicals and journals' },
      { slug: 'congregational-history', label: 'Congregational history' },
    ],
  },
  {
    slug: 'missions-and-benevolence',
    label: 'Missions and benevolence',
    children: [
      { slug: 'world-missions', label: 'World missions' },
      { slug: 'benevolence-and-relief', label: 'Benevolence and relief' },
      { slug: 'childrens-homes', label: "Children's homes" },
    ],
  },
  {
    slug: 'teaching-and-training',
    label: 'Teaching and training',
    children: [
      { slug: 'bible-class-curriculum', label: 'Bible class curriculum' },
      { slug: 'preacher-training', label: 'Preacher training' },
      { slug: 'youth-and-campus', label: 'Youth and campus work' },
    ],
  },
  {
    slug: 'lectureships-and-meetings',
    label: 'Lectureships and meetings',
    description: 'Lectureship lectures, gospel meetings, forums and debates.',
  },
  {
    slug: 'counselling-and-care',
    label: 'Counselling and care',
    description: 'Pastoral care, grief, addiction, mental health, crisis.',
    children: [
      { slug: 'grief-and-loss', label: 'Grief and loss' },
      { slug: 'addiction-and-recovery', label: 'Addiction and recovery' },
      { slug: 'abuse-and-safety', label: 'Abuse and safety' },
    ],
  },
]

export interface CategoryNode {
  id: string
  slug: string
  label: string
  description: string | null
  children: CategoryNode[]
}

/**
 * The denomination's taxonomy as a two-level tree.
 *
 * Built from a single query and assembled in memory rather than walked with
 * one query per level: a subject list is read on every upload form, and a
 * taxonomy of a hundred headings is not worth a hundred round trips.
 */
export async function categoryTree(denominationId: string): Promise<CategoryNode[]> {
  const rows = await prisma.knowledgeCategory.findMany({
    where: { denominationId, active: true },
    orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
    select: { id: true, slug: true, label: true, description: true, parentId: true },
  })

  const nodes = new Map<string, CategoryNode>(
    rows.map((row) => [
      row.id,
      { id: row.id, slug: row.slug, label: row.label, description: row.description, children: [] },
    ])
  )
  const roots: CategoryNode[] = []
  for (const row of rows) {
    const node = nodes.get(row.id)
    if (!node) continue
    // A child whose parent is inactive is promoted to a root rather than
    // hidden: a heading nobody can file under is worse than one out of place.
    const parent = row.parentId ? nodes.get(row.parentId) : undefined
    if (parent) parent.children.push(node)
    else roots.push(node)
  }
  return roots
}

/**
 * Replaces the headings on a resource.
 *
 * A replace rather than an add, because the form posts the whole set: an add
 * would make unticking a heading impossible. Only this source's links are
 * touched -- a contributor's edit does not remove a staff cataloguer's
 * heading, and a staff edit does not quietly overrule the contributor's own
 * description of their material.
 */
export async function setResourceCategories(input: {
  resourceId: string
  denominationId: string
  slugs: string[]
  source: CategorySource
  assignedByUserId: string | null
}): Promise<{ applied: string[]; unknown: string[] }> {
  const wanted = Array.from(
    new Set(input.slugs.map((s) => s.trim().toLowerCase()).filter(Boolean))
  )
  const categories = await prisma.knowledgeCategory.findMany({
    where: { denominationId: input.denominationId, active: true, slug: { in: wanted } },
    select: { id: true, slug: true },
  })
  const found = new Set(categories.map((c) => c.slug))

  await prisma.$transaction(async (tx) => {
    await tx.resourceCategoryLink.deleteMany({
      where: { resourceId: input.resourceId, source: input.source },
    })
    for (const category of categories) {
      await tx.resourceCategoryLink.create({
        data: {
          resourceId: input.resourceId,
          categoryId: category.id,
          source: input.source,
          assignedByUserId: input.assignedByUserId,
        },
      })
    }
  })

  return {
    applied: categories.map((c) => c.slug),
    unknown: wanted.filter((slug) => !found.has(slug)),
  }
}

/** Seeds or updates a denomination's taxonomy. Idempotent, by slug. */
export async function seedCategories(
  denominationId: string,
  seeds: readonly CategorySeed[] = CHURCHES_OF_CHRIST_CATEGORIES
): Promise<{ created: number; updated: number }> {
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

  for (let i = 0; i < seeds.length; i += 1) {
    const parentId = await upsert(seeds[i], null, i * 100)
    const children = seeds[i].children ?? []
    for (let j = 0; j < children.length; j += 1) {
      await upsert(children[j], parentId, i * 100 + j + 1)
    }
  }

  return { created, updated }
}
