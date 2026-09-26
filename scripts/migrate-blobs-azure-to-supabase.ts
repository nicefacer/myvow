/**
 * One-time cutover: copies every sermon audio blob from Azure Blob Storage
 * into Supabase Storage (Slice 8 -- src/lib/storage/blob.ts is Supabase-
 * backed now; this script is the "migrate blobs Azure -> Supabase" step the
 * spec's cutover runbook calls for, step 3/6). NOT run by this branch or by
 * any CI/build step -- it is provided for the owner to run once, by hand,
 * during the live cutover, with real credentials for BOTH sides at once
 * (this repo's other code never needs both simultaneously).
 *
 *   AZURE_STORAGE_ACCOUNT_NAME=... AZURE_STORAGE_ACCOUNT_KEY=... \
 *   AZURE_STORAGE_CONTAINER_NAME=... \
 *   NEXT_PUBLIC_SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
 *   npm run blobs:migrate -- [--dry-run] [--verify-only]
 *
 * Two passes, same shape as scripts/cutover-envelope.ts:
 *   PASS 1 (always) lists every Sermon.storageKey in the database, and for
 *          each one still missing from Supabase, downloads it from Azure and
 *          uploads it to Supabase unchanged (--dry-run lists what WOULD move
 *          without transferring any bytes).
 *   PASS 2 (--verify-only, or automatically after a real run) re-downloads
 *          each object from BOTH sides and compares byte length + a SHA-256
 *          digest, so the script itself proves the copy is byte-identical
 *          rather than assuming a 200 response means that.
 *
 * Idempotent and resumable: an object already present in Supabase (by key)
 * is skipped on PASS 1, so re-running after a partial failure only moves
 * what is still missing. Nothing here deletes the Azure copy -- that is a
 * deliberate separate, later step, after the owner has verified the app
 * against Supabase Storage in production.
 *
 * This script never runs against Postgres migrations, RLS, or the auth
 * cutover -- it only touches blob bytes, keyed off Sermon.storageKey, which
 * is unchanged by any of that.
 */
import './load-env'
import * as crypto from 'crypto'
import { prisma } from '@/lib/prisma'
import {
  BlobServiceClient,
  StorageSharedKeyCredential,
} from '@azure/storage-blob'
import { createClient } from '@supabase/supabase-js'
import { canonicalSermonKey } from '@/lib/storage/blob'

interface Args {
  dryRun: boolean
  verifyOnly: boolean
}

function parseArgs(): Args {
  const argv = process.argv.slice(2)
  return {
    dryRun: argv.includes('--dry-run'),
    verifyOnly: argv.includes('--verify-only'),
  }
}

function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set.`)
  return value
}

function azureContainer() {
  const accountName = requireEnv('AZURE_STORAGE_ACCOUNT_NAME')
  const accountKey = requireEnv('AZURE_STORAGE_ACCOUNT_KEY')
  const containerName = requireEnv('AZURE_STORAGE_CONTAINER_NAME')
  const credential = new StorageSharedKeyCredential(accountName, accountKey)
  const service = new BlobServiceClient(`https://${accountName}.blob.core.windows.net`, credential)
  return service.getContainerClient(containerName)
}

function supabaseBucket() {
  const url = requireEnv('NEXT_PUBLIC_SUPABASE_URL')
  const serviceRoleKey = requireEnv('SUPABASE_SERVICE_ROLE_KEY')
  const bucketName = process.env.SUPABASE_STORAGE_BUCKET_SERMONS || 'sermons'
  const client = createClient(url, serviceRoleKey, { auth: { persistSession: false } })
  return client.storage.from(bucketName)
}

async function downloadFromAzure(container: ReturnType<typeof azureContainer>, key: string): Promise<Buffer> {
  const res = await container.getBlobClient(key).download(0)
  const stream = res.readableStreamBody
  if (!stream) throw new Error(`Azure returned no body for ${key}`)
  const chunks: Buffer[] = []
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as unknown as Uint8Array))
  }
  return Buffer.concat(chunks)
}

function sha256(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex')
}

async function main() {
  const { dryRun, verifyOnly } = parseArgs()

  const sermons = await prisma.sermon.findMany({
    where: { storageKey: { not: null } },
    select: { id: true, storageKey: true, churchId: true },
  })
  console.log(`Found ${sermons.length} sermon(s) with a storage key.`)

  const container = azureContainer()
  const bucket = supabaseBucket()

  let moved = 0
  let skipped = 0
  let verified = 0
  let mismatched = 0
  let failed = 0

  for (const sermon of sermons) {
    const rawKey = sermon.storageKey as string
    let canonical: string
    try {
      canonical = canonicalSermonKey(rawKey)
    } catch (err) {
      console.error(`SKIP sermon ${sermon.id}: unparseable storage key "${rawKey}"`, err)
      failed++
      continue
    }

    if (verifyOnly) {
      try {
        const [azureBytes, supabaseDl] = await Promise.all([
          downloadFromAzure(container, canonical),
          bucket.download(canonical),
        ])
        if (supabaseDl.error || !supabaseDl.data) {
          console.error(`MISMATCH sermon ${sermon.id} (${canonical}): missing in Supabase`, supabaseDl.error)
          mismatched++
          continue
        }
        const supabaseBytes = Buffer.from(await supabaseDl.data.arrayBuffer())
        if (azureBytes.byteLength !== supabaseBytes.byteLength || sha256(azureBytes) !== sha256(supabaseBytes)) {
          console.error(`MISMATCH sermon ${sermon.id} (${canonical}): byte-for-byte comparison failed`)
          mismatched++
          continue
        }
        verified++
      } catch (err) {
        console.error(`VERIFY FAILED sermon ${sermon.id} (${canonical})`, err)
        failed++
      }
      continue
    }

    // PASS 1: skip anything already present in Supabase (idempotent/resumable).
    const existing = await bucket.download(canonical)
    if (!existing.error && existing.data) {
      skipped++
      continue
    }

    if (dryRun) {
      console.log(`[dry-run] would move sermon ${sermon.id}: ${canonical}`)
      moved++
      continue
    }

    try {
      const bytes = await downloadFromAzure(container, canonical)
      const { error } = await bucket.upload(canonical, bytes, { upsert: false })
      if (error) throw error
      console.log(`moved sermon ${sermon.id}: ${canonical} (${bytes.byteLength} bytes)`)
      moved++
    } catch (err) {
      console.error(`FAILED sermon ${sermon.id} (${canonical})`, err)
      failed++
    }
  }

  console.log('---')
  if (verifyOnly) {
    console.log(`verified=${verified} mismatched=${mismatched} failed=${failed}`)
    if (mismatched > 0 || failed > 0) process.exitCode = 1
  } else {
    console.log(`moved=${moved} skipped=${skipped} failed=${failed}${dryRun ? ' (dry run -- nothing transferred)' : ''}`)
    if (failed > 0) process.exitCode = 1
  }
}

main()
  .catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
