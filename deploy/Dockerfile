# syntax=docker/dockerfile:1
FROM node:26.12.1-trixie-slim@sha256:94816674c62774da0d099a947bf4613b9e1972a2733abd0d0cd80e795f8411d0 AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev --no-audit --no-fund && rm -rf .next/cache

FROM node:26.12.1-trixie-slim@sha256:94816674c62774da0d099a947bf4613b9e1972a2733abd0d0cd80e795f8411d0 AS app
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app /app
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0", "--port", "3000"]

# The keeper needs the database's own dump tools, so it starts from that image.
FROM rclone/rclone@sha256:62dae32d3bf7a5d665b6bdb184ae8a154f94a4ef3481de0172d9f25768166134 AS rclone
FROM postgres:18.7@sha256:5bf055c7e002b432aea71501b03b09c53097f68e4456a87529efb48637fae579 AS keeper
WORKDIR /app
ENV NODE_ENV=production
COPY --from=rclone /usr/local/bin/rclone /usr/local/bin/rclone
COPY --from=build /usr/local/bin/node /usr/local/bin/node
# Node links to this library, which the database image does not carry.
COPY --from=build /usr/lib/*/libatomic.so.1* /usr/local/lib/
# The message server's database is version 16, and a newer dump tool writes what version 16 cannot read back.
RUN ldconfig && node --version \
  && apt-get update && apt-get install -y --no-install-recommends postgresql-client-16 && rm -rf /var/lib/apt/lists/*
COPY --from=build /app/package.json /app/THIRD_PARTY_* ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/src ./src
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/migrations ./migrations
RUN mkdir /work /backups && chown postgres:postgres /work /backups
USER postgres
ENTRYPOINT []
CMD ["node", "scripts/keeper.mjs"]
