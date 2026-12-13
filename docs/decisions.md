# Decisions

| Date | Decision | Why |
| --- | --- | --- |
| 2026-12-10 | Repo root is `aistudio/` (existing git repo `AI_Studio`) instead of `ai-media-studio/` | Repo already existed |
| 2026-12-10 | Money math in domain uses integer paisa (bigint) helpers; DB stores `Decimal(14,2)` | No floats for money, no extra dependency in domain |
| 2026-12-10 | Transition engine is pure (definitions + guards) with a thin Prisma runner in `packages/db` | Testable without a database |
| 2026-12-10 | Task status machine adds `declined` edge from `assigned` back to `client_requested`-like pool via `unassigned` event handled by Producer | Spec says decline returns to Producer |
| 2026-12-10 | Local dev can use a native PostgreSQL instead of docker-compose | Docker not installed on dev machine |
| 2026-12-10 | Redis/BullMQ removed (owner request). Jobs live in `queue_jobs`, claimed with `FOR UPDATE SKIP LOCKED`, retries with exponential backoff, cron via dedupe keys | One less service to run; Postgres is enough at this scale |
| 2026-12-10 | Job row is created with the brief (stage=brief) so it has a code from day one; `quote.accepted` moves it to assignment | Spec says accept creates the job; this keeps one entity through all stages |
| 2026-12-13 | Quote PDF is a print-ready page `/[locale]/quotes/[id]/print`; browser "Save as PDF" makes the file. No server-side PDF job yet | Zero dependencies, Bangla fonts render correctly. A queued server PDF (email attachments) comes with invoices |
| 2026-12-13 | Task assignee = user holding an accepted slot on the task. First slot accept moves the task unassigned -> assigned -> accepted. Report To = assignee's manager, else the producer who assigned | Tasks have several slots but the 2a machine has one assignee |
| 2026-12-13 | Capacity board counts estHours (default 4h) of open tasks per slot holder against weeklyHours | Same rule as the assignment recommender |
| 2026-12-13 | Owner: the assignee's manager reviews (verifies) tasks. Producer who assigned is only a fallback when the user has no manager | Owner decision |
| 2026-12-13 | Owner: files are uploaded to the host server disk (`UPLOAD_DIR`, default `./uploads`, max `UPLOAD_MAX_MB`=200), not S3. Downloads go through `/api/v1/files/...` with session + org check, staff only | Owner decision; S3 env kept for later |
| 2026-12-13 | Owner: in-app notifications only (bell + `/notifications`), no email | Owner decision |
| 2026-12-13 | Admin > Settings: Server status shows CPU, RAM, disk, upload folder size, DB size, queue/worker health, auto refresh 30s | Owner request |
| 2026-12-13 | Social posts are a separate SocialPost entity (one per idea) with one Publication per target account; publish/retry is per target, post settles to published / partially_published / failed | One failing network must not block or re-post the others |
| 2026-12-13 | Approval locks content by hash (caption, overrides, media, targets). Editing an approved post needs Reopen and a fresh approval; schedule is refused if the hash changed | Client approves exactly what goes live |
| 2026-12-13 | Media for Instagram/TikTok is served from our host disk via short-lived HMAC-signed public URLs `/api/v1/media/<token>`; YouTube uploads the file directly | Keeps the host-disk storage decision, no S3 |
| 2026-12-13 | Channel tokens are AES-256-GCM encrypted with `TOKEN_ENC_KEY`; 4xx from a network = permanent failure (no retry), 5xx/network = retry up to 5 times with backoff; auth errors mark the account expired | Avoid duplicate posts and bans from blind retries |
| 2026-12-13 | A built-in `test` channel (`#fail`, `#flaky` tags) exercises the full pipeline without network access; admins may paste tokens manually until OAuth apps are approved | Meta/Google/TikTok app review is pending on the owner side |
| 2026-12-13 | Owner: social API keys are entered in Admin > Settings: Social, not only .env. Stored AES-GCM encrypted in `integration_settings`, copied into process.env (DB wins, 30s cache, removal falls back to .env). Only whitelisted keys; `TOKEN_ENC_KEY` itself stays in .env. Audit logs key names only | Owner request; no SSH needed to set up channels |
| 2026-12-13 | Review rounds are per asset version and per stage (qa, internal, client), opened on first visit while the job is in that review stage. When every current version is approved in the stage the job transitions itself (qa.passed / internal.approved or internal.final_approved / client.approved); any changes request sends the job to review.changes_requested | One clear path, no manual job buttons for review |
| 2026-12-13 | New versions only while production.* or review.changes_requested. On internal/client approval job.approved_sha256 = SHA-256 over all current versions (asset id + file hash) | What the client approved is exactly what gets published |
| 2026-12-13 | Review media is served via short-lived signed URLs (/api/v1/media, 6h, range requests) for staff and clients; files stay on the host disk | Video seeking needs ranges; portal users cannot use the staff file route |
| 2026-12-13 | Delivery packs: random 24-byte token, only its SHA-256 stored, 1-90 days, revocable, download counter; zip is streamed (store, UTF-8 names, no ZIP64, max ~4 GB) with no extra dependency | Owner: no S3; Bangla file names must survive |
