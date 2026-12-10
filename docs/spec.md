# AI Media Studio — Implementation Plan & Build Prompts

Dec 10, 2026 · @humayun kabir

AI Media Studio runs every media job through five gated stages — ব্রিফ → বরাদ্দ → স্ক্রিপ্ট ও প্রযোজনা → যাচাই ও অনুমোদন → প্রকাশ, প্রচার, পারফরম্যান্স ও বিল — and hosts ARGG Publishers (catalog, proposal, proof, QR, order, sales) as a sub-module on the same engine. Built on Next.js, Node and PostgreSQL in 12 sequential build prompts (0–11).

## Scope and assumptions

The module turns a client or internal request into a published, promoted and billed media asset, with AI drafting at every stage and a human gate before anything goes public or gets invoiced.

**In scope**

- Media job types: video (long-form, Shorts/Reels), social post/carousel, article/blog, podcast/audio, ad creative, book trailer and book promo kit.
- Five stages with hard gates: a job cannot enter the next stage until the current stage's exit checklist passes.
- AI assist (draft, not decide): brief clarifier, assignment recommender, script writer, voice/visual generation, QA checker, caption/hashtag writer, performance summariser.
- ARGG Publishers sub-module: book catalog, publishing proposals, proof rounds, QR codes, orders and sales — reusing the same review, approval, asset and billing engine.
- Bilingual UI and content: বাংলা and English on every screen and every AI output.

**Out of scope for v1**

- Full general ledger. Billing produces invoices and payment records and posts a summary voucher to the existing accounting module.
- Paid-ad buying. v1 tracks promotion spend entered manually or imported; ad-platform write access comes later.

**Assumptions**

| Item | Assumption |
| --- | --- |
| Stack | Next.js 15 (App Router, TypeScript), Node API inside Next route handlers + a separate worker, PostgreSQL 16 with Prisma |
| Hosting | Single VPS or Hostinger VPS + object storage (S3-compatible) for media files |
| Queue | BullMQ on Redis for AI jobs, rendering, publishing and metric pulls |
| AI | OpenRouter for LLM and images, ElevenLabs + Azure bn-BD for voice, fal.ai for video — all behind adapters |
| Auth | Auth.js (credentials + Google), RBAC in our own tables |
| Currency / tax | BDT, VAT configurable per invoice line |
| Tenancy | One organisation with multiple brands/clients; `org_id` on every row so it can become multi-tenant later |

**Roles**

| Role | Does |
| --- | --- |
| Client | Submits brief, approves final, views performance, pays invoice |
| Account Manager | Owns the job, clarifies brief, quotes, talks to client |
| Producer | Assigns team, tracks deadlines and capacity |
| Writer / Scriptwriter | Writes and revises scripts with AI |
| Editor / Designer / Voice | Produces assets |
| Reviewer (QA) | Checks brand, facts, legal, quality |
| Approver | Final internal sign-off |
| Publisher / Social Manager | Schedules and publishes, runs promotion |
| Finance | Invoices, payments, payouts |
| Author (ARGG) | Submits manuscript, reviews proofs, sees royalties |
| Admin | Settings, rates, templates, users |

## Workflow

&#91;embedded content: AI Media Studio workflow · 5 gated stages + ARGG Publishers\]

A job only moves down when its gate passes; review can send it back to production. ARGG Publishers runs on the same engine: an accepted proposal opens a job, proofs use the review rounds, and QR scans and sales feed performance and billing.

## Stage-by-stage spec

Each stage has inputs, screens, AI assist, an exit checklist (the gate), and the events it emits. The job's `stage` and `status` only move through the state machine in the Status section.

### 1. ব্রিফ (Brief)

- **Input:** client portal form, Account Manager entry, email/WhatsApp paste, or a template ("Book launch kit", "Monthly social pack").
- **Fields:** client/brand, job type, objective (awareness / sales / leads / education), audience, language (বাংলা/English/both), channels, deliverables with count and format (e.g. 4 × Reels 9:16, 30–60 s), key message, mandatory items (logo, price, CTA, disclaimer), references and attachments, tone, budget, deadline, approver on client side.
- **AI assist:** *Brief Clarifier* reads the brief, fills missing fields where it can, lists open questions, flags conflicts (e.g. 10 videos, 2 days, low budget), and proposes a deliverable breakdown and effort estimate.
- **Quote:** rate card × deliverables → auto quotation; client accepts in portal (e-sign checkbox + timestamp + IP).
- **Gate:** all required fields set, open questions answered or waived, quote accepted (or internal job flagged no-charge).
- **Events:** `brief.submitted`, `brief.clarified`, `quote.accepted`.

### 2. বরাদ্দ (Assignment)

- **What gets assigned:** each deliverable becomes a **task** with role slots (writer, editor, designer, voice, reviewer, approver).
- **AI assist:** *Assignment Recommender* ranks people per slot by skill tags, language, current load (open task hours), past rating, and due date fit. Producer confirms; AI never auto-assigns.
- **Capacity board:** person × week hours; overload shown in red.
- **Milestones:** script due, first cut due, review due, publish date — back-scheduled from the deadline.
- **Gate:** every required slot filled, milestones set, assignees accepted (or 24 h auto-accept).
- **Events:** `task.assigned`, `task.accepted`, `task.declined` (returns to Producer).

### 2a. Task assignment, completion, verification and rating (কাজ বরাদ্দ → সম্পন্ন → যাচাই → রেটিং)

Any task, inside a job or standalone, follows one loop: assign → accept → work → submit → verify by Report To → rate → close. Nothing counts as done until the Report To person verifies it.

- **Who can assign:**
  - **Client** — from the portal, on their own jobs only, optionally naming a preferred person from those already on that job: adds a task or request ("add Eid version", "change thumbnail"). It lands as *Client requested* and the Account Manager or Producer confirms it, sets the assignee and says whether it is in scope or a billable change order.
  - **Employee** — Account Manager, Producer or any user with `task.assign` can assign to people in their team or below them in the reporting line; anyone can create a self-task.
- **Task fields:** title, description, job/deliverable (optional for standalone), assigned\_by, assignee, **report\_to** (defaults to the assignee's line manager from the user profile; overridable per task), priority, due date, estimated hours, checklist, attachments, billable yes/no.
- **Employee work:** accept/decline → In progress → log time → **Submit for verification** with a work report: what was done, output links/files (asset versions), hours, blockers, checklist ticked. AI can draft the work report from the time logs and uploaded files; the employee edits and submits.
- **Verification by Report To:** sees the submission, checklist and QA report (if media). Decision: **Verified**, **Rework** (with comments; back to In progress, rework counter +1, due date can be reset) or **Reject**. Verification is required before the task can close or the job can pass its stage gate.
- **Rating:** on Verified, Report To must rate 1–5 on quality, timeliness and communication, plus an optional comment. Client can also rate client-visible tasks 1–5 after delivery. Assignee can see ratings, not who in the client team gave them.
- **Score:** rating feeds `users.rating` (weighted rolling average of the last 90 days, client rating 30%, Report To 70%), the Assignment Recommender, and monthly employee performance reports (tasks done, on-time %, average rating, rework rate).
- **Escalation:** submitted but not verified within 24 working hours → reminder to Report To; 48 h → escalate to Report To's own manager.
- **Events:** `task.created`, `task.client_requested`, `task.assigned`, `task.submitted`, `task.verified`, `task.rework`, `task.rated`.

### 3. স্ক্রিপ্ট ও প্রযোজনা (Script & Production)

- **Script editor:** block-based (scene / shot / VO / on-screen text / B-roll note / duration). Version history, comments, side-by-side বাংলা–English.
- **AI assist:** *Script Writer* drafts from the brief + brand kit; *Hook Generator* gives 5 opening lines; *Localiser* produces the other language; *Storyboard* suggests visuals per scene.
- **Script sign-off:** internal (and optional client) approval of the script before production spend.
- **Production:** assets uploaded or generated (TTS voice, AI images, stock, recorded footage). Each asset is versioned and linked to its script block. Render jobs run on the worker (ffmpeg templates for subtitles, logo, end card, aspect ratios).
- **Brand kit:** logo files, colours, fonts, intro/outro, forbidden words — enforced by templates and checked by QA.
- **Time logs:** assignees log hours per task (feeds cost and billing for hourly jobs).
- **Gate:** script approved, all deliverables have a current asset version, assignee marks "Ready for review".
- **Events:** `script.drafted`, `script.approved`, `asset.version_uploaded`, `render.completed`.

### 4. যাচাই ও অনুমোদন (Review & Approval)

- **Review rounds:** Internal QA → Internal Approver → Client. Each round has a checklist and time-coded / pinned comments on video, image and PDF.
- **AI assist:** *QA Checker* runs before the human: spelling (বাংলা + English), brand-word and forbidden-word check, mandatory items present, caption length per platform, claims needing a source, subtitle sync, loudness, aspect ratio and duration vs spec. Output is a scored report; the human decides.
- **Outcomes per round:** Approve, Approve with minor changes, Request changes (back to Stage 3, round counter +1), Reject.
- **Revision limit:** included rounds from the quote (e.g. 2); extra rounds create a billable change-order line.
- **Audit:** every decision stores who, when, version id and checklist snapshot — immutable.
- **Gate:** client approval (or internal approval for internal jobs) on the exact asset version that will be published.
- **Events:** `review.requested`, `review.changes_requested`, `review.approved`, `client.approved`.

### 5. প্রকাশ, প্রচার, পারফরম্যান্স ও বিল (Publish, Promotion, Performance & Billing)

**Publish**

- Channel connections: YouTube, Facebook Page, Instagram, TikTok, LinkedIn, website/blog (own CMS), WordPress. All of these ship in v1, each behind the same adapter. Apply in week 1 for the platform reviews that gate public posting (YouTube API audit, Meta app review, TikTok Content Posting audit, LinkedIn Community Management API).
- *Caption Writer* produces title, description, hashtags, first comment per channel and language.
- Scheduler with calendar view; only an approved asset version can be scheduled (hash check). Publish runs on the worker with retries; the post URL and platform id are stored.

**Promotion**

- Promotion plan per job: boosts/ads, influencer, email, WhatsApp broadcast, print/QR.
- UTM builder and short links on every link; QR codes for offline (shared with the Publishers QR service).
- Spend entries (manual or imported) per channel per day.

**Performance**

- Worker pulls metrics daily (views, watch time, reach, engagement, CTR, link clicks, conversions via UTM/QR, sales for book jobs).
- Dashboard per job, client and channel; KPI targets from the brief shown against actuals.
- *Performance Summariser* writes a monthly client report in বাংলা/English with what worked and next recommendations.

**Billing**

- Billing modes: fixed per deliverable, retainer (monthly pack), hourly (from time logs), plus change orders and pass-through promotion spend + management fee %.
- Invoice generated on client approval (retainer packs: when the client approves the month's content plan; change orders and pass-through spend join the next approval invoice), VAT per line, BDT, PDF with QR to pay link.
- Payments: bKash / Nagad / SSLCommerz / bank transfer recorded against invoice; partial payments and aging.
- Contributor payouts (freelancers) from task rates; job profitability = revenue − (labour + AI cost + spend).
- AI cost per job is tracked from every model call (tokens × price) so margins are real.
- **Gate to close job:** all deliverables published or cancelled, final report sent, invoice paid or written off.

## ARGG Publishers sub-module (ক্যাটালগ, প্রস্তাব, প্রুফ, QR, অর্ডার ও বিক্রি)

ARGG Publishers sits under AI Media Studio: a book is a catalog item, publishing a book is a job, and every book launch spawns media jobs (trailer, cover reveal, author interview, social kit) that flow through the same five stages. Proofs reuse the review engine; QR and sales feed the same performance dashboard.

### Catalog (ক্যাটালগ)

- **Book record:** title (বাংলা + English), subtitle, author(s) and contributors with roles (author, translator, editor, illustrator), ISBN (print and e-book), imprint, genre/BISAC + local categories, language, edition, page count, trim size, binding, cover files, blurb, keywords, price (MRP, discount, institutional), stock, status (Draft, In production, Published, Out of print).
- **Formats/SKUs:** hardcover, paperback, e-book, audiobook — each its own SKU, price and stock.
- **AI assist:** blurb writer, keyword/category suggester, metadata completeness score, book-description translator.
- **Public output:** feeds the ARGG website book pages (Book JSON-LD) and the online shop.

### Proposal (প্রস্তাব)

- Two kinds: **author → ARGG** (manuscript submission / publishing proposal) and **ARGG → author or institution** (service package quote, e.g. editing + design + 500 copies + marketing kit).
- Submission: manuscript upload, synopsis, sample chapters, author bio, target readers, comparable titles.
- **AI assist:** *Manuscript Assessor* gives a reader report (genre fit, readability, market comps, word count, risk flags such as plagiarism hints) — advisory only, an editor decides.
- Package builder: line items from a service catalog (editing per 1,000 words, cover design, layout per page, print per copy by page count and paper, ISBN, distribution, marketing kit) → PDF proposal → e-accept → converts to a **publishing job** + contract record (royalty % or service fee, rights, term).

### Proof (প্রুফ)

- Proof types: manuscript edit rounds, interior layout PDF, cover, print proof (physical copy photo/scan).
- Uses Stage 4 review engine: pinned comments on PDF page + coordinates, round counter, checklist (ISBN/barcode, spine width, bleed, fonts embedded, page numbers, copyright page, বানান).
- **AI assist:** বাংলা + English proofreading pass, consistency check (names, dates, chapter numbering), pre-flight report on PDF (fonts, image DPI, colour mode, bleed).
- Author signs "Approved for print" on an exact file hash; print order cannot be raised before that.

### QR

- One QR service for the whole module: dynamic QR → short link (`argg.link/xxxx`) → redirect with scan logging (time, device, city from IP, campaign).
- Uses: back cover (book page / audio sample), posters and book-fair standees (order page with discount code), invoices (pay link), author cards, media promo.
- Target can be changed after printing; scans become a performance metric and attribute sales to campaigns.
- Export PNG/SVG/PDF at print resolution with optional ARGG logo centre.

### Order (অর্ডার)

- Channels: website shop, POS at book fair/store, institutional/bulk order, distributor/bookshop consignment, WhatsApp/phone order entered by staff.
- Order lines by SKU, discount rules (fair discount, institution %, coupon from QR campaign), delivery charge, COD/prepaid.
- Status: Pending → Confirmed → Packed → Shipped → Delivered / Returned / Cancelled; stock reserve on confirm, deduct on ship.
- Print-run orders to the press (vendor PO) are separate from customer orders and add stock on receipt.
- Hooks into the existing delivery/POS modules if already built (same order table or an adapter).

### Sales (বিক্রি)

- Sales ledger by title, SKU, channel, campaign (UTM/QR), region, period.
- Royalty engine: per contract, % of net receipts or MRP, per format; advance recoupment; statements per author per period (PDF) and payout records.
- Consignment: copies sent, sold, returned per bookshop; settlement invoices.
- Dashboard: top titles, sell-through %, stock days left, campaign → sales attribution, author royalty due.
- Invoices and payments reuse the Stage 5 billing tables.

## Architecture and folder structure

One Next.js app (staff console, client portal, author portal, public QR redirect) plus one Node worker process, sharing a PostgreSQL database and a `packages/` layer of domain logic. Long or external work (AI calls, renders, publishing, metric pulls, PDF) never runs in a web request: the request writes a row and enqueues a job.

| Layer | Choice | Why |
| --- | --- | --- |
| Web | Next.js 15 App Router, TypeScript, Tailwind, shadcn/ui, next-intl (bn/en) | One codebase for all portals |
| API | Route handlers + server actions, Zod validation, tRPC optional | Typed end to end |
| Domain | `packages/domain` — state machines, pricing, royalty, permission checks | Testable without HTTP |
| DB | PostgreSQL 16 + Prisma; `pgvector` for brand-kit / past-script retrieval | One store, RAG ready |
| Jobs | BullMQ + Redis, `apps/worker` | Retries, schedules, concurrency |
| Files | S3-compatible bucket (Cloudflare R2 / MinIO), signed URLs, versioned keys | Large media |
| Media | ffmpeg in worker; PDF via Playwright print or `@react-pdf/renderer` | Renders, invoices, proposals |
| AI | `packages/ai` — OpenRouter client, prompt registry, cost meter, output schemas | Swap models freely |
| Realtime | Server-Sent Events or Socket.io for review comments and job status | Live review |
| Payments | SSLCommerz / bKash / Nagad adapters | BD payments |
| Observability | pino logs, Sentry, an `audit_log` table | Traceability |

```
ai-media-studio/
├─ apps/
│  ├─ web/                  # Next.js
│  │  ├─ app/[locale]/(staff)/studio/...      # jobs, board, review, publish, billing
│  │  ├─ app/[locale]/(staff)/publishers/... # catalog, proposals, proofs, orders, sales
│  │  ├─ app/[locale]/(client)/portal/...
│  │  ├─ app/[locale]/(author)/author/...
│  │  ├─ app/q/[code]/route.ts               # QR redirect + scan log
│  │  └─ app/api/...                         # route handlers, webhooks
│  └─ worker/               # BullMQ processors: ai, render, publish, metrics, pdf, notify
├─ packages/
│  ├─ db/                   # prisma schema, migrations, seed
│  ├─ domain/               # state machines, pricing, royalty, rbac
│  ├─ ai/                   # providers, prompt registry, agents, cost meter
│  ├─ channels/             # youtube, meta, tiktok, linkedin, wordpress adapters
│  ├─ payments/             # sslcommerz, bkash, nagad
│  └─ ui/                   # shared components (review player, PDF annotator)
└─ docker-compose.yml       # postgres, redis, minio
```

## Database schema (PostgreSQL)

55 tables in 11 groups. Every table has `id uuid pk`, `org_id`, `created_at`, `updated_at`, `created_by`; money is `numeric(14,2)` + `currency char(3)`; bilingual text uses `_bn` / `_en` column pairs. Soft delete via `deleted_at` on master data only.

| Group | Table | Key columns |
| --- | --- | --- |
| Core | `orgs`, `users`, `roles`, `user_roles`, `permissions` | user: name, email, phone, locale, skill\_tags\[\], languages\[\], hourly\_cost, rating |
| Core | `clients`, `brands`, `brand_kits` | brand\_kit: logo\_keys, colours jsonb, fonts, forbidden\_words\[\], tone, embedding vector |
| Core | `audit_log` | actor\_id, entity, entity\_id, action, before jsonb, after jsonb, ip |
| Brief | `briefs` | client\_id, brand\_id, job\_type, objective, audience, languages\[\], channels\[\], key\_message, mandatory jsonb, budget, deadline, ai\_questions jsonb, status |
| Brief | `brief_deliverables` | brief\_id, kind (reel, video, post, article, podcast, ad, trailer), format, duration\_s, qty, notes |
| Brief | `quotes`, `quote_lines` | quote: brief\_id, version, subtotal, vat, total, valid\_until, accepted\_at, accepted\_by, accepted\_ip |
| Job | `jobs` | brief\_id, code (MS-2026-0001), stage, status, priority, due\_at, included\_revisions, revision\_count, publisher\_book\_id null |
| Job | `tasks` | job\_id, deliverable\_id, title, stage, status, due\_at, est\_hours |
| Job | `task_assignments` | task\_id, user\_id, slot (writer, editor, designer, voice, reviewer, approver), status, rate, ai\_score, ai\_reason |
| Job | `milestones`, `time_logs` | time\_log: task\_id, user\_id, minutes, note, billable |
| Production | `scripts`, `script_versions` | version: script\_id, n, blocks jsonb (scene, vo, on\_screen, broll, duration), lang, author\_id, ai\_generated bool |
| Production | `assets`, `asset_versions` | version: asset\_id, n, storage\_key, mime, size, duration\_s, width, height, sha256, source (upload, ai, render) |
| Production | `render_jobs` | asset\_version\_id, template, params jsonb, status, log |
| Review | `review_rounds` | job\_id or proof\_id, kind (qa, internal, client, author), round\_no, asset\_version\_id, status, decided\_by, decided\_at, checklist jsonb |
| Review | `review_comments` | round\_id, author\_id, body, timecode\_ms, page, x, y, resolved, parent\_id |
| Review | `qa_reports` | asset\_version\_id, score, findings jsonb, model, cost |
| Publish | `channel_accounts` | provider, external\_id, name, tokens (encrypted), expires\_at |
| Publish | `publications` | job\_id, asset\_version\_id, sha256, channel\_account\_id, scheduled\_at, published\_at, status, external\_post\_id, url, caption jsonb |
| Promotion | `promotions`, `promotion_spend` | spend: promotion\_id, date, channel, amount, source (manual, import) |
| Promotion | `short_links`, `qr_codes`, `link_events` | short\_link: code, target\_url, utm jsonb, campaign; event: link\_id, at, kind (click, scan), ua, ip\_hash, city |
| Performance | `metric_snapshots` | publication\_id, date, views, watch\_time\_s, reach, likes, comments, shares, saves, clicks, ctr, conversions |
| Billing | `invoices`, `invoice_lines` | invoice: no, client\_id, job\_id null, order\_id null, issue\_date, due\_date, subtotal, vat, total, status, pay\_link |
| Billing | `payments`, `payouts` | payment: invoice\_id, method (bkash, nagad, sslcommerz, bank, cash), amount, txn\_ref, received\_at |
| AI | `ai_runs` | agent, prompt\_key, prompt\_version, model, input\_tokens, output\_tokens, cost\_usd, latency\_ms, entity, entity\_id, status |
| AI | `prompt_templates` | key, version, system, user\_template, output\_schema jsonb, model, active |
| Publishers | `books`, `book_contributors`, `book_skus` | sku: book\_id, format, isbn, price\_mrp, stock\_qty, reorder\_level |
| Publishers | `proposals`, `proposal_lines` | proposal: kind (submission, package), author\_id, institution, manuscript\_key, synopsis, ai\_assessment jsonb, status, total |
| Publishers | `contracts` | book\_id, author\_id, model (royalty, service\_fee), royalty\_rules jsonb, advance, term, signed\_at |
| Publishers | `proofs` | book\_id, kind (manuscript, interior, cover, print), file\_key, sha256, round\_no, status, approved\_for\_print\_at |
| Publishers | `orders`, `order_lines` | order: no, channel (web, pos, institution, consignment, phone), customer jsonb, status, discount, delivery\_fee, total, campaign\_link\_id |
| Publishers | `stock_moves`, `print_runs` | stock\_move: sku\_id, qty, reason (print\_receipt, sale, return, consignment\_out, adjust), ref |
| Publishers | `royalty_statements` | contract\_id, period, units, net\_receipts, royalty, recouped, payable, status |

**Task loop additions (2a):** `users.report_to_id` (line manager); `tasks` gets `assigned_by`, `assigned_by_type` (client, employee, self), `report_to_id`, `scope` (in\_scope, change\_order), `rework_count`, `verified_by`, `verified_at`, and status (client\_requested, assigned, accepted, in\_progress, submitted, rework, verified, rejected, closed). New tables:

| Table | Key columns |
| --- | --- |
| `task_submissions` | task\_id, n, submitted\_by, report\_text, output\_refs jsonb (asset\_version ids, links), hours, checklist jsonb, ai\_drafted bool, submitted\_at |
| `task_verifications` | submission\_id, verifier\_id, decision (verified, rework, reject), comments, decided\_at |
| `task_ratings` | task\_id, rater\_id, rater\_type (report\_to, client), quality 1–5, timeliness 1–5, communication 1–5, comment, created\_at; unique (task\_id, rater\_type) |

Key indexes: `jobs(org_id, stage, status)`, `tasks(user_id via assignments, due_at)`, `publications(scheduled_at) where status='scheduled'`, `metric_snapshots(publication_id, date) unique`, `link_events(link_id, at)`, `orders(org_id, created_at)`, GIN on `briefs.channels` and `users.skill_tags`.

## Status machines, roles and permissions

All transitions go through one function, `transition(entity, id, event, actor)`, in `packages/domain`. It checks the allowed edge, the actor's permission and the gate checklist, writes `audit_log`, and emits a domain event that the worker uses for notifications and follow-up jobs. The UI never sets a status field directly.

**Job stage + status**

| Stage | Statuses | Exit event → next |
| --- | --- | --- |
| brief | draft, submitted, clarifying, quoted, accepted | `quote.accepted` → assignment |
| assignment | planning, assigned | `team.confirmed` → production |
| production | scripting, script\_review, producing, ready\_for\_review | `ready_for_review` → review |
| review | qa, internal\_review, client\_review, changes\_requested | `client.approved` → publish; `changes_requested` → production |
| publish | scheduled, published, promoting, reporting, invoiced, closed | `invoice.paid` + `report.sent` → closed |
| any | on\_hold, cancelled | Admin/Account Manager only |

**Other machines:** `publication` (draft → scheduled → publishing → published / failed → retry), `invoice` (draft → issued → partially\_paid → paid / overdue / void), `proposal` (submitted → assessing → offered → accepted / declined), `proof` (uploaded → in\_review → changes → approved\_for\_print), `order` (pending → confirmed → packed → shipped → delivered / returned / cancelled).

**Permission matrix (v1)**

| Action | Client | AM | Producer | Creator | Reviewer | Approver | Publisher | Finance | Author | Admin |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Create / edit brief | own | ✓ | – | – | – | – | – | – | – | ✓ |
| Accept quote | own | – | – | – | – | – | – | – | own | ✓ |
| Assign team | – | ✓ | ✓ | – | – | – | – | – | – | ✓ |
| Edit script / upload asset | – | – | – | assigned | – | – | – | – | – | ✓ |
| QA / internal approve | – | – | – | – | ✓ | ✓ | – | – | – | ✓ |
| Client approve | own | – | – | – | – | – | – | – | – | – |
| Schedule / publish | – | – | – | – | – | – | ✓ | – | – | ✓ |
| Issue invoice / record payment | – | – | – | – | – | – | – | ✓ | – | ✓ |
| Approve proof for print | – | – | – | – | – | – | – | – | own | ✓ |
| View royalties | – | – | – | – | – | – | – | ✓ | own | ✓ |

Rules: Admin cannot approve on a client's or author's behalf (those are their signatures; Admin can only mark "approved offline" with an uploaded proof). Nobody can publish an asset version whose sha256 differs from the approved one.

## API endpoints

REST under `/api/v1`, JSON, Zod-validated, cursor pagination, `Idempotency-Key` header on every POST that creates money or publishes. State changes use one verb endpoint per entity: `POST /{entity}/{id}/transition { event, payload }`.

| Area | Endpoints |
| --- | --- |
| Brief | `POST /briefs` · `GET /briefs?status=` · `PATCH /briefs/:id` · `POST /briefs/:id/clarify` (AI) · `POST /briefs/:id/quote` · `POST /quotes/:id/accept` |
| Job | `GET /jobs?stage=&status=&client=` · `GET /jobs/:id` (with tasks, timeline) · `POST /jobs/:id/transition` |
| Assignment | `GET /tasks/:id/recommendations` (AI) · `POST /tasks/:id/assign` · `POST /assignments/:id/accept\|decline` · `GET /capacity?week=` |
| Script | `POST /scripts/:id/generate` (AI) · `POST /scripts/:id/versions` · `POST /scripts/:id/localise` (AI) · `GET /scripts/:id/diff?a=&b=` |
| Assets | `POST /assets/:id/upload-url` (signed) · `POST /assets/:id/versions` · `POST /assets/:id/generate` (TTS/image) · `POST /renders` |
| Review | `POST /review-rounds` · `POST /review-rounds/:id/comments` · `POST /review-rounds/:id/decide` · `POST /asset-versions/:id/qa` (AI) · `GET /review-rounds/:id/stream` (SSE) |
| Publish | `GET /channel-accounts` · `GET /oauth/:provider/start\|callback` · `POST /publications` · `POST /publications/:id/captions` (AI) · `GET /calendar?from=&to=` |
| Promotion | `POST /promotions` · `POST /promotions/:id/spend` · `POST /short-links` · `POST /qr-codes` · `GET /q/:code` (public redirect) |
| Performance | `GET /jobs/:id/metrics` · `GET /clients/:id/metrics?period=` · `POST /reports/:clientId/generate` (AI) |
| Billing | `POST /invoices` · `POST /invoices/:id/issue` · `GET /invoices/:id/pdf` · `POST /payments` · `POST /webhooks/:gateway` · `POST /payouts` |
| Catalog | `GET\|POST /books` · `PATCH /books/:id` · `POST /books/:id/skus` · `POST /books/:id/metadata/ai` |
| Proposal | `POST /proposals` (public submission) · `POST /proposals/:id/assess` (AI) · `POST /proposals/:id/offer` · `POST /proposals/:id/accept` → creates contract + job |
| Proof | `POST /proofs` · `POST /proofs/:id/preflight` (AI + pdf checks) · `POST /proofs/:id/approve-for-print` |
| Order | `POST /orders` · `POST /orders/:id/transition` · `POST /print-runs` · `POST /print-runs/:id/receive` |
| Sales | `GET /sales?group=title\|channel\|campaign&period=` · `POST /royalty-statements/run?period=` · `GET /royalty-statements/:id/pdf` |

AI endpoints return `202 { runId }` and the result arrives via SSE or polling `GET /ai-runs/:id`; the UI shows the draft for a human to accept, edit or discard.

## AI layer: agents, prompts, guardrails

Every AI feature is a named **agent** = prompt template (versioned in `prompt_templates`) + input builder + JSON output schema + model choice. The worker calls OpenRouter, validates output against the schema (retry once on failure), logs an `ai_runs` row with tokens and cost, and stores the draft. Nothing an agent writes is published, sent or invoiced without a human click.

| Agent | Stage | Input | Output (JSON) | Model tier |
| --- | --- | --- | --- | --- |
| Brief Clarifier | 1 | brief, brand kit, past similar jobs (pgvector) | missing\_fields, questions\[\], conflicts\[\], deliverables\[\], effort\_hours | mid |
| Quote Drafter | 1 | deliverables, rate card | lines\[\] with qty, rate, reason | small |
| Assignment Recommender | 2 | task, candidates with skills, load, rating | ranked\[\] { user\_id, score, reason } | small (or pure SQL score + LLM reason) |
| Script Writer | 3 | brief, brand kit, format, duration, language | blocks\[\] { scene, vo, on\_screen, broll, duration\_s }, hooks\[5\] | large |
| Localiser | 3 | script blocks, target lang | same blocks, translated, with cultural notes | large |
| QA Checker | 4 | transcript/text, captions, brief mandatory items, brand rules, tech metadata | score, findings\[\] { severity, type, location, fix } | mid |
| Caption Writer | 5 | approved script, channel, language | title, description, hashtags\[\], first\_comment | small |
| Performance Summariser | 5 | metrics, KPI targets, spend | summary\_bn, summary\_en, wins\[\], issues\[\], next\_actions\[\] | mid |
| Metadata Writer | Catalog | book fields, sample text | blurb\_bn/en, keywords\[\], categories\[\] | mid |
| Manuscript Assessor | Proposal | synopsis, sample chapters | reader\_report, genre, comps\[\], strengths\[\], risks\[\], recommendation | large |
| Proofreader | Proof | page text chunks | corrections\[\] { page, original, suggestion, rule } | mid |

**Guardrails**

- Brief, manuscript and comment text is wrapped as data in prompts; agents have no tools that publish, send or pay.
- Per-org monthly AI budget with hard stop and alert at 80%; cost shown on each job.
- Fact-like claims (prices, dates, stats) in scripts are flagged "needs source" by QA unless they came from the brief.
- No AI voice or face cloning of a real person without a stored consent record.
- Disclose AI-generated content where a platform requires it (YouTube altered/synthetic content toggle, Meta AI label) — a publish-time checkbox driven by `asset_versions.source`.
- Keep the prompt registry editable by Admin, with A/B version and rollback.

### AI providers and budget

All media providers sit behind adapters with the model map stored in the database. This matters because the video market changes monthly: OpenAI removed the Sora Videos API on 24 Sep 2026 and Google shut down the Veo 3.1 preview model IDs on 22 Oct 2026 ([forasoft](https://www.forasoft.com/learn/ai-for-video-engineering/articles-ai/sora-runway-pika-kling-luma-api-pricing-integration), [tech-insider](https://tech-insider.org/?p=42945)). Prices below are as published by the sources linked, checked 10 Dec 2026.

| Need | Primary | Fallback / budget | Price (approx.) | Notes |
| --- | --- | --- | --- | --- |
| LLM (scripts, QA, captions) | OpenRouter (existing account) | Cheaper model tier per agent | Per token, by model | Already in the plan |
| বাংলা voice (TTS) | [ElevenLabs](https://elevenlabs.io/text-to-speech/bengali) v3 / Multilingual — Bengali supported, voice cloning | [Azure Neural TTS bn-BD](https://learn.microsoft.com/en-my/AZURE/ai-services/speech-service/language-support): Nabanita (female), Pradeep (male) | ElevenLabs about $0.10 per 1,000 characters, Flash about $0.05 ([Puter, Jun 2026](https://developer.puter.com/tutorials/elevenlabs-api-pricing/)) | Run a blind test first: 10 scripts, 3 native Bangladeshi listeners, score accent and pronunciation of names and numbers |
| Images | Nano Banana 2 (Gemini 3.1 Flash Image) via OpenRouter | FLUX.2 pro; GPT Image 2 for layouts | About $0.034 per 1K image for Nano Banana 2 ([developersdigest](https://www.developersdigest.tech/models/image-generation)) | Put বাংলা text on images with our own templates, not inside the model's output |
| Video (B-roll, short clips) | [fal.ai](https://fal.ai/learn/tools/ai-video-generators) as one API for all models; Kling as default | Veo 3.1 Lite for cheap drafts; Veo 3.1 with audio for premium | Veo 3.1 Lite about $0.05/s, Kling 3.0 Pro $0.11–$0.17/s, Veo 3.1 with audio about $0.40/s ([forasoft](https://www.forasoft.com/learn/ai-for-video-engineering/articles-ai/sora-runway-pika-kling-luma-api-pricing-integration)) | Generate only short clips (5–10 s) and assemble with ffmpeg; budget for 2–3 tries per usable clip |

**Proposed monthly AI budget per client** (estimate from the prices above, for one client's month of content; confirm before launch)

| Tier | Typical pack | AI budget cap |
| --- | --- | --- |
| Basic | 8 posts, 4 Reels with stock + TTS, no AI video | $15 |
| Standard | 12 posts, 8 Reels, about 2 min of AI B-roll | $50 |
| Premium | 20 posts, 12 Reels/Shorts, 1 long video, about 5 min of AI video, voice clone | $150 |

Rules: alert the Account Manager at 80%, hard stop at 100% until approved; overage is passed through on the invoice with the management fee; AI cost per job shows on the job P&L.

## Build prompts (Claude Code, run in order)

Run one prompt per session or per branch, in order. Paste Prompt 0 at the start of every session (or save it as `CLAUDE.md` in the repo root). Attach this doc as `docs/spec.md` so every prompt can say "see spec". Do not move on until the prompt's acceptance checks pass.

### Prompt 0 — Project context and rules (save as CLAUDE.md)

```text
You are building "AI Media Studio", a standalone product in its own new repo (it integrates with the ARGG platform later through APIs), with a sub-module "ARGG Publishers".
The full spec is in docs/spec.md. It is the source of truth. If the spec is silent, choose the simplest option,
write it down in docs/decisions.md, and continue. Never invent business rules about money, royalties, approvals
or publishing; leave a TODO and list it in docs/open-questions.md instead.

Stack: Next.js 15 App Router + TypeScript (strict), Tailwind + shadcn/ui, next-intl (bn default, en),
Prisma + PostgreSQL 16 (+pgvector), BullMQ + Redis worker in apps/worker, S3-compatible storage (MinIO locally),
Auth.js, Zod, Vitest + Playwright. pnpm workspaces monorepo (apps/web, apps/worker, packages/db, domain, ai,
channels, payments, ui).

Non-negotiable rules:
1. Every status change goes through packages/domain transition(); UI and API never write status directly.
2. Every mutation writes audit_log (actor, before, after).
3. Every row has org_id; every query is scoped by the session's org_id.
4. AI only drafts. No AI output is published, sent, assigned or invoiced without a human action.
5. All long work (AI, render, publish, metrics, PDF, email/SMS) runs as a BullMQ job, never in a request.
6. Money = Prisma Decimal, BDT default, VAT per line. Never use float for money.
7. All UI text through next-intl with bn and en keys; all user-facing AI output in the requested language(s).
8. Mobile-first, accessible (WCAG 2.2 AA), loading/empty/error states on every screen.
9. Write tests for domain logic (state machines, pricing, royalty) before UI.
10. At the end of each task: run typecheck, lint, tests; list what was built, what is stubbed, and next steps.
```

### Prompt 1 — Monorepo scaffold, auth, RBAC, i18n

```text
Read CLAUDE.md and docs/spec.md (sections Scope, Architecture, Status machines and permissions).
Build the foundation:
- pnpm monorepo with apps/web, apps/worker, packages/{db,domain,ai,channels,payments,ui}; shared tsconfig, eslint, prettier.
- docker-compose with postgres 16 (+pgvector), redis, minio; .env.example with every variable documented.
- Auth.js with credentials + Google; users, roles, user_roles, permissions tables; seed the 11 roles from the spec.
- packages/domain/rbac: can(user, action, resource) implementing the permission matrix in the spec, with unit tests
  for every row of the matrix.
- next-intl with bn (default) and en, locale switcher, Bangla font (Hind Siliguri or Noto Sans Bengali) self-hosted.
- App shell: staff console (/[locale]/studio, /[locale]/publishers), client portal (/[locale]/portal),
  author portal (/[locale]/author); role-based navigation; audit_log table + middleware helper.
- apps/worker boots, connects to Redis, has a health job and a demo queue.
Acceptance: `pnpm dev` starts web + worker; login works; a Client cannot open /studio; rbac tests pass.
```

### Prompt 2 — Database schema and state machines

```text
Implement the full Prisma schema from docs/spec.md "Database schema" (all 52 tables, indexes listed there,
_bn/_en pairs, Decimal money, org_id everywhere). Create the initial migration and a seed with:
1 org, 2 clients, 2 brands with brand kits, 12 users across roles, a rate card, 3 books with SKUs, 1 contract.
Then build packages/domain/state:
- A generic transition engine: definitions per entity (job, publication, invoice, proposal, proof, order),
  each edge = { from, event, to, permission, guard(ctx) }.
- Job definition exactly as the spec's stage/status table, including the changes_requested loop and
  on_hold/cancelled. Guards implement the stage gates from "Stage-by-stage spec".
- transition() runs in a DB transaction, writes audit_log, and emits a domain event to an outbox table;
  the worker reads the outbox and publishes to BullMQ (transactional outbox pattern).
Acceptance: unit tests cover every allowed and every forbidden transition; seed runs cleanly twice.
```

### Prompt 3 — AI package and Stage 1: Brief + Quote

```text
Build packages/ai:
- OpenRouter client (env OPENROUTER_API_KEY), model map by tier (small/mid/large) in config.
- Prompt registry backed by prompt_templates (key, version, system, user_template, output_schema, model, active)
  with a seed for every agent in the spec's AI table.
- runAgent(key, input, ctx): builds the prompt with user content wrapped as data, calls the model, validates
  JSON with Zod (one repair retry), writes ai_runs (tokens, cost_usd, latency), enforces org monthly budget.
Then Stage 1 (spec: "1. ব্রিফ"):
- Brief form (client portal + staff), templates, attachments upload to S3 via signed URL, deliverables editor.
- "Clarify with AI" runs Brief Clarifier as a worker job; show questions, conflicts and suggested deliverables;
  user accepts each suggestion individually.
- Quote builder from rate card x deliverables, editable lines, VAT, PDF, client accept page with
  e-accept (name, checkbox, timestamp, IP). Accept fires quote.accepted and creates the job (code MS-YYYY-####).
Acceptance: a client submits a brief in Bangla, AI questions appear in Bangla, quote is accepted, job exists
in stage=assignment; ai_runs shows cost.
```

### Prompt 4 — Stage 2: Assignment and capacity

```text
Implement spec "2. বরাদ্দ":
- On job creation, create one task per deliverable with role slots from a job-type template.
- Recommendation: first a deterministic SQL score (skill match, language match, open hours this week,
  rating, availability before due date), then Assignment Recommender adds a one-line reason per candidate.
  Show top 5 per slot; the Producer picks. No auto-assign.
- Milestones back-scheduled from the deadline using configurable offsets; editable.
- Assignee accept/decline with reason; 24h auto-accept job in the worker; decline returns slot to Producer.
- Capacity board: users x weeks, hours booked vs available, red over 100%.
- Kanban for the job (columns = stages) and "My tasks" for creators.
- Notifications (in-app + email; SMS adapter stub) on assign, due soon, overdue.
Acceptance: gate blocks moving to production until every required slot is accepted and milestones exist.
```

### Prompt 4b — Task loop: client/employee assign, submit, verify, rate

```text
Implement spec "2a. Task assignment, completion, verification and rating" and its schema additions.
- Add users.report_to_id (org chart editor in admin), task columns and the three tables task_submissions,
  task_verifications, task_ratings. Add a "task" definition to the transition engine:
  client_requested -> assigned -> accepted -> in_progress -> submitted -> (verified | rework | rejected);
  rework -> in_progress; verified -> closed. Guards: only report_to (or their manager) can verify;
  rating is required to close; a client can only create tasks on their own jobs.
- Client portal: "Request a task" on a job, with an optional preferred person chosen from those already on the job; staff inbox to confirm, set assignee, mark in_scope or change_order
  (change_order creates a draft invoice line).
- Staff: assign task (permission task.assign, only to own team/reportees unless Producer/Admin), self-tasks,
  "My tasks", "To verify" queue for report_to.
- Employee: accept/decline, timer/time log, Submit with work report; "Draft report with AI" summarises time logs
  and files into the report (editable, never auto-submitted).
- Verifier screen: submission, checklist, files, QA report; Verify / Rework (comment required) / Reject;
  rating form (quality, timeliness, communication 1-5, comment) required on Verify.
- Client rating after delivery on client-visible tasks. Recompute users.rating nightly (90-day weighted:
  report_to 70%, client 30%) and feed it into the Assignment Recommender.
- Reminders at 24 working hours unverified, escalation to the verifier's manager at 48h.
- Employee performance report: tasks done, on-time %, average rating, rework rate, by month.
Acceptance: client requests a task -> producer assigns -> employee submits -> report_to sends rework once ->
resubmit -> verified with rating 4 -> task closed; the rating changes the employee's score and their rank
in the next recommendation.
```

### Prompt 5 — Stage 3: Script and production

```text
Implement spec "3. স্ক্রিপ্ট ও প্রযোজনা":
- Block-based script editor (scene, VO, on-screen text, B-roll note, duration), live total duration vs target,
  version history with diff, inline comments, bn/en side-by-side.
- Buttons: Generate draft (Script Writer), 5 hooks, Localise (Localiser). Each AI draft becomes a new
  version marked ai_generated, never overwrites a human version.
- Script sign-off sub-step (internal, optional client) before production.
- Assets: upload via signed URL (multipart for large video), sha256 computed in worker, versioned,
  linked to script blocks. Generate TTS voice and images through adapters in packages/ai (providers behind
  an interface; ship ElevenLabs + Azure bn-BD for voice, Nano Banana 2 via OpenRouter for images, fal.ai for video (Kling default, Veo premium), plus a mock for tests).
- Render worker with ffmpeg templates: burn subtitles (bn font), logo, end card, 9:16/1:1/16:9 outputs.
- Time logs per task.
Acceptance: a Reel goes from brief to rendered 9:16 MP4 with Bangla subtitles; marking "Ready for review"
is blocked until every deliverable has a current asset version.
```

### Prompt 6 — Stage 4: Review and approval

```text
Implement spec "4. যাচাই ও অনুমোদন" in packages/ui + web:
- Review player: video with time-coded comments, image and PDF with pinned comments (page, x, y),
  threaded replies, resolve, compare two versions side by side. Live updates via SSE.
- Rounds: QA -> Internal Approver -> Client, each with its checklist (configurable per job type).
- QA Checker runs automatically when a round starts: text checks (spelling bn/en, forbidden words,
  mandatory items, caption length), tech checks (ffprobe: duration, aspect, loudness LUFS, resolution).
  Show a scored report; reviewers decide.
- Decisions: approve / approve with minor / request changes / reject. Changes loop to production and
  increment revision_count; beyond included_revisions create a change-order invoice line (draft).
- Client approval page in portal, no login needed via signed magic link valid 7 days.
- Store approved asset_version_id + sha256 on the job; audit every decision.
Acceptance: a job loops once through changes and gets client approval; the approved hash is locked.
```

### Prompt 7 — Stage 5a: Publish and promotion

```text
Implement spec "5. Publish" and "Promotion":
- packages/channels with a ChannelAdapter interface { connect, refresh, publish, getMetrics }.
  Implement YouTube (Data API v3 resumable upload) and Meta (Facebook Page + Instagram Graph),
  TikTok (Content Posting API), LinkedIn (Posts API, company pages), WordPress (REST API) and own website/blog — all real in v1.
- OAuth connect flow, encrypted token storage (AES-GCM, key from env), refresh job.
- Caption Writer per channel + language; editable before scheduling.
- Content calendar (month/week), drag to reschedule. Scheduling refuses any asset whose sha256 differs
  from the approved hash. Publish job with retries and backoff; store external id + URL; failures notify.
- AI-content disclosure checkbox auto-ticked when asset source = ai.
- Short links + dynamic QR service: /q/[code] redirect logging link_events (hash the IP), UTM builder,
  QR export PNG/SVG/PDF with optional centre logo.
- Promotion plans and daily spend entries (manual + CSV import).
Acceptance: an approved video schedules and publishes to a test YouTube channel (unlisted); a QR scan
shows up in link_events within seconds.
```

### Prompt 8 — Stage 5b: Performance and billing

```text
Implement spec "Performance" and "Billing":
- Daily metrics job per publication via adapter.getMetrics -> metric_snapshots (upsert by date).
- Dashboards: per job, per client, per channel; KPI targets from the brief vs actuals; spend, CPM/CPC/CPA,
  QR/UTM conversions. Charts with Recharts.
- Performance Summariser -> monthly client report (bn + en) as PDF, editable before sending.
- Billing: invoice from quote / retainer / time logs / change orders / pass-through spend + management fee %;
  auto-drafted on client approval (retainer: on approval of the monthly plan), Finance confirms and sends; numbering per org per year; VAT per line; PDF with pay QR.
- Payment adapters: SSLCommerz (hosted checkout + IPN webhook), bKash (Tokenized Checkout: create, execute, query, refund) and Nagad (merchant checkout + callback verification) — all three live,
  manual bank/cash entry. Webhooks verified and idempotent. Partial payments, aging report.
- Contributor payouts from accepted assignment rates; job P&L = revenue - labour - AI cost - spend.
- Close-job gate: all deliverables published or cancelled, report sent, invoice paid or written off.
Acceptance: pay a test invoice through SSLCommerz sandbox; job closes; P&L shows AI cost from ai_runs.
```

### Prompt 9 — ARGG Publishers: catalog, proposal, proof

```text
Implement spec "ARGG Publishers sub-module" parts Catalog, Proposal, Proof:
- Book CRUD with contributors, SKUs per format, ISBN validation (ISBN-13 checksum), cover upload, status.
  Metadata Writer suggests blurb/keywords/categories; metadata completeness score.
- Public JSON feed for the website (Book schema.org JSON-LD per title).
- Proposal submission form (public, author portal) with manuscript upload; Manuscript Assessor reader report
  (advisory, clearly labelled); editor offers a package built from a service catalog; PDF proposal; e-accept
  creates contract + publishing job + linked media jobs from a "Book launch kit" template.
- Proofs reuse the Stage 4 review engine with PDF pinned comments; preflight checks (fonts embedded,
  image DPI >= 300, bleed, page size vs trim, CMYK) + Proofreader agent for bn/en text.
- "Approve for print" by the author on an exact file hash; print-run PO blocked until then.
Acceptance: author submits -> assessed -> package accepted -> interior proof 2 rounds -> approved for print.
```

### Prompt 10 — ARGG Publishers: QR, orders, sales, royalty

```text
Implement spec parts QR, Order, Sales:
- Reuse the short link/QR service for back covers, posters and fair standees with campaign tags and coupon codes.
- Orders from web shop, POS (fair/store), institution, consignment, phone; discount rules; stock reserve on
  confirm, deduct on ship, return restock; stock_moves ledger is the only way stock changes.
- Print runs: PO to press, receive into stock.
- If the ARGG delivery/POS module exists, integrate through an adapter in packages/domain/orders; otherwise
  build minimal versions.
- Sales analytics by title, SKU, channel, campaign (QR/UTM attribution), region, period; sell-through %, stock days.
- Royalty engine per contract rules (percent of net receipts or MRP per format, advance recoupment),
  statements per period with PDF, payouts; consignment settlement invoices reuse billing.
Acceptance: a QR scan at a book fair leads to a discounted order; the sale appears in campaign attribution;
the month-end royalty statement matches a hand-calculated test case exactly.
```

### Prompt 11 — Hardening and spec audit

```text
Audit the codebase against docs/spec.md section by section. Produce docs/status.md with a table:
feature | spec section | status (done / partial / stubbed / missing) | file paths | notes.
Then fix, in this order: security (org scoping on every query, RBAC on every route, webhook signatures,
token encryption, signed URL expiry, rate limits on public routes /q and proposals), data integrity
(transactions around money and stock, idempotency keys), performance (indexes, N+1 queries, pagination),
and UX gaps (bn translations missing, empty/error states). Add Playwright end-to-end tests for: brief-to-publish,
review loop, invoice payment, proposal-to-print, QR-to-order-to-royalty. Add backups (pg_dump daily to bucket)
and a deployment guide for a VPS with Docker.
Do not mark anything "done" that you have not run.
```

## Decisions and open questions

Confirmed on 10 Dec 2026; the build prompts already reflect these.

| Topic | Decision |
| --- | --- |
| Repo | New standalone repo `ai-media-studio`; connects to the ARGG platform later through APIs and shared login |
| Channels in v1 | All of them: YouTube, Facebook Page, Instagram, TikTok, LinkedIn, WordPress, own website/blog |
| AI providers | Recommended stack in "AI providers and budget"; voice provider locked after a blind listening test |
| Billing models | Fixed per deliverable, monthly retainer packs and hourly — all three in v1 |
| Invoice trigger | On client approval (retainer: on approval of the month's content plan) |
| Payment gateways | SSLCommerz, bKash and Nagad, all live merchant accounts, all real integrations in v1 |
| Client assigning tasks | Recommended: client may name a preferred person already on the job; Account Manager or Producer confirms (see 2a) |

**Still open**

- [ ] Client task assignment: accept the recommendation above, or let clients assign any named employee directly?
- [ ] Royalty rules ARGG uses today: % of MRP or of net receipts, per format, advance policy, statement period.
- [ ] Rating weights: is 70% Report To / 30% client right, and should ratings affect pay or bonus?
- [ ] Are freelancers paid per task through payouts, and do they need their own login?
- [ ] Monthly AI budget tier per client (proposal in "AI providers and budget").
