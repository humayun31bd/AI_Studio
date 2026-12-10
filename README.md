# AI Media Studio (ARGG)

Brief → Assignment → Script & Production → Review & Approval → Publish/Promote/Perform/Bill, plus the ARGG Publishers sub-module.

- Spec: [`docs/spec.md`](docs/spec.md) · Rules: [`CLAUDE.md`](CLAUDE.md) · Progress: [`docs/status.md`](docs/status.md)
- Stack: Next.js 15, Node worker, PostgreSQL (Prisma). **No Redis**: background jobs live in the `queue_jobs` table.

```
copy .env.example .env   # set DATABASE_URL, AUTH_SECRET, optional OPENROUTER_API_KEY
pnpm install
pnpm db:push && pnpm db:seed && pnpm --filter @ams/ai seed:prompts
pnpm dev
```

Login at http://localhost:3000 with `admin@studio.test` / `password123` (client: `client@sobujfoods.test`, author: `author@argg.test`).
