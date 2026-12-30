# syntax=docker/dockerfile:1
FROM node:26.12.1-trixie-slim@sha256:94816674c62774da0d099a947bf4613b9e1972a2733abd0d0cd80e795f8411d0 AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./

# Both sets of packages stay as they are until the lock file changes, so most releases reuse them.
FROM base AS packages
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
FROM base AS live-packages
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --no-audit --no-fund

FROM packages AS build
COPY . .
# The types are checked by the test run of the same commit. The cache lets the compiler redo only what changed.
RUN --mount=type=cache,target=/app/.next/cache CRM_TYPES_CHECKED=1 npm run build

FROM base AS app
ENV NODE_ENV=production
COPY --from=live-packages /app/node_modules ./node_modules
COPY . .
COPY --from=build /app/.next ./.next
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0", "--port", "3000"]

# The keeper needs the database's own dump tools, so it starts from that image.
FROM rclone/rclone@sha256:62dae32d3bf7a5d665b6bdb184ae8a154f94a4ef3481de0172d9f25768166134 AS rclone
FROM postgres:18.7@sha256:5bf055c7e002b432aea71501b03b09c53097f68e4456a87529efb48637fae579 AS keeper
WORKDIR /app
ENV NODE_ENV=production
COPY --from=rclone /usr/local/bin/rclone /usr/local/bin/rclone
COPY --from=base /usr/local/bin/node /usr/local/bin/node
# Node links to this library, which the database image does not carry.
COPY --from=base /usr/lib/*/libatomic.so.1* /usr/local/lib/
# The message server's database is version 16, and a newer dump tool writes what version 16 cannot read back.
RUN ldconfig && node --version \
  && apt-get update && apt-get install -y --no-install-recommends postgresql-client-16 && rm -rf /var/lib/apt/lists/*
RUN mkdir /work /backups && chown postgres:postgres /work /backups
COPY --from=live-packages /app/node_modules ./node_modules
COPY --from=app /app/package.json /app/THIRD_PARTY_* ./
COPY src ./src
COPY scripts ./scripts
COPY migrations ./migrations
USER postgres
ENTRYPOINT []
CMD ["node", "scripts/keeper.mjs"]
