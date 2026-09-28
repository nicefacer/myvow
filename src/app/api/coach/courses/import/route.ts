import { NextResponse } from 'next/server'
import { z } from 'zod'
import { importCourseJson } from '@/lib/course-builder/repository'
import { handle, HttpError, limitWrites, requireActor } from '@/lib/course-builder/http'

export const dynamic = 'force-dynamic'

/** Course JSON files are small; anything bigger is not a course export. */
const MAX_IMPORT_BYTES = 2 * 1024 * 1024

/** Create a new draft course from a Course JSON file (see src/lib/course-builder/schemas.ts). */
export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'course-create', 20)
    const text = await req.text()
    if (Buffer.byteLength(text) > MAX_IMPORT_BYTES) throw new HttpError(413, 'That file is too large to be a course export.')
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch {
      throw new HttpError(400, 'That file is not valid JSON.')
    }
    const result = await importCourseJson(actor, z.unknown().parse(raw))
    return NextResponse.json(result, { status: 201 })
  })
}
