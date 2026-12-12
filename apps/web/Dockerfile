FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@9.15.4 --activate
WORKDIR /repo

FROM base AS deps
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter web...

FROM deps AS build
COPY packages/shared packages/shared
COPY apps/web apps/web
# Rewrites are resolved when the standalone server is built, so the API URL is a build argument.
ARG API_INTERNAL_URL=http://api:4000
ENV NEXT_TELEMETRY_DISABLED=1 NEXT_STANDALONE=1 API_INTERNAL_URL=$API_INTERNAL_URL
RUN pnpm --filter web build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static ./apps/web/.next/static
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
