# step 1: build sveltekit app
ARG NODE_VERSION
FROM node:${NODE_VERSION}-bookworm AS builder
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN PNPM_VERSION="$(node -p 'require("./package.json").devEngines.packageManager.version')" \
    && cd /usr/local && npm install --global "pnpm@$PNPM_VERSION"
COPY . .
RUN pnpm install --frozen-lockfile

ARG ORIGIN=http://localhost:3000
ARG PUBLIC_APP_NAMESPACE=zentara

ENV NODE_ENV=production
ENV ORIGIN=${ORIGIN}
ENV PUBLIC_APP_NAMESPACE=${PUBLIC_APP_NAMESPACE}
ENV BODY_SIZE_LIMIT=1000000
RUN pnpm prisma:generate
RUN pnpm build
RUN pnpm prune --prod

# step 2: copy sveltekit build output to a new image
FROM node:${NODE_VERSION}-bookworm-slim
WORKDIR /app
COPY --from=builder /app/build build/
COPY --from=builder /app/static static/
COPY --from=builder /app/generated/prisma generated/prisma/
COPY --from=builder /app/prisma.config.ts prisma.config.ts
COPY --from=builder /app/prisma prisma/
COPY --from=builder /app/node_modules node_modules/
COPY --from=builder /app/package.json package.json

ARG ORIGIN=http://localhost:3000

# step 3: start the server
EXPOSE 3000
ENV NODE_ENV=production
ENV ORIGIN=${ORIGIN}
ENV BODY_SIZE_LIMIT=1000000
ENV DATABASE_URL=file:./data/db.sqlite

VOLUME /app/data
EXPOSE 3000

CMD [ "sh", "-c", "node node_modules/prisma/build/index.js migrate deploy && node build" ]
