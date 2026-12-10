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
