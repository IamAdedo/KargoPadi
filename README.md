# KargoPadi

White-label China cross-border shopping agent platform. Customers in Nigeria paste links from Taobao / Tmall / 1688, pay in NGN, review QC photos, consolidate parcels and track international shipping. The platform delegates procurement, warehousing, inspection and freight to an upstream China fulfillment partner.

See [prd.md](./prd.md) for the full product requirements.

## Stack

| Layer | Tech |
| :--- | :--- |
| Storefront | Next.js 16 (App Router, Turbopack, Tailwind CSS 4) — `apps/web` |
| API / orchestration | NestJS 12 (ESM, Vitest) — `apps/api` |
| Database | PostgreSQL 16 + Prisma 7 (`apps/api/prisma`) |
| Cache / queues | Redis 7 |
| Shared domain logic | `packages/shared` (enums, order state machine, pricing formulas) |
| Local infra | Docker Compose |

## Layout

```text
apps/
  api/        NestJS backend (Prisma schema, migrations, modules)
  web/        Next.js storefront
packages/
  shared/     Domain enums, order lifecycle, pricing math shared by web + api
docker-compose.yml
pnpm-workspace.yaml
```

## Prerequisites

- Node.js >= 20.9
- pnpm 12+
- Docker (for local Postgres + Redis)

## Getting started

```bash
pnpm install

# start Postgres + Redis (host ports 55432 / 56379 to avoid clashing with other projects)
docker compose up -d --wait

# configure env files
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.local.example apps/web/.env.local

# apply the database schema
pnpm db:migrate

# run both apps
pnpm dev
```

- Storefront: http://localhost:3000
- API: http://localhost:3001/api/v1 (health at `/api/v1/health`)

## Useful scripts

| Command | What it does |
| :--- | :--- |
| `pnpm dev` | Run all apps in watch mode |
| `pnpm dev:web` / `pnpm dev:api` | Run a single app |
| `pnpm build` | Build shared package, API and storefront |
| `pnpm db:migrate` | Create/apply Prisma migrations |
| `pnpm db:generate` | Regenerate the Prisma client |
| `pnpm db:studio` | Open Prisma Studio |
| `pnpm infra:up` / `infra:down` | Start/stop Postgres + Redis |

## Notes

- The Prisma client is generated as TypeScript into `apps/api/src/generated/prisma` and is git-ignored.
- Prisma CLI configuration lives in `apps/api/prisma7.config.ts` and loads `apps/api/.env`.
- If you use the NestJS Observe telemetry, run `npx @nestjs/observe link` inside `apps/api` once.
