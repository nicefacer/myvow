'use client'

/**
 * The builder's client for /api/coach/courses/**.
 *
 * Every write carries the course version the builder last saw and returns the
 * new one. Writes are SERIALISED through one queue: autosave and a drag-drop
 * reorder firing together would otherwise both send version N, and the second
 * would be refused as stale even though nothing else changed the course.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    credentials: 'same-origin',
  })
  if (res.status === 204) return undefined as T
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, (body as { error?: string }).error ?? 'Request failed.')
  return body as T
}

export type VersionedResult = { version: number }

export function createBuilderClient(courseId: string, initialVersion: number, onVersion: (v: number) => void) {
  let version = initialVersion
  let queue: Promise<unknown> = Promise.resolve()
  const base = `/api/coach/courses/${courseId}`

  /** Run one versioned write after every earlier one has settled. */
  function write<T extends VersionedResult>(fn: (expectedVersion: number) => Promise<T>): Promise<T> {
    const run = queue.then(async () => {
      const result = await fn(version)
      version = result.version
      onVersion(version)
      return result
    })
    // Keep the chain alive after a failure; the caller still sees the rejection.
    queue = run.catch(() => undefined)
    return run
  }

  const json = (body: unknown) => JSON.stringify(body)

  return {
    get version() {
      return version
    },
    /** After a reload from the server, adopt its version. */
    setVersion(v: number) {
      version = v
    },
    load: () => request<{ course: any; readiness: any[]; lockedReason: string | null }>(base),
    updateCourse: (patch: Record<string, unknown>) =>
      write((v) => request<VersionedResult>(base, { method: 'PATCH', body: json({ ...patch, expectedVersion: v }) })),
    deleteCourse: () => request<void>(base, { method: 'DELETE' }),

    createSection: (title: string) =>
      write((v) => request<VersionedResult & { section: any }>(`${base}/sections`, { method: 'POST', body: json({ title, expectedVersion: v }) })),
    updateSection: (id: string, patch: Record<string, unknown>) =>
      write((v) => request<VersionedResult>(`${base}/sections/${id}`, { method: 'PATCH', body: json({ ...patch, expectedVersion: v }) })),
    deleteSection: (id: string) =>
      write((v) => request<VersionedResult>(`${base}/sections/${id}?v=${v}`, { method: 'DELETE' })),

    createLesson: (sectionId: string, title: string, lessonType = 'STANDARD') =>
      write((v) =>
        request<VersionedResult & { lesson: any }>(`${base}/lessons`, {
          method: 'POST',
          body: json({ sectionId, title, lessonType, expectedVersion: v }),
        })
      ),
    updateLesson: (id: string, patch: Record<string, unknown>) =>
      write((v) => request<VersionedResult>(`${base}/lessons/${id}`, { method: 'PATCH', body: json({ ...patch, expectedVersion: v }) })),
    deleteLesson: (id: string) =>
      write((v) => request<VersionedResult>(`${base}/lessons/${id}?v=${v}`, { method: 'DELETE' })),

    createActivity: (lessonId: string, type: string) =>
      write((v) =>
        request<VersionedResult & { activity: any }>(`${base}/activities`, {
          method: 'POST',
          body: json({ lessonId, type, expectedVersion: v }),
        })
      ),
    updateActivity: (id: string, patch: { title?: string; content?: unknown }) =>
      write((v) =>
        request<VersionedResult & { activity: any }>(`${base}/activities/${id}`, {
          method: 'PATCH',
          body: json({ ...patch, expectedVersion: v }),
        })
      ),
    deleteActivity: (id: string) =>
      write((v) => request<VersionedResult>(`${base}/activities/${id}?v=${v}`, { method: 'DELETE' })),

    reorder: (body: Record<string, unknown>) =>
      write((v) => request<VersionedResult>(`${base}/reorder`, { method: 'POST', body: json({ ...body, expectedVersion: v }) })),
    move: (body: Record<string, unknown>) =>
      write((v) => request<VersionedResult>(`${base}/move`, { method: 'POST', body: json({ ...body, expectedVersion: v }) })),
    publishing: (action: 'submit' | 'withdraw' | 'startEditing' | 'unpublish' | 'archive' | 'restore') =>
      request<{ status: string }>(`${base}/publishing`, { method: 'POST', body: json({ action }) }),
    aiActivity: (lessonId: string, type: string) =>
      write((v) =>
        request<VersionedResult & { activity: any }>(`${base}/ai/activity`, {
          method: 'POST',
          body: json({ lessonId, type, expectedVersion: v }),
        })
      ),
    aiRewrite: (text: string, style: string) =>
      request<{ text: string }>(`${base}/ai/rewrite`, { method: 'POST', body: json({ text, style }) }),
    aiReview: () => request<{ jobId: string }>(`${base}/ai/review`, { method: 'POST' }),
    aiJobs: () => request<{ build: AiJob | null; review: AiJob | null }>(`${base}/ai/jobs`),
    cancelJob: (jobId: string) => request<{ job: AiJob }>(`/api/coach/ai-jobs/${jobId}`, { method: 'DELETE' }),
    duplicate: (level: 'section' | 'lesson' | 'activity', id: string) =>
      write((v) =>
        request<VersionedResult & { id: string }>(`${base}/duplicate`, {
          method: 'POST',
          body: json({ level, id, expectedVersion: v }),
        })
      ),
  }
}

export type BuilderClient = ReturnType<typeof createBuilderClient>

export type AiJob = {
  id: string
  kind: 'BUILD_COURSE' | 'REVIEW'
  status: 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED'
  progress: number
  total: number
  result: any
  error: string | null
  createdAt: string
  finishedAt: string | null
}

export async function aiOutlineRequest(input: { prompt: string; audience?: string; sectionCount: number; lessonsPerSection: number }) {
  return request<{ outline: any }>('/api/coach/courses/ai/outline', { method: 'POST', body: JSON.stringify(input) })
}

export async function aiBuildRequest(input: { outline: unknown; activityTypes: string[]; wordsPerLesson: number; audience?: string }) {
  return request<{ courseId: string; jobId: string }>('/api/coach/courses/ai/build', { method: 'POST', body: JSON.stringify(input) })
}

export async function createCourseRequest(input: { title: string; subtitle?: string; audience?: string }) {
  return request<{ course: { id: string } }>('/api/coach/courses', { method: 'POST', body: JSON.stringify(input) })
}

export async function importCourseRequest(fileText: string) {
  const res = await fetch('/api/coach/courses/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: fileText,
    credentials: 'same-origin',
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, (body as { error?: string }).error ?? 'Import failed.')
  return body as { courseId: string; version: number }
}

// ---------------------------------------------------------------------------
// Uploads
// ---------------------------------------------------------------------------

export type UploadPurpose = 'course-image' | 'course-video' | 'course-file'

/**
 * Upload a file straight to storage: presign, PUT with progress, confirm.
 * Resolves to the MediaObject id to store in content.
 */
export async function uploadMedia(
  file: File,
  purpose: UploadPurpose,
  scopeId: string,
  onProgress?: (fraction: number) => void
): Promise<string> {
  const start = await request<{ mediaId: string; uploadUrl: string; headers: Record<string, string> }>(
    '/api/media/uploads',
    {
      method: 'POST',
      body: JSON.stringify({
        purpose,
        scopeId,
        contentType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        originalName: file.name,
      }),
    }
  )

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', start.uploadUrl)
    for (const [k, v] of Object.entries(start.headers)) xhr.setRequestHeader(k, v)
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total)
    }
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new ApiError(xhr.status, 'Upload failed.')))
    xhr.onerror = () => reject(new ApiError(0, 'Upload failed. Check your connection and try again.'))
    xhr.send(file)
  })

  await request(`/api/media/uploads/${start.mediaId}/complete`, { method: 'POST' })
  onProgress?.(1)
  return start.mediaId
}

export function mediaUrl(mediaId: string): string {
  return `/api/media/objects/${mediaId}`
}
