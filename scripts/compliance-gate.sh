#!/usr/bin/env bash
#
# Repository policy checks for the pipeline's compliance gate. Each one is a
# rule this codebase already follows; this makes breaking it fail the build
# instead of relying on review. Licences and the SBOM run as their own steps.
set -euo pipefail
fail=0
bad() { echo "::error::$*"; fail=1; }

# 1. No environment files, keys or certificates tracked in git.
tracked=$(git ls-files | grep -Ei '(^|/)\.env($|\.)|\.pem$|\.key$|\.p12$|\.pfx$|id_rsa|id_ed25519' || true)
[ -z "$tracked" ] || bad "secret-bearing files are tracked: $tracked"

# 2. Planning drafts stay out of public/ (they are served admin-only).
[ -z "$(git ls-files public | grep -E '\.md$' || true)" ] || bad "markdown under public/ is world-readable"

# 3. Money paths and the release machinery keep a code owner.
for path in /src/lib/money/ /src/app/api/webhooks/stripe/ /prisma/schema.prisma /.github/workflows/ /deploy/release/ /Dockerfile; do
  grep -qF "$path" .github/CODEOWNERS || bad "CODEOWNERS does not cover $path"
done

# 4. Schema changes go through migrations, never `db push` (docs/schema-changes.md).
grep -q '"db:push": "node scripts/no-db-push.js"' package.json || bad "db:push guard removed from package.json"

# 5. Training crawlers stay disallowed (Site Terms, section 4).
for bot in GPTBot CCBot Google-Extended ClaudeBot; do
  grep -q "'$bot'" src/app/robots.ts || bad "robots.ts no longer disallows $bot"
done

# 6. No card numbers or SSNs pasted into source or fixtures.
if git grep -nE '\b4[0-9]{3}([ -]?[0-9]{4}){3}\b|\b[0-9]{3}-[0-9]{2}-[0-9]{4}\b' -- 'src/*' 'prisma/*' \
   ':!*.test.*' ':!**/migrations/**' | grep -v '4242[ -]\?4242' ; then
  bad "possible card number or SSN in source (Stripe test card 4242... is allowed)"
fi

[ "$fail" -eq 0 ] && echo "repository policy: all checks passed"
exit "$fail"
