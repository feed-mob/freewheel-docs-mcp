# syntax=docker/dockerfile:1.7

# ---- build stage ----
FROM node:24-slim AS build
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ---- runtime stage ----
FROM node:24-slim AS runtime
WORKDIR /app

# curl is required by Coolify's HTTP health check (node:24-slim has no curl)
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/dist ./dist
# Pre-built FTS5 database lives in the image; do NOT mount /app/data/db as a volume.
COPY data/db/docs.sqlite /app/data/db/docs.sqlite

EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3000/health || exit 1

CMD ["node", "--experimental-sqlite", "dist/http.js"]
