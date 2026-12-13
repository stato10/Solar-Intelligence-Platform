# syntax=docker/dockerfile:1
# Production image for the API. Build from the repo root:
#   docker build -f apps/api/Dockerfile -t sip-api .
# Targets: `runtime` (default, the server) and `migrate` (runs
# `prisma migrate deploy` once, then exits).

FROM node:22-bookworm-slim AS base
WORKDIR /app

# Workspace manifests only, so dependency layers are cached across code changes.
FROM base AS manifests
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/types/package.json packages/types/
COPY packages/config/package.json packages/config/

FROM manifests AS build
RUN npm ci --workspace @sip/api --include-workspace-root=false --no-audit --no-fund
COPY apps/api apps/api
RUN npm --workspace @sip/api run prisma:generate \
  && npm --workspace @sip/api run build

# One-shot migration runner (needs the Prisma CLI, a dev dependency).
FROM build AS migrate
ENV NODE_ENV=production \
    NPM_CONFIG_UPDATE_NOTIFIER=false
WORKDIR /app/apps/api
USER node
CMD ["npx", "--no-install", "prisma", "migrate", "deploy"]

FROM manifests AS prod-deps
RUN npm ci --workspace @sip/api --include-workspace-root=false --omit=dev --no-audit --no-fund

FROM base AS runtime
ENV NODE_ENV=production \
    API_PORT=3000
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=prod-deps --chown=node:node /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build --chown=node:node /app/apps/api/node_modules/.prisma ./apps/api/node_modules/.prisma
COPY --from=build --chown=node:node /app/apps/api/dist ./apps/api/dist
COPY --chown=node:node apps/api/package.json ./apps/api/package.json
WORKDIR /app/apps/api
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.API_PORT||3000)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
