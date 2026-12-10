# AI Media Studio: project context and rules

You are building "AI Media Studio", a standalone product in its own repo (it integrates with the ARGG platform later through APIs), with a sub-module "ARGG Publishers".
The full spec is in docs/spec.md. It is the source of truth. If the spec is silent, choose the simplest option,
write it down in docs/decisions.md, and continue. Never invent business rules about money, royalties, approvals
or publishing; leave a TODO and list it in docs/open-questions.md instead.

Stack: Next.js 15 App Router + TypeScript (strict), Tailwind, next-intl (bn default, en),
Prisma + PostgreSQL (+pgvector), Postgres-backed job queue (queue_jobs, no Redis) + worker in apps/worker, S3-compatible storage (MinIO locally),
Auth.js, Zod, Vitest + Playwright. pnpm workspaces monorepo (apps/web, apps/worker, packages/db, domain, ai,
channels, payments, ui).

Non-negotiable rules:
1. Every status change goes through packages/domain transition(); UI and API never write status directly.
2. Every mutation writes audit_log (actor, before, after).
3. Every row has org_id; every query is scoped by the session's org_id.
4. AI only drafts. No AI output is published, sent, assigned or invoiced without a human action.
5. All long work (AI, render, publish, metrics, PDF, email/SMS) runs as a queue_jobs job (packages/db/src/queue.ts), never in a request.
6. Money = Prisma Decimal, BDT default, VAT per line. Never use float for money.
7. All UI text through next-intl with bn and en keys; all user-facing AI output in the requested language(s).
8. Mobile-first, accessible (WCAG 2.2 AA), loading/empty/error states on every screen.
9. Write tests for domain logic (state machines, pricing, royalty) before UI.
10. At the end of each task: run typecheck, lint, tests; list what was built, what is stubbed, and next steps.

Build progress is tracked in docs/status.md.
