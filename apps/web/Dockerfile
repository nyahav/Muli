# The bot and the list pages. Build from the repo root: docker build -f apps/web/Dockerfile .
# The build runs on this computer's own chip even for an ARM server: its output is only JavaScript.
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /src
ENV NEXT_TELEMETRY_DISABLED=1 MULI_STANDALONE=1
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
RUN npm ci --no-audit --no-fund
COPY apps/web apps/web
COPY packages/core packages/core
RUN npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build /src/apps/web/.next/standalone ./
COPY --from=build /src/apps/web/.next/static apps/web/.next/static
COPY --from=build /src/apps/web/public apps/web/public
COPY package.json ./
COPY scripts/migrate.ts scripts/
COPY db/migrations db/migrations
USER node
CMD ["node", "apps/web/server.js"]
