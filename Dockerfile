# syntax=docker/dockerfile:1

# ---- Dependencies -----------------------------------------------------------
# Debian (glibc) instead of Alpine: better-sqlite3 ships prebuilt binaries for
# it. Build tools are only a fallback in case a prebuilt binary is missing.
FROM node:24-bookworm-slim AS deps
WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci

# ---- Build ------------------------------------------------------------------
FROM node:24-bookworm-slim AS builder
WORKDIR /app
# NEXT_STANDALONE=1 switches next.config.ts to standalone output.
ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_STANDALONE=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# ---- Runtime ----------------------------------------------------------------
FROM node:24-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    DATABASE_PATH=/app/data/documind.db \
    UPLOAD_DIR=/app/data/uploads

# The standalone output contains server.js and the traced node_modules only.
# Static assets are not included by Next.js and must be copied next to it.
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public

# Database and uploads live in a volume. Creating the directory here makes a
# new named volume inherit the non-root owner.
RUN mkdir -p /app/data && chown node:node /app/data
VOLUME ["/app/data"]

# Never run as root.
USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "server.js"]
