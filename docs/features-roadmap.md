# AI Media Studio: feature roadmap (system analysis, 2026-12-13)

Scope: in-house AI media studio department for ARGG (agency-style work for clients). ARGG Publishers is out of scope.
Sources: 2026 market review of AI content platforms, AI video tools, creative-ops/DAM and social media management suites (Hootsuite, Sprout, Vista Social, Agorapulse, ContentStudio, Lytho, Bynder, Air, Frame.io, HeyGen, Synthesia, ElevenLabs, OpusClip, Descript, Canva).

Legend: P1 = next 4-6 weeks, P2 = next quarter, P3 = later. "Have" = already in codebase.

## 1. Client intake and sales
| Feature | Why | Pri |
|---|---|---|
| Brief wizard + AI clarifying questions, quote, e-accept | Have | - |
| AI brief generator from URL / competitor (scrape page, extract topics, gaps) | Faster, better briefs | P2 |
| Quote PDF + package / retainer plans (monthly N reels + M posts) | Most Bangladeshi clients buy retainers | P1 |
| Client self-service portal: request, approve, download, invoices | Have (partial) | P1 |
| White-label client portal + branded share links | Agency professionalism | P3 |

## 2. Brand intelligence
| Feature | Why | Pri |
|---|---|---|
| Brand kit (colours, fonts, logos, tone, forbidden words) | Have (schema) | - |
| Brand kit UI + upload logos/intro/outro | Needed for every job | P1 |
| AI brand-voice training per client (few-shot from past approved copy, pgvector) | On-brand drafts | P2 |
| AI compliance check before review: forbidden words, logo/colour, claims, Bangla spelling | Catch problems before client sees them | P1 |
| Likeness/consent register for faces and voices used by avatars/clones | Legal safety | P2 |

## 3. AI production studio (core)
| Feature | Why | Pri |
|---|---|---|
| Script writer (bn/en) with hooks, CTA, versions + diff | Core | P1 |
| Text-to-speech + voice cloning (ElevenLabs / Azure bn-BD) | Bangla voiceover | P1 |
| Auto captions / subtitles (bn + en), styled, burned-in or SRT | Reels need captions | P1 |
| AI image generation + variants per aspect ratio (fal / Flux) | Posts, thumbnails, ads | P1 |
| Long video to shorts clipper with virality score | Repurposing | P2 |
| AI avatar presenter videos (HeyGen/Synthesia API) | Explainers without shoot | P2 |
| Multilingual dubbing with lip-sync (bn <-> en, hi) | Reach | P3 |
| Text/image-to-video B-roll (Runway/Kling/Veo via fal) | Fill footage gaps | P2 |
| Template engine: render branded reels/posts from data (Remotion/FFmpeg) | Volume at low cost | P2 |
| Auto resize/reformat 9:16, 1:1, 16:9, 4:5 | Every platform | P1 |
| Thumbnail generator + A/B variants | YouTube CTR | P2 |
| Music library + AI music generation, licence tracking | Copyright strikes | P2 |
| Prompt library + style presets per brand | Consistency across team | P1 |

## 4. Workflow, tasks, review
| Feature | Why | Pri |
|---|---|---|
| Job state machine, tasks, AI assignment suggestion | Have | - |
| Kanban per job + capacity board (hours per person/week) | Producer view | P1 |
| Task submit / verify / rate UI | Have (domain only) | P1 |
| Frame-accurate video review: timestamped comments, draw on frame, version compare | Frame.io-style, kills email feedback | P1 |
| Multi-stage approval routing (QA -> internal -> client), SLA timers, reminders | Have (machine), UI needed | P1 |
| Time tracking + job profitability (cost vs quote) | Margin control | P2 |
| Freelancer pool with rates and ratings | Peak load | P3 |

## 5. Asset library (DAM)
| Feature | Why | Pri |
|---|---|---|
| S3/R2 storage, versioned assets, SHA-256 of approved file | Have (schema) | P1 |
| AI auto-tagging + semantic search ("red saree reel 2025") | Reuse | P2 |
| Rights/expiry on stock, music, talent; warn before reuse | Legal | P2 |
| Client delivery packs (zip, share link with expiry) | Delivery | P1 |

## 6. Social media management (Facebook, Instagram, YouTube, TikTok, LinkedIn, X, Threads)
| Feature | Why | Pri |
|---|---|---|
| Connect accounts via official APIs: Facebook Pages + Instagram Graph (Business/Creator), YouTube Data API, TikTok Content Posting API, LinkedIn, X | Required, tokens encrypted (TOKEN_ENC_KEY) | P1 |
| Content calendar (month/week), drag to reschedule, per-client and all-clients view | Core of social team | P1 |
| Composer: one post, per-network caption/hashtags/first comment, preview per platform | Core | P1 |
| Scheduling + auto-publish queue, best-time-to-post suggestion, retries | Core | P1 |
| Approval before publish (client and internal), locked after approval | Already a rule in spec | P1 |
| Bulk scheduling (CSV), evergreen recycling, campaign tags | Volume | P2 |
| Unified inbox: comments, DMs, mentions from all networks; assign, tag, internal notes, saved replies | Community management | P1 |
| AI reply suggestions in brand voice (bn/en), auto-hide spam/hate comments, keyword moderation rules | Speed, safety | P2 |
| Ad-comment moderation on boosted posts | Bangladesh FB ads get heavy comments | P2 |
| Social listening: brand/competitor keywords, hashtags, sentiment, spike alerts | Crisis + insight | P3 |
| Competitor benchmarking (followers, engagement, posting frequency) | Client reports | P2 |
| Analytics: reach, views, watch time, engagement, follower growth per post/account, UTM + QR attribution | Prove value | P1 |
| Automated monthly client report PDF (branded, AI summary in Bangla) | Retainer renewals | P1 |
| Boost/ads tracking: spend per post, CPM/CPC/ROAS (Meta Ads API) | Have (PromotionSpend schema) | P2 |
| Link-in-bio page + short links + QR | Have (QR) | P2 |
| Platform rules engine: IG 100 API posts/24h, Reels length limits, TikTok audit / AI-content and paid-partnership flags | Avoid failed posts | P1 |

Platform notes (2026): Instagram API publishing works only for Business/Creator accounts; Facebook only Pages (not personal profiles); TikTok posts stay private until our app passes TikTok's audit, so start the audit early; YouTube Data API quota 10,000 units/day. Meta App Review + Business Verification takes weeks: start now.

## 6b. Messaging automation: WhatsApp and Telegram
| Feature | Why | Pri |
|---|---|---|
| WhatsApp Business Platform (Cloud API) connection per client, verified number, message templates pre-approved by Meta | Official route; unofficial WhatsApp Web bots get numbers banned | P1 |
| WhatsApp inbox inside unified inbox: assign chats, tags, notes, 24h service-window timer, saved replies | Most BD customers message on WhatsApp | P1 |
| AI chatbot on WhatsApp (bn/en): FAQ from brand knowledge base, product catalogue, lead capture, human handoff | 24/7 replies | P2 |
| Click-to-WhatsApp ads + Instagram/Facebook comment-to-DM automation (keyword triggers -> send link/offer) | Lead generation | P2 |
| Broadcast campaigns to opted-in contacts with templates, scheduling, delivery/read stats, opt-out handling | Promotions; must respect opt-in and template rules | P2 |
| Internal staff notifications on WhatsApp: task assigned, review needed, client approved, post failed | Team uses WhatsApp more than email | P1 |
| Client approvals over WhatsApp: send preview link, buttons Approve / Request changes | Faster client sign-off | P1 |
| Telegram bot for staff (ARGG Studio Bot): my tasks, due today, submit file, approve, daily digest, alerts for failed publishes and AI budget | Free, simple bot API, no template approval | P1 |
| Telegram bot for clients: job status, receive previews, approve, request new brief | Alternative channel for clients | P2 |
| Telegram channel auto-publishing (post to client channels like other networks) | Telegram is also a publishing channel | P2 |
| Contact/CRM: unify one person across WhatsApp, Messenger, Instagram DM, Telegram; consent log | Single customer view, compliance | P2 |
| Flow builder (no-code): trigger -> condition -> send/assign/AI reply | Ops can build automations without dev | P3 |

Notes: WhatsApp Cloud API needs a Meta Business (same Business Verification as Instagram/Facebook), per-conversation pricing, and pre-approved templates for messages sent outside the 24h window. Telegram Bot API is free; create via BotFather, webhook to our server.

## 7. Finance
| Feature | Why | Pri |
|---|---|---|
| Invoice from accepted quote, VAT 15%, bKash/Nagad/bank payment, receipts | Cash | P1 |
| Retainer billing, overage for extra revisions | Have (revision count) | P2 |
| AI cost per job (OpenRouter, voice, video credits) vs price | Have (AI budget), per job view | P1 |

## 8. Admin and governance
| Feature | Why | Pri |
|---|---|---|
| Users, roles, clients, rate card, audit log | Done 2026-12-13 | - |
| Integrations page: enter API keys/tokens in UI (encrypted), health checks | No SSH needed | P1 |
| AI model routing + monthly AI budget caps per client | Cost control | P2 |
| 2FA for staff, session list, login history | Security | P2 |
| AI disclosure labels on AI-generated media (platform rules) | Compliance | P1 |

## Suggested build order
1. Social core: account connect, calendar, composer, approval, auto-publish, analytics (P1 rows of section 6).
2. Storage + review: S3/R2, frame-accurate review, delivery packs.
3. AI production: script, Bangla TTS, captions, image variants, resize, prompt library.
4. Unified inbox (social + WhatsApp) + Telegram staff bot + WhatsApp/Telegram notifications and client approvals + monthly client report.
4b. WhatsApp AI chatbot, broadcasts, comment-to-DM automation.
5. Invoices + payments.
6. P2/P3 items.

## Accounts/keys needed from ARGG
OpenRouter key, Cloudflare R2 bucket, ElevenLabs or Azure Speech, fal key, Meta developer app (Business Verified), Google Cloud project (YouTube Data API), TikTok developer app, LinkedIn app, WhatsApp Business number on Cloud API, Telegram bot token (BotFather).
