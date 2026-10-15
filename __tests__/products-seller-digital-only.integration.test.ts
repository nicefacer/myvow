/**
 * @jest-environment node
 */

/**
 * Only MyVow sells physical goods, held at the database layer.
 *
 * Owner's rule: every user-seller lists DIGITAL products only; MyVow's own
 * listings (sellerUserId NULL) may be physical or digital. lib/shop/products.ts
 * already enforces it on the two write paths it owns -- isPhysical is
 * hardcoded false on a seller create, and a seller's edit touching isPhysical
 * or shippingCents is a 400.
 *
 * This pins the CHECK constraint behind those paths, because
 * products.isPhysical DEFAULTS TO TRUE: a future insert that simply omits the
 * column would create a physical seller product, and two call sites
 * enforcing an invariant are two call sites that can be bypassed. The
 * omitted-column case below is the one the application layer cannot catch.
 *
 * Run `npm run test:db:reset` first.
 */
export {}

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

async function makeSeller(): Promise<string> {
  n += 1
  return (
    await prisma.user.create({
      data: { email: `digonly-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role: 'COACH' },
      select: { id: true },
    })
  ).id
}

/** Raw insert, so the column list is ours to choose -- including omitting it. */
function insertProduct(opts: { sellerUserId: string | null; isPhysical?: boolean }) {
  n += 1
  const id = `digonly-p-${n}-${run}`
  const base = `'${id}', 'P ${n}', 'digonly-${n}-${run}', 'd', 'c', 't', 10, 'i', NOW()`
  // Two spellings on purpose: naming isPhysical, and leaving it to the default.
  const sql =
    opts.isPhysical === undefined
      ? `INSERT INTO products (id, name, slug, description, category, tags, price, images, "updatedAt", "sellerUserId")
         VALUES (${base}, ${opts.sellerUserId === null ? 'NULL' : `'${opts.sellerUserId}'`})`
      : `INSERT INTO products (id, name, slug, description, category, tags, price, images, "updatedAt", "sellerUserId", "isPhysical")
         VALUES (${base}, ${opts.sellerUserId === null ? 'NULL' : `'${opts.sellerUserId}'`}, ${opts.isPhysical})`
  return prisma.$executeRawUnsafe(sql).then(() => id)
}

const VIOLATION = /products_seller_digital_only/

describe('only MyVow sells physical goods', () => {
  it("allows MyVow's own physical listing", async () => {
    await expect(insertProduct({ sellerUserId: null, isPhysical: true })).resolves.toBeTruthy()
  })

  it("allows MyVow's own digital listing", async () => {
    await expect(insertProduct({ sellerUserId: null, isPhysical: false })).resolves.toBeTruthy()
  })

  it("allows a seller's digital listing", async () => {
    const seller = await makeSeller()
    await expect(insertProduct({ sellerUserId: seller, isPhysical: false })).resolves.toBeTruthy()
  })

  it("refuses a seller's physical listing", async () => {
    const seller = await makeSeller()
    await expect(insertProduct({ sellerUserId: seller, isPhysical: true })).rejects.toThrow(VIOLATION)
  })

  it('refuses a seller row that omits isPhysical, since the column defaults to true', async () => {
    // The case the application layer cannot catch: no write path names the
    // column, so nothing but the constraint stands between this insert and a
    // physical product owned by a user-seller.
    const seller = await makeSeller()
    await expect(insertProduct({ sellerUserId: seller })).rejects.toThrow(VIOLATION)
  })

  it('refuses flipping a live seller product to physical', async () => {
    const seller = await makeSeller()
    const id = await insertProduct({ sellerUserId: seller, isPhysical: false })
    await expect(prisma.product.update({ where: { id }, data: { isPhysical: true } })).rejects.toThrow(VIOLATION)
  })

  it('still lets a seller product be reassigned to MyVow and then made physical', async () => {
    // The constraint is about who owns the row, not a one-way door: an admin
    // taking a listing over is the branch that makes physical legal again.
    const seller = await makeSeller()
    const id = await insertProduct({ sellerUserId: seller, isPhysical: false })
    await prisma.product.update({ where: { id }, data: { sellerUserId: null, isPhysical: true } })
    const after = await prisma.product.findUnique({ where: { id }, select: { isPhysical: true, sellerUserId: true } })
    expect(after).toEqual({ isPhysical: true, sellerUserId: null })
  })
})

// Releases this file's Prisma pool, as the other integration suites do. Suites
// share one worker, so a pool left open here stays open for the rest of the
// run; eighteen such files peaked at 108 connections against Postgres's
// default max_connections of 100, which is why suites failed intermittently
// with "too many clients already" and the failing set moved between runs.
afterAll(async () => {
  await prisma.$disconnect()
})
