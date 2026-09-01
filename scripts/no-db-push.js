/**
 * Refuses `npm run db:push`.
 *
 * `prisma db push` writes schema changes straight to the database and creates
 * no migration file. It is faster than `db:migrate` -- no migration name, no
 * shadow database -- so under deadline pressure it wins. It won thirty times
 * here, and the result was a migration history that could not rebuild the
 * schema and a third of the tables, including the ones holding crisis messages
 * and case profiles, with no auditable change history.
 *
 * The escape hatch still exists for throwaway local databases. It just has to
 * be typed on purpose.
 */
console.error(`
  db:push writes schema changes straight to the database and creates NO
  migration file. Thirty tables drifted that way already, which broke
  'prisma migrate dev' for everyone and left safety_events and
  covenant_case_profiles with no schema-change history.

  Use instead:
    npm run db:migrate      create a migration (the normal path)
    npm run db:check        verify migrations still rebuild the schema

  If you genuinely need a direct push to a throwaway local database:
    npm run db:push:unsafe
`)
process.exit(1)
