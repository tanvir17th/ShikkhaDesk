# syntax=docker/dockerfile:1.7
# ShikkhaDesk API + BullMQ worker. Build from the REPO ROOT (monorepo context):
#   docker build -f apps/api/Dockerfile -t shikkhadesk-api .
# One image, three roles (see docker-entrypoint.sh):
#   api      HTTP server (+ in-process workers unless JOBS_WORKER_ENABLED=false)
#   worker   BullMQ workers only, no HTTP
#   release  roles → prisma migrate deploy → grant check → optional demo seed

ARG NODE_VERSION=24
ARG PNPM_VERSION=12.23.0
ARG PLAYWRIGHT_VERSION=1.65.1

# ── base ─────────────────────────────────────────────────────────────────────────
FROM node:${NODE_VERSION}-bookworm-slim AS base
ARG PNPM_VERSION
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN npm install -g pnpm@${PNPM_VERSION} && pnpm --version
WORKDIR /app

# ── build ────────────────────────────────────────────────────────────────────────
FROM base AS build
# argon2 may compile from source when no prebuilt binary matches.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
# Manifests first: the dependency layer is cached until a package.json or the lockfile changes.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/e2e/package.json apps/e2e/
COPY packages/shared/package.json packages/shared/
COPY packages/locale/package.json packages/locale/
COPY packages/ui-tokens/package.json packages/ui-tokens/
# (No BuildKit cache mount: Railway requires platform-specific cache ids; layer caching suffices.)
RUN pnpm install --frozen-lockfile --filter "@shikkhadesk/api..."
COPY packages/shared packages/shared
COPY apps/api apps/api
# shared → dist; api → prisma generate + nest build
RUN pnpm --filter @shikkhadesk/shared build && pnpm --filter @shikkhadesk/api build

# ── runtime ──────────────────────────────────────────────────────────────────────
FROM base AS runtime
ARG PLAYWRIGHT_VERSION
ENV NODE_ENV=production \
    PORT=4000 \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
# Headless Chromium (+ system libraries) for server-side PDFs, pinned to playwright-core's version.
RUN npx -y playwright-core@${PLAYWRIGHT_VERSION} install --with-deps --only-shell chromium \
    && apt-get update && apt-get install -y --no-install-recommends tini \
    && rm -rf /var/lib/apt/lists/* /root/.npm
# The workspace keeps its dev tooling (prisma CLI for migrations, tsx for the demo seed).
COPY --from=build --chown=node:node /app /app
COPY --chown=node:node apps/api/docker-entrypoint.sh /app/apps/api/docker-entrypoint.sh
RUN chmod +x /app/apps/api/docker-entrypoint.sh
WORKDIR /app/apps/api
USER node
EXPOSE 4000
# (Health checks are for the HTTP role; platforms like Railway use their own per-service check.)
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "-s", "--", "/app/apps/api/docker-entrypoint.sh"]
# No CMD: the mode is SERVICE_ROLE (api | worker | release) unless a command is given.
