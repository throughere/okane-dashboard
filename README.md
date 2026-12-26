# Okane

Personal finance from your bank statements: Monobank, Privatbank, OTP bank, Revolut, Česká spořitelna and Air Bank. Data can be [end-to-end encrypted](docs/encryption.md).

## Run

```sh
cp .env.example .env
bun install
docker compose up -d
bun run db:migrate
bun run dev --port 5174
```

Set the database password and a `BETTER_AUTH_SECRET` of 32+ characters in `.env`. Check with `bun test` and `bun run check`.

## Deploy

A push to `main` builds `salkoua/okane-dashboard:latest` and updates the server. The repository needs the secrets `DOCKERHUB_TOKEN` and `DEPLOY_TOKEN`.

The container needs `POSTGRES_DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` and `ORIGIN` (both the public URL), and a proxy that sends `X-Forwarded-For`.

## Terminal

```sh
bun run okane login --url https://okane.throughere.com
bun run okane --help
```
