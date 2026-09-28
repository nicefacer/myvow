import { mkdir, writeFile } from 'fs/promises'
import path from 'path'

/**
 * Writes an admin media-library file under public/uploads/<folder>/. The
 * caller has already validated `folder` (isSafeFolder) and generated
 * `filename`; the containment check here is defence in depth.
 */
export async function saveToPublicUploads(folder: string, filename: string, bytes: Buffer): Promise<void> {
  const root = path.join(process.cwd(), 'public', 'uploads')
  const dir = path.join(root, folder)
  const target = path.join(dir, filename)
  if (!dir.startsWith(root + path.sep) || path.dirname(target) !== dir) {
    throw new Error('Refusing to write outside public/uploads.')
  }
  await mkdir(dir, { recursive: true })
  await writeFile(target, bytes)
}
