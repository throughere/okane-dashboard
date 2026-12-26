FROM node:22-slim AS build
COPY --from=oven/bun:1.3 /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN POSTGRES_DATABASE_URL=postgres://build:build@localhost/build \
    BETTER_AUTH_SECRET=build-placeholder-secret-0000000000000000 \
    BETTER_AUTH_URL=http://build.invalid \
    bun run build

FROM oven/bun:1.3
WORKDIR /app
ENV NODE_ENV=production \
    BODY_SIZE_LIMIT=10M \
    PORT=3000 \
    ADDRESS_HEADER=X-Forwarded-For \
    XFF_DEPTH=1
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/build ./build
COPY package.json drizzle.config.ts tsconfig.json ./
COPY .drizzle ./.drizzle
USER bun
EXPOSE 3000
CMD ["sh", "-c", "bun run db:migrate && exec bun build/index.js"]
