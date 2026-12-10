# Build status

Last updated 2026-12-10. Only items marked **done** were actually run.

| Feature | Spec section | Status | Paths | Notes |
| --- | --- | --- | --- | --- |
| Monorepo, tsconfig, env, compose | Prompt 1 | done | `package.json`, `pnpm-workspace.yaml`, `.env.example` | No Redis: Postgres-only queue |
| RBAC permission matrix | Permission matrix | done (134 tests) | `packages/domain/src/rbac.ts` | Admin cannot sign for client/author |
| Auth.js credentials (+Google if configured) | Prompt 1 | done (typechecked) | `apps/web/auth.ts`, `middleware.ts` | Client cannot open /studio (middleware) |
| i18n bn/en, Hind Siliguri self-hosted | Prompt 1 | done | `apps/web/messages`, `i18n/` | |
| State machines: job, task, publication, invoice, proposal, proof, order | Status machines | done (842 tests: every allowed + forbidden edge) | `packages/domain/src/state` | |
| transition() with DB tx + audit_log + outbox | Prompt 2 | done (e2e) | `packages/db/src/transition.ts` | |
| Prisma schema (all spec tables + queue_jobs, outbox, notifications, rate cards) | Database schema | done | `packages/db/prisma/schema.prisma` | pgvector column pending (extension not installed locally) |
| Seed (idempotent, runs twice) | Prompt 2 | done | `packages/db/prisma/seed.ts` | 12 users, password `password123` |
| Postgres job queue + worker loop, retries, cron | Architecture | done (booted, drained outbox) | `packages/db/src/queue.ts`, `apps/worker` | |
| AI package: registry, runAgent, Zod repair retry, cost, budget | Prompt 3 / AI layer | done | `packages/ai` | Mock provider without `OPENROUTER_API_KEY` |
| Stage 1 brief, clarify, quote, e-accept | Stage 1 | done (`pnpm --filter @ams/web e2e:stage1`) | `apps/web/lib/services.ts`, `components/JobDetail.tsx` | Quote PDF and attachments upload: missing |
| Stage 2 tasks/slots, deterministic recommendations, assign/accept, milestones, 24h auto-accept | Stage 2 | partial | services + worker cron | Capacity board, kanban per job, notifications email: missing |
| Task loop 2a (submit/verify/rate) | 2a | partial | domain machine + rating calc + reminders cron | UI + submission tables wiring: missing |
| Pricing, royalty, ISBN, rating, back-scheduling | domain | done (tests) | `packages/domain/src` | Royalty rules are open questions |
| QR redirect + scan log (hashed IP) | QR | done (typechecked) | `apps/web/app/q/[code]/route.ts` | QR image export: missing |
| Stages 3-5, channels, payments, Publishers proposal/proof/orders | Prompts 5-10 | missing | | Next sessions |

## How to run

```
pnpm install
pnpm db:push && pnpm db:seed && pnpm --filter @ams/ai seed:prompts
pnpm dev            # web :3000 + worker
pnpm test           # domain + ai unit tests
pnpm --filter @ams/web e2e:stage1
```
