# Build status

Last updated 2026-12-13. Only items marked **done** were actually run.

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
| Stage 1 brief, clarify, quote, e-accept | Stage 1 | done (`pnpm --filter @ams/web e2e:stage1`) | `apps/web/lib/services.ts`, `components/JobDetail.tsx` | Quote print/PDF page done (`/quotes/[id]/print`); attachments: done (e2e:links), on job page, stored in briefs.references, staff download, audited |
| Stage 2 tasks/slots, deterministic recommendations, assign/accept, milestones, 24h auto-accept, verify reminders 24h/48h escalation, monthly performance report | Stage 2 | done (domain tests + real-DB run) | services + worker cron | Kanban + capacity board (`/studio/tasks`); `/studio/performance` (tasks done, on-time %, manager/client rating, rework rate, hours; Dhaka month; managers see all, staff see own; print/PDF); reminders re-fire after resubmission |
| Task loop 2a (submit/verify/rate) | 2a | done (`pnpm --filter @ams/web e2e:tasks`) | `apps/web/lib/tasks.ts`, JobDetail task panel | Start, submit (report/hours/links/files), manager verifies with 1-5 rating, rework, reject, close; user rating recomputed |
| File upload to host server disk | - | done (e2e) | `apps/web/lib/storage.ts`, `/api/v1/files/[...key]` | `UPLOAD_DIR`, `UPLOAD_MAX_MB` |
| In-app notifications (no email) | - | done (e2e) | `lib/notify.ts`, bell in header, `/notifications`, worker events | slot assigned, submit, rework, verify, reject, overdue verify |
| Admin settings: server status | - | done (e2e calls serverStatus) | `/admin/server`, `lib/server-status.ts` | CPU, RAM, disk, uploads, DB size, queue/worker |
| Admin settings: Social integrations | - | done (unit + e2e:social) | `/admin/integrations`, `lib/integrations.ts`, `packages/channels/src/settings.ts`, migration `0004_integration_settings` | Meta/Google/TikTok app keys, APP_URL, TikTok audit flag entered in UI, encrypted, live in 30s; redirect URIs, scopes, setup steps, credential test buttons; public `/privacy` + `/terms` for app review |
| Pricing, royalty, ISBN, rating, back-scheduling | domain | done (tests) | `packages/domain/src` | Royalty rules are open questions |
| QR redirect + scan log (hashed IP) | QR | done (typechecked) | `apps/web/app/q/[code]/route.ts` | QR image export: done, `/api/v1/qr/[code]?format=png|svg&size=` (staff, own org) |
| Admin panel: users, roles, clients, rate card, audit log | Admin | done (typechecked) | `apps/web/app/[locale]/admin` | ARGG Publishers + author portal removed (out of scope) |
| Demo seed (25 rows) | - | done | `packages/db/prisma/seed-demo.ts` | |
| VPS deploy (pm2) | - | done | `ecosystem.config.cjs`, `scripts/` | |
| Business module: services, orders, income, expenses, P&L, employee claims | Business | done (typechecked) | `apps/web/app/[locale]/business`, migration `0002_business` | |
| ElevenLabs voice studio (TTS + STT) | AI production | done (typechecked) | `packages/ai/src/elevenlabs.ts`, `/studio/voice`, `/api/v1/voice` | Needs `ELEVENLABS_API_KEY` |
| Feature roadmap | - | done | `docs/features-roadmap.md` | Build order source |
| Social core: accounts, calendar, composer, approval, auto-publish, analytics | Roadmap step 2 | done (`pnpm --filter @ams/web e2e:social`, test channel) | `packages/channels`, `packages/domain/src/social.ts`, `apps/web/lib/social.ts`, `/studio/social` (calendar, new, [id], accounts, analytics), `/portal/social`, `apps/worker/src/social.ts`, migration `0003_social` | FB/IG/YouTube/TikTok code paths are written but untested live: needs Meta/Google/TikTok app approval + env keys. TikTok posts private until `TIKTOK_AUDITED=1` |
| Stages 4-5, payments | Prompts 5-10 | missing | | See roadmap build order |
| AI production (roadmap step 3) | Stage 3 production | done (`pnpm --filter @ams/web e2e:production` in AI_MOCK demo mode with real ffmpeg, `packages/media` tests, domain tests) | `packages/domain/src/production.ts`, `packages/media` (ffmpeg-static, Noto Sans Bengali), `packages/ai/src/fal.ts`, `apps/web/lib/production.ts`, `/studio/jobs/[id]/production`, `/admin/prompts`, `/api/v1/scripts/[versionId]/captions`, `apps/worker/src/production.ts`, migration `0006_production` | Script blocks with immutable versions, diff, timing + forbidden-word warnings, AI draft/translate (OpenRouter), approve gate; renders on own worker lane: resize 9:16/1:1/4:5/16:9 (blur/pad/crop), Bangla caption burn-in (libass complex shaping), ElevenLabs TTS from script, voice-over mux, fal.ai images. Outputs are new asset versions that go through review. Keys editable in Admin > Settings. Live OpenRouter/ElevenLabs/fal calls untested until keys are entered |
| Review + delivery (roadmap step 2) | Stage 3 review | done (`pnpm --filter @ams/web e2e:review`, domain tests) | `packages/domain/src/review.ts`, `apps/web/lib/review.ts`, `lib/zip.ts`, `components/review/*`, `/studio|portal/jobs/[id]/review[/versionId]`, `/[locale]/d/[token]`, `/api/v1/delivery/...`, migration `0005_review` | Versioned uploads (SHA-256, immutable, locked outside production), QA -> internal -> client rounds that move the job automatically, timecoded comments with pin/draw, replies, resolve, frame step, side-by-side compare, approved bundle hash, expiring zip/download links (hash-only token, revoke, download count). Storage stays on host disk (no S3/R2) |
| Unified inbox + Telegram staff bot + monthly client report (roadmap step 4) | Stage 5 engagement | done (`pnpm --filter @ams/web e2e:inbox` 50 checks, domain + channels tests) | `packages/domain/src/inbox.ts`, `packages/channels/src/inbox.ts`, `apps/web/lib/inbox.ts`, `apps/web/lib/telegram.ts`, `/studio/inbox` (+ `/settings`), `/studio/reports`, `/portal/reports`, `/studio/telegram`, `/api/v1/webhooks/meta`, `/api/v1/webhooks/telegram`, `apps/worker/src/inbox.ts`, migration `0007_inbox` | FB/IG comments + DMs and WhatsApp via signed Meta webhook (queued, idempotent), YouTube comments polled every 10 min; triage (bn/en keywords), SLA, assign, notes, saved replies, AI reply draft (human sends), 24h DM window + length rules, queued send with retry/failure notice. Monthly report drafted on day 1-3 from publications + inbox + jobs, AI summary, AM edits and publishes, client sees it in portal (print/PDF). Telegram: staff link with one-time code, /inbox, /r, notification forwarding opt-in only. Test channel + Simulate lets staff try it before Meta approval. Live Meta/WhatsApp/Telegram untested until keys + app review. WhatsApp/Telegram client notifications and client approvals not built (waiting on owner decision) |

## How to run

```
pnpm install
pnpm db:push && pnpm db:seed && pnpm --filter @ams/ai seed:prompts
pnpm dev            # web :3000 + worker
pnpm test           # domain + ai unit tests
pnpm --filter @ams/web e2e:stage1
pnpm --filter @ams/web e2e:tasks
pnpm --filter @ams/web e2e:social
pnpm --filter @ams/web e2e:review
pnpm --filter @ams/web e2e:production
pnpm --filter @ams/web e2e:inbox
```

- 2026-12-13: UI overhaul deployed (98ef3bf): sidebar nav, DataGrid list pages (search/add/filter/sort/CSV), warm "studio paper" theme with light/dark/system, login redesign. All 6 e2e suites pass.
| Employees (HR profile: code, designation, department, salary, NID, joined date) | Business | done (typechecked) | `apps/web/app/[locale]/business/employees`, `lib/employees.ts`, migration `0008_employees` | Extra columns on users |
| Short links + QR page | QR | done (`pnpm --filter @ams/web e2e:links`) | `/studio/links`, `lib/links.ts`, `/api/v1/qr/[code]` | Create (random/custom code, UTM), scans/clicks/30d counts, PNG/print PNG/SVG download, delete |
| Expenses v2 + payslips | Business | done (`pnpm --filter @ams/web e2e:business` 23 checks) | `lib/expenses.ts`, `components/business/*`, `/business/employees/[id]/payslip`, `/studio/payslip`, migration `0009_expense_receipts` | Receipts (image/PDF, max 5), edit unpaid, status rules (pending->approved/rejected->paid, re-open), reject needs reason, no self-approval, paid entries locked, staff edit/withdraw own pending claim, notifications both ways, pay-all-approved, printable payslip; payroll skips staff who joined after the month; action errors shown as a banner (?err=) instead of the error page |
