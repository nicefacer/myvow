import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getCourseTree, toCourseJson } from '@/lib/course-builder/repository'
import { buildH5pPackage, courseMediaIds, type PackageMedia } from '@/lib/course-builder/h5p-export'
import { handle, HttpError, limitWrites, requireActor } from '@/lib/course-builder/http'
import { objectStore } from '@/lib/storage/object-store'
import type { ActivityType } from '@/lib/course-builder/schemas'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type Params = { params: Promise<{ courseId: string }> }

/**
 * Media is read into memory to build the zip, so the export has a ceiling.
 * Tunable per deployment; the default comfortably fits image-heavy courses
 * and a few short videos.
 */
function maxExportMediaBytes(): number {
  const raw = Number.parseInt(process.env.COURSE_EXPORT_MAX_MEDIA_BYTES ?? '', 10)
  return Number.isInteger(raw) && raw > 0 ? raw : 300 * 1024 * 1024
}

function fileSafe(title: string): string {
  return title.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'course'
}

/** Download a course as Course JSON (`?format=json`) or an H5P package (`?format=h5p`). */
export async function GET(req: Request, { params }: Params) {
  return handle(async () => {
    const { courseId } = await params
    const actor = await requireActor()
    limitWrites(actor, 'course-export', 10)
    const format = new URL(req.url).searchParams.get('format') ?? 'json'
    const course = await getCourseTree(actor, courseId)
    const name = fileSafe(course.title)

    if (format === 'json') {
      return new NextResponse(JSON.stringify(toCourseJson(course), null, 2), {
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': `attachment; filename="${name}.course.json"`,
          'Cache-Control': 'no-store',
        },
      })
    }
    if (format !== 'h5p') throw new HttpError(400, 'Unknown export format.')

    const exportCourse = {
      title: course.title,
      description: course.description,
      sections: course.sections.map((s) => ({
        title: s.title,
        lessons: s.lessons.map((l) => ({
          title: l.title,
          activities: l.activities.map((a) => ({ type: a.type as ActivityType, title: a.title, content: a.content })),
        })),
      })),
    }
    const ids = courseMediaIds(exportCourse)
    const objects = ids.length
      ? await prisma.mediaObject.findMany({ where: { id: { in: ids }, scopeId: course.id, status: 'READY' } })
      : []
    const total = objects.reduce((n, o) => n + o.sizeBytes, 0)
    if (total > maxExportMediaBytes()) {
      throw new HttpError(413, 'This course has too much media to export as one H5P package.')
    }
    const media: PackageMedia[] = []
    for (const o of objects) {
      const bytes = await objectStore().getBytes(o.key)
      media.push({ mediaId: o.id, filename: o.key.split('/').pop() as string, contentType: o.contentType, bytes })
    }
    let pkg: Uint8Array
    try {
      pkg = buildH5pPackage(exportCourse, media)
    } catch (err) {
      throw new HttpError(422, (err as Error).message)
    }
    return new NextResponse(Buffer.from(pkg), {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${name}.h5p"`,
        'Cache-Control': 'no-store',
      },
    })
  })
}
