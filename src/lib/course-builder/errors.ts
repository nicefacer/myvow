/**
 * The course builder's domain error: a message fit to show the coach, and the
 * HTTP status a route should answer with.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
export class CourseBuilderError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'CourseBuilderError'
    this.status = status
  }
}
