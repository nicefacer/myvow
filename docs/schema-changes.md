# Changing the database schema

Every schema change needs a migration file. Not because it is tidy, but because
this codebase handles protected health information, and a table with no
migration has no auditable record of when its columns appeared or who changed
them.

## The rule

Never run `prisma db push` against a database anyone else uses. `npm run
db:push` refuses outright; the escape hatch, `db:push:unsafe`, is for a
throwaway local database and nothing else.

## The normal path

```bash
# 1. edit prisma/schema.prisma
npm run db:migrate      # prisma migrate dev, in an interactive terminal
npm run db:check        # confirm migrations still rebuild the schema
```

## When `migrate dev` will not run

`prisma migrate dev` refuses to run non-interactively, which includes most
agent and CI sessions. The equivalent, in four steps:

```bash
# 1. edit prisma/schema.prisma, then create a scratch shadow database
npx prisma db execute --url "$ADMIN_URL" --stdin <<< 'DROP DATABASE IF EXISTS myvow_shadow;'
npx prisma db execute --url "$ADMIN_URL" --stdin <<< 'CREATE DATABASE myvow_shadow;'

# 2. generate the SQL
npx prisma migrate diff \
  --from-migrations prisma/migrations \
  --to-schema-datamodel prisma/schema.prisma \
  --shadow-database-url "$SHADOW_URL" \
  --script > prisma/migrations/<timestamp>_<name>/migration.sql

# 3. hand-edit: add triggers, CHECK constraints, guards, and a comment saying
#    why the change exists

# 4. apply
npx prisma migrate deploy
npm run db:check
```

`$ADMIN_URL` is `DATABASE_URL` with the database name replaced by `postgres`;
`$SHADOW_URL` is the same with `myvow_shadow`.

Two gotchas:

- `npx prisma generate` fails with `EPERM` on Windows while the dev server is
  running, because it holds `query_engine-windows.dll.node`. Stop the server,
  generate, restart.
- Raw SQL — triggers, `CHECK` constraints, partial indexes — is invisible to
  `schema.prisma`, so `migrate diff` will not regenerate it. It has to be
  written by hand into the migration file and will not show up as drift if you
  forget. `db:check` cannot catch that; review can.

## When a table already exists but has no migration

Do not write a migration that recreates it — a fresh database would then run
both. Instead, write a catch-up migration and register it as already applied on
databases that have the table:

```bash
npx prisma migrate resolve --applied <migration_name>
```

`20260830000000_baseline_db_push_tables` and
`20260831150000_align_db_push_drift` are worked examples.

Watch the ordering. If a later migration alters the table, the catch-up
migration must create it *without* the columns that later migration adds, or
the replay fails on a duplicate column. `covenant_case_profiles` is created in
the baseline without `subjectId`, `consentAcknowledgedAt` or
`originContextClass` for exactly this reason.

## How this went wrong once

Thirty tables, three enum values and eight columns reached the database through
`db push` and were never captured in a migration. `prisma migrate dev` stopped
working for everyone, because rebuilding the shadow database died on the first
`ALTER` against a `covenant_case_profiles` that no migration created. The schema
could not be rebuilt for staging or disaster recovery. And `safety_events` and
`covenant_case_profiles` — the tables holding crisis messages and case profiles
— had no schema-change history at all.

Nothing caught it, because nothing was looking. `npm run db:check` is what
looks now, and CI runs it on every pull request.
