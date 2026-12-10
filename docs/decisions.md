# Decisions

| Date | Decision | Why |
| --- | --- | --- |
| 2026-12-10 | Repo root is `aistudio/` (existing git repo `AI_Studio`) instead of `ai-media-studio/` | Repo already existed |
| 2026-12-10 | Money math in domain uses integer paisa (bigint) helpers; DB stores `Decimal(14,2)` | No floats for money, no extra dependency in domain |
| 2026-12-10 | Transition engine is pure (definitions + guards) with a thin Prisma runner in `packages/db` | Testable without a database |
| 2026-12-10 | Task status machine adds `declined` edge from `assigned` back to `client_requested`-like pool via `unassigned` event handled by Producer | Spec says decline returns to Producer |
| 2026-12-10 | Local dev can use a native PostgreSQL + Redis instead of docker-compose | Docker not installed on dev machine |
