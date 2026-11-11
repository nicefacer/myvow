# syntax=docker/dockerfile:1.7
#
# Three targets, all from one build so they share the same dependency tree:
#
#   builder   -- installs and builds. Not shipped.
#   migrator  -- builder plus `prisma migrate deploy` as its command. The deploy
#                script runs it once, before the new app container starts, so a
#                release never serves code against an unmigrated schema.
#   runner    -- the app: Next's standalone output on a slim image, non-root.
#
# This used to install with pnpm against a pnpm-lock.yaml the repository does
# not have, so `pnpm install --frozen-lockfile` failed and no image could be
# built. The lockfile is package-lock.json; npm ci is the matching installer.

ARG NODE_IMAGE=node:22-alpine

# ---------------------------------------------------------------- builder ---
FROM ${NODE_IMAGE} AS builder
WORKDIR /app
RUN apk add --no-cache libc6-compat openssl

COPY package.json package-lock.json ./
COPY prisma ./prisma
# postinstall runs `prisma generate`, so the schema must be present first.
RUN npm ci --no-audit --no-fund

COPY . .

# Public, build-time values. Next inlines NEXT_PUBLIC_* and evaluates the root
# layout's metadata (verification tags) at build time, so they are build args,
# not runtime env. None of these are secrets.
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_APP_URL
ARG GOOGLE_SITE_VERIFICATION
ARG BING_SITE_VERIFICATION
ARG YANDEX_SITE_VERIFICATION
ARG RELEASE_SHA=dev
ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL} \
    NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL} \
    GOOGLE_SITE_VERIFICATION=${GOOGLE_SITE_VERIFICATION} \
    BING_SITE_VERIFICATION=${BING_SITE_VERIFICATION} \
    YANDEX_SITE_VERIFICATION=${YANDEX_SITE_VERIFICATION} \
    RELEASE_SHA=${RELEASE_SHA}

RUN npm run build

# --------------------------------------------------------------- migrator ---
FROM builder AS migrator
ENV NODE_ENV=production
CMD ["npx", "prisma", "migrate", "deploy"]

# ----------------------------------------------------------------- runner ---
FROM ${NODE_IMAGE} AS runner
WORKDIR /app
RUN apk add --no-cache libc6-compat openssl

ARG RELEASE_SHA=dev
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    RELEASE_SHA=${RELEASE_SHA}

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

# The standalone output already carries the traced node_modules it needs,
# including the generated Prisma client and docs/to-do-next (see
# outputFileTracingIncludes in next.config.js). No second install here.
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:3000/api/health', (r) => process.exit(r.statusCode === 200 ? 0 : 1)).on('error', () => process.exit(1))"

USER nextjs
EXPOSE 3000

CMD ["node", "server.js"]
