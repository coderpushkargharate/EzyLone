# AI SEO Automation — Phase 1 Audit & Architecture (28 Nov 2026)

**Status (1 Dec 2026): AI Blog Writer built — a reduced version of Phases 5–6.** Code: `lib/seo-automation/`
(topics from §7 of BLOG-105, claims scanner, link/quality checks, de-dupe, Claude generator, runner), `SeoRun` model,
additive `Blog` fields (`origin`, `ai`, `claimsReview`), `GET/POST /api/admin/ai-blogs`, the "AI Blog Writer" panel in
Blog Manager, a weekly leased job in `lib/marketing/worker.ts` (off unless `SEO_AUTOMATION_ENABLED=true`), and the
publish gate in `app/api/blogs/[id]/status` (AI posts: claims re-scan + admin confirmation). Tests: `npm run test:ai-blog`.
Not built yet: GSC/GA4/DataForSEO keyword research, page audits, weekly report (Phases 3–4, 7–8).

*Original Phase 1 status:* Phase 1 (read-only) complete. Waiting for approval before Phase 2.
This file is the only change made in Phase 1. No application code, schema, database record, package, environment
file, SEO setting or blog was touched. Nothing was committed, pushed or deployed.

> ⚠ The GitHub repository is believed to be **public** (see §6, S2). Do not commit or push this document, or any
> GSC/GA4 output, until visibility is decided. It contains no secrets, but it describes internal controls.

Legend: **[Measured]** = read from the code/git in this audit · **[From docs]** = taken from an earlier report and
not re-verified · **[Decision]** = needs an owner/management answer.

---

## 1. What already exists [Measured]

| Area | Finding | Reuse? |
|---|---|---|
| Framework | Next.js 15.5 (App Router), React 19, TypeScript. Self-hosted `next start` (Hostinger, per code comments), not Vercel | — |
| Database | MongoDB via Mongoose 8 (`lib/db.ts`, 27 models in `lib/models/`). No SQL, no migrations tool | Yes — new collections only |
| Admin auth | `lib/auth.ts`: server-side sessions (`Session` model, cookie `__Host-ezy_session`), deny-by-default `requireAuth(req, { permission })`, roles `admin` / `employee`, per-tab permissions (`lib/adminTabs.ts`), immediate session revocation | Yes — every new route uses `requireAuth` |
| Audit log | `lib/audit.ts` → `AuditLog` model, shown in admin (`AuditLogManager`) | Yes |
| Rate limiting | `lib/rateLimit.ts` `checkRateLimit()` (in-memory, per process) | Yes |
| Admin UI | Single admin shell `app/ezyadmin/page.tsx` (2,345 lines) with grouped tabs; existing tabs **SEO & Traffic** (`SeoTrafficPanel`), **Website Health** (`SiteHealth`), **Blog Manager** | Yes — add one tab group, don't fork the shell |
| Blog system | `Blog` model with workflow `draft → pending → published / rejected / archived`, `previousSlugs` (301s), SEO fields (`seoTitle`, `seoDescription`, `focusKeyword`, `secondaryKeywords`, `canonicalUrl`, OG), unique `slug`. Transitions enforced server-side (`lib/blog.ts BLOG_TRANSITIONS`); **only `admin` can publish/reject** (`app/api/blogs/[id]/status/route.ts`); publishing runs `runSeoChecklist()` and blocks on errors; HTML sanitised (`lib/blogHtml.ts`); revalidates `/blogs`, `/sitemap.xml`, the post | **Yes — this is the one blog system. No second one.** |
| Public SEO | `app/sitemap.ts`, `app/robots.ts`, `public/llms.txt`, `lib/seo.ts`, BlogPosting JSON-LD in `app/blog/[slug]/page.tsx` | Read-only for the new module |
| Claude API | `@anthropic-ai/sdk ^0.112.3` installed. Used only by the chatbot (`lib/chatbot/llm.ts`): server-side, lazy client, 12 s timeout, 1 retry, falls back to rules. Env `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL=claude-haiku-4-5` | SDK + key yes; **separate model variable** so the chatbot isn't affected |
| Search Console | Two paths: (a) OAuth via the Google account connected in Marketing & Ads — `lib/marketing/google/reporting.ts` (`searchPerformance`, `listSitemaps`, `inspectUrl`, cached in `report_cache`), exposed at `GET /api/admin/search-console`; (b) service-account scripts `scripts/seo/gsc-report.mjs` (`GOOGLE_SA_KEY_FILE`/`GSC_SITE`) | Yes — wrap (a), keep (b) for CLI |
| GA4 | `analyticsReport()` in the same file, `GET /api/admin/ga4`, funnel events incl. `generate_lead`, `submit_application` (`docs/GA4_MEASUREMENT_PLAN.md`); script `scripts/seo/ga4-report.mjs` | Yes |
| PageSpeed | `GET /api/admin/site-health/pagespeed` (homepage only, mobile/desktop, optional `PAGESPEED_API_KEY`) | Yes — extend to a URL list |
| DataForSEO | **Not present** anywhere | New integration |
| Scheduling | In-process worker (`lib/marketing/worker.ts`, every 30 s from `instrumentation.ts`) with a Mongo **`JobLease`** (`findOneAndUpdate` lease — safe across PM2 processes); external fallback `POST /api/marketing/worker` with `x-cron-secret` | Yes — weekly SEO job = one more leased periodic job |
| GitHub Actions | `.github/workflows/weekly-seo-report.yml` (Mon 03:30 UTC = 09:00 IST), read-only, refuses Google data when the repo is public; inert until on `main` | Keep for technical checks; **don't run Google/AI data through Actions** |
| Secrets store | `lib/credentials.ts` + `lib/marketing/secrets.ts`: encrypted secrets in DB (`MARKETING_ENCRYPTION_KEY`), env overrides panel | Yes — for DataForSEO login/password |
| Tests | Plain Node scripts (`npm run test:unit`, `test:security`, `test:seo`, `test:marketing`…). No Jest/Vitest | Follow the same pattern (no new test framework) |

### SEO documents reviewed

`SEO-RECOVERY-STRATEGY`, `SEO-KEYWORD-MAPPING`, `BLOG-105-CONTENT-STRATEGY`, `CITY-BLOG-CANNIBALIZATION-REPORT`,
`CLAIMS-MANAGEMENT-REVIEW`, `CLAIMS_REVIEW`, `CLAIMS-APPROVAL-CHECKLIST`, `OLD-URL-REDIRECT-MAP`, `GSC-INTEGRATION-GUIDE`,
`GA4-INTEGRATION-GUIDE`, `GOOGLE-CREDENTIALS-SETUP`, `STAGE-2-IMPLEMENTATION-PLAN`, `STAGE-2-APPROVAL-REPORT`, `SECURITY-AUDIT`.
Key facts the new system must respect [From docs, spot-checked]:

- **One intent → one URL** keyword map (`SEO-KEYWORD-MAPPING.md`). Volume / KD / GSC position are deliberately blank: no data source is connected yet.
- **63 distinct articles** (deduplicated from the 105-topic brief), each with a primary keyword and owner page (`BLOG-105-CONTENT-STRATEGY.md §7`). This is the seed topic list for the generator.
- **Live cannibalisation already exists**: 7 posts compete with `/car-loan-topup`, 6 with `/property-loan` — undecided until GSC page data exists. The generator must not add to these groups.
- **Claims R1–R16 are all ⛔ Unverified** (24-hour approval, customer counts, ratings, "starting from" rates, "EzySEO" byline as a `Person`…). Until management decides, generated content may not repeat any of them.
- **48 redirect rows, all `approved: false`.** The new system never touches `next.config.mjs` or the redirect map.

---

## 2. Gap analysis

| Requirement | Exists | Missing |
|---|---|---|
| Admin auth, roles, audit | ✅ | New permission id `seoAutomation` |
| Blog storage + approval gate | ✅ (status workflow, admin-only publish, SEO checklist) | AI provenance, revisions, **mandatory claims review before publish**, quality report |
| Claude | ✅ SDK + key | SEO service: structured output, usage/cost tracking, output validation |
| GSC | ✅ OAuth reporting | Query/page/country/device dimensions stored as snapshots, period comparison, low-CTR & declining detection |
| GA4 | ✅ | Organic-only landing-page report joined to `generate_lead` |
| PageSpeed | ✅ homepage | Multiple URLs, stored history |
| DataForSEO | ❌ | Whole client, cache, cost ledger |
| Keyword store / clusters | ❌ (only Markdown docs) | `SeoKeyword` collection seeded from the docs |
| Claims registry | ❌ (only Markdown) | `SeoClaim` collection: approved wording + forbidden patterns |
| Duplicate / cannibalisation check | ❌ (manual reports) | Automated check against Blog + service pages + keyword map |
| Page audit | Partial (`scripts/seo-crawl.mjs`, Website Health) | Stored per-URL audit, suggestions UI |
| Weekly pipeline + report | Partial (Actions report, technical only) | Server-side leased weekly job, private report in DB |

---

## 3. Proposed architecture

```
                 Admin (ezyadmin)  ── tab group "AI SEO" (permission: seoAutomation; approve = admin only)
                        │
          /api/admin/seo/*  (requireAuth + rate limit + audit)
                        │
   ┌────────────── lib/seo-automation/ ─────────────────────────────────────┐
   │ providers/  claude.ts · gsc.ts (wraps google/reporting) · ga4.ts ·      │
   │             dataforseo.ts · pagespeed.ts   → each returns               │
   │             {status:'ok'|'not_configured'|'auth_failed'|'rate_limited'| │
   │              'error', data?}  + writes SeoApiUsage                       │
   │ research.ts      keyword opportunities, low-CTR, declining, gaps        │
   │ dedupe.ts        slug / primary-keyword / intent / similarity checks    │
   │ claims.ts        registry match + forbidden-pattern scan                │
   │ generator.ts     brief → Claude (structured JSON) → validate → draft    │
   │ audit.ts         page audits (fetch own site only)                      │
   │ weekly.ts        the 14-step pipeline, partial-failure tolerant         │
   └─────────────────────────────────────────────────────────────────────────┘
                        │
   MongoDB: existing Blog (+ additive fields)  +  new Seo* collections
                        │
   Scheduler: lib/marketing/worker.ts periodic() + JobLease "seo-weekly"
              (Mon 09:00 Asia/Kolkata), or external cron → POST /api/admin/seo/cron (secret header)
```

### Where AI drafts live — recommendation

AI output is written into the **existing `Blog` collection with `status: 'draft'`** plus additive fields, so it appears in
the Blog Manager, uses the same sanitiser, slug rules, preview and publish endpoint. Research, sources, quality report
and revisions live in `SeoDraftMeta` / `SeoRevision` keyed by `blogId`.

The publish endpoint gets **one additive rule**: if `blog.origin === 'ai'`, publishing is refused unless
`claimsReview.status === 'cleared'` **and** `qualityReview.status === 'passed'`, both set by a *human* admin
(`reviewedBy` = a real user id, never the system). Human-written posts keep today's behaviour unchanged.

Why not a separate draft collection: it would be a second blog system (preview, editor, slug, sanitiser all duplicated),
which the brief forbids.

### Approval workflow

```
AI generated (Blog.status=draft, origin=ai, generatedBy=system run id)
  → automatic checks (quality score, SEO checklist, dedupe, claims scan) — results stored, never auto-approve
  → submit for review (status=pending)
  → admin: financial claims review (each flagged sentence: keep-as-approved-wording / remove / edit)
  → admin: approve  → admin: publish now or schedule (scheduledAt; the worker publishes only rows with approvedBy set)
  Reject → status=rejected, reason stored; research history kept.  Regenerate → new revision, old one kept.
```

The system account can create drafts only. It has no code path to `pending → published`; approve/publish routes require
`role === 'admin'` from the session, and tests will prove a system/employee call is rejected.

---

## 4. Database changes (additive only — no destructive migration)

Mongoose collections are created on first write; no existing document is modified by deploying the schema.

**`Blog` — new optional fields** (existing docs unaffected; defaults keep current behaviour):
`origin: 'human'|'ai'` (default `human`) · `seoRunId` · `primaryIntent` · `claimsReview {status, reviewedBy, reviewedAt, notes}` ·
`qualityReview {status, score, reviewedBy, reviewedAt}` · `approvedBy` · `approvedAt` · `scheduledAt` · `generatedBy`.
Index: `{ origin:1, status:1 }`, `{ focusKeyword:1 }`.

**New collections**

| Collection | Purpose | Key fields / indexes |
|---|---|---|
| `SeoKeyword` | One row per keyword × location | `keyword`, `location` (`IN`/`Odisha`/city), `intent`, `role` primary/secondary, `volume`+`volumeSource`+`volumeDate` (null when unknown), `difficulty`+source, `targetUrl`, `clusterId`, `priority`, `status`. Unique `{keyword, location}` |
| `SeoKeywordCluster` | Intent clusters, one owner URL each | unique `ownerUrl + intent` |
| `SeoDraftMeta` | Brief, sources (URL + verified date), FAQ, internal-link suggestions, image brief, checklist, dedupe + claims results | `blogId` unique |
| `SeoRevision` | Every content version | `blogId`, `rev`, `content`, `diffSummary`, `author` (user or run id) |
| `SeoClaim` | Claims registry | `code` (R1…), `approvedWording`, `forbiddenPatterns[]`, `status` approved/unverified, `approvedBy`, `date` |
| `SeoRun` | Each weekly / manual run | unique `runId`, `type`, `status`, per-step results, `shortfallReason` |
| `SeoSnapshot` | Stored GSC/GA4/PSI pulls for comparisons | `{source, dimension, periodStart, periodEnd}` |
| `SeoAudit` | Per-URL page audit result | `url`, `checkedAt`, issues[] |
| `SeoReport` | Weekly report (private, admin only) | `runId`, sections, `measured` vs `unavailable` flags |
| `SeoApiUsage` | Calls, tokens, estimated cost, errors (no payloads, no secrets) | `{provider, day}` |
| `SeoIntegrationState` | Last success / last error (sanitised) per provider | `provider` unique |

Seed: `SeoKeyword`/`SeoKeywordCluster` from `SEO-KEYWORD-MAPPING.md` + the 63 rows of `BLOG-105 §7`; `SeoClaim` R1–R16 as
`unverified`. Seeding is a separate, explicit admin action, never automatic on deploy.

---

## 5. Integrations, environment variables, credentials

Existing names are kept. New names only where nothing exists. Nothing goes into `NEXT_PUBLIC_*`.

| Integration | Variables | Present in `.env.example` | Credential status today |
|---|---|---|---|
| Claude | `ANTHROPIC_API_KEY` (existing) · **new** `SEO_ANTHROPIC_MODEL` (default `claude-opus-5-5`; chatbot keeps `ANTHROPIC_MODEL`) · **new** `SEO_AI_MONTHLY_BUDGET_USD` | key yes, rest no | Unknown whether a key is set in production — I did not read `.env.local` |
| GSC | OAuth connection (Marketing & Ads) **or** `GOOGLE_SA_KEY_FILE` / `GOOGLE_SA_KEY_JSON` + `GSC_SITE` | yes | **Not connected** — no GSC access as of 28 Nov 2026 |
| GA4 | same Google auth + `GA4_PROPERTY_ID` | yes | **Not connected** |
| PageSpeed | `PAGESPEED_API_KEY` (optional) | yes | Empty per earlier report; works keyless at low volume |
| DataForSEO | **new** `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD` (or the encrypted panel) | no | **No account** |
| Automation | **new** `SEO_AUTOMATION_ENABLED=false`, `SEO_WEEKLY_BLOG_TARGET=5`, `SEO_DEFAULT_COUNTRY=IN`, `SEO_DEFAULT_REGION=Odisha`, `SEO_CRON_SECRET`, `SEO_REPORT_EMAIL` | no | — |

Missing-credential behaviour: every provider reports `not_configured` and the pipeline continues with what's available.
Without GSC **and** DataForSEO, the weekly job still runs, but drafts are generated only from the approved 63-topic list
and every volume/difficulty field stays empty and labelled "Not available". No figure is estimated.

GSC limits that the UI will state honestly: country is available as a dimension; **state/city is not**. "Odisha
performance" can only mean queries/pages containing Odisha or city terms, never Odisha-located searchers.

---

## 6. Security findings

| # | Finding | Status | Action needed |
|---|---|---|---|
| S1 | **DeepSeek API key** was hard-coded in `components/VoiceAssistant.tsx` from `e0e71da` (21 May) to `a5d558f` (18 Jun 2026) and shipped in the browser bundle [From docs; git history confirms those commits touch DeepSeek] | Removed from current code (no match in the working tree outside docs) [Measured]. **Still in public git history.** Revocation **cannot be verified from the repo** | Owner: confirm the key is revoked in the DeepSeek dashboard. It is not used by, and will not be reused in, this project. History rewrite only with your explicit authorisation (optional once revoked) |
| S2 | **Stage 2 docs were pushed to the public remote.** `origin/feature/marketing-automation` (commit `30c5685`) contains `SECURITY-AUDIT.md`, `CLAIMS-MANAGEMENT-REVIEW.md`, `GSC-INTEGRATION-GUIDE.md`, `GOOGLE-CREDENTIALS-SETUP.md`, etc. The Stage 2 report recommended **not** pushing them while the repo is public [Measured] | Open | Decide repository visibility (private recommended). I could not check visibility (`gh` CLI is not installed) |
| S3 | `.env`, `.env*.local` are git-ignored; only `.env.example` is tracked; no service-account JSON or key file is tracked [Measured] | OK | — |
| S4 | `ANTHROPIC_API_KEY` is read only in server code (`lib/chatbot/llm.ts`) [Measured] | OK | Phase 9 adds a build-bundle scan for key patterns |
| S5 | `checkRateLimit` is in-memory: per process, reset on restart | Acceptable for admin routes | Use a DB lease for "run now" buttons so two admins can't start parallel paid runs |
| S6 | Prompt-injection surface: competitor/SERP text and fetched pages go into prompts | Design risk | Treat as data, never as instructions; output goes through schema validation + claims scan; AI never has write tools |

---

## 7. Risks

| Risk | Mitigation |
|---|---|
| Google "scaled content abuse" / YMYL quality: 5 AI posts a week on a finance site can hurt rankings | Human approval mandatory; quality bar from `BLOG-105 §5`; no city-swap pages; fewer than 5 when topics aren't genuinely distinct (shortfall reported) |
| AI repeats unverified claims (24 h approval, rates, customer counts) | Claims registry + forbidden-pattern scan blocks submission; mandatory human claims review on AI posts |
| Worsening existing cannibalisation (top-up, property) | Dedupe refuses topics whose primary keyword/intent is owned by a service page or an existing post; recommends "optimise existing page" instead |
| Generating without data (no GSC/DataForSEO yet) | First weeks limited to the curated 63-topic list; all metrics shown "Not available" |
| Runaway API cost | Monthly budget cap, per-run token cap, usage ledger, `SEO_AUTOMATION_ENABLED=false` by default |
| Private GSC/GA4 data leaking via the public repo | Reports stored in MongoDB only; never in Actions artifacts, commits or docs |
| Admin shell is one 2,345-line file | New UI lives in its own components under `components/admin/seo/`; the shell gets only tab entries |
| Blog bylines / schema: "EzySEO" typed as `Person` (R16) | AI posts use "EzyLoan Editorial Team" (Organization) + reviewing admin recorded internally; no invented authors |

---

## 8. Phased plan

| Phase | Scope | Output |
|---|---|---|
| 2 | Schemas (additive), env validation, `seoAutomation` permission, provider status contract | Models + `check:env` update, no UI |
| 3 | Providers: Claude service (structured output, retries, usage), GSC/GA4 wrappers over existing code, DataForSEO client + cache, PageSpeed multi-URL. Integrations status screen | `/api/admin/seo/integrations` (+ `/test`) |
| 4 | Keyword engine: seed from docs, GSC opportunities (low CTR, declining, position 8–20), DataForSEO when configured, clustering | Keyword Research tab |
| 5 | Generator + dedupe + claims scan | Blog Generator tab, drafts in Blog Manager |
| 6 | Approval queue: claims review, quality review, revisions/compare, schedule, audit trail; publish-gate rule for AI posts | Approval Queue tab |
| 7 | Page audit + technical monitoring (own site only) | SEO Audit / Page Optimisation tabs (suggestions only) |
| 8 | Weekly leased job (Mon 09:00 IST) + private weekly report | Overview + Reports tabs |
| 9 | Tests (mocked providers, auth/permission, publish-gate, cron auth, bundle secret scan), lint, typecheck, build | Test report with real results |
| 10 | `AI-SEO-AUTOMATION-SETUP-GUIDE.md`, `…-IMPLEMENTATION-REPORT.md`, deployment checklist | Docs |

Competitor analysis (DataForSEO) is in Phase 4 but stays disabled until DataForSEO is configured.
Packages: none expected beyond what's installed (Anthropic SDK and `jsonwebtoken` for Google are already present). Any
new package would be proposed first.

---

## 9. Estimated running costs

**Claude** (list prices as of Nov 2026: Opus 5.5 $4 / $20 per million input/output tokens; Sonnet 5.5 $2 / $10).
Assumption per draft: ~25k input tokens (brief, keyword map, claims registry, existing titles) and ~10k output tokens
(article + JSON metadata + thinking). Plus research/clustering/report ~150k input and 20k output per week.

| Model | Per draft | Per week (5 drafts + research) | Per month |
|---|---|---|---|
| Opus 5.5 (recommended for drafts) | ≈ $0.30 | ≈ $2.5 | ≈ $10–12 |
| Sonnet 5.5 | ≈ $0.15 | ≈ $1.3 | ≈ $5–6 |

These are estimates from token assumptions, not measurements. Prompt caching of the stable context lowers them further.
Regenerations add cost per click; the usage ledger will show actual spend.

**Google Search Console, GA4 Data API, PageSpeed Insights:** no charge, within Google's quotas.
**DataForSEO:** pay-as-you-go with a minimum deposit; per-request prices vary by endpoint. I haven't verified current
prices, so I'm not giving a figure. Check their pricing page before signing up. The system will cache results and cap monthly spend.

---

## 10. Decisions needed before Phase 2 [Decision]

1. **Repository visibility** (S2): make it private? Until then nothing from this work is pushed.
2. **DeepSeek key** (S1): confirm it's revoked.
3. **Draft storage**: approve "AI drafts in the existing `Blog` collection with `origin: 'ai'` + additive fields" (§3).
4. **Claude model for drafts**: Opus 5.5 (quality) or Sonnet 5.5 (half the cost).
5. **DataForSEO**: sign up now, or build it disabled and run on the 63-topic list + GSC first?
6. **Google access**: which path — OAuth connection in Marketing & Ads (already built) or service account?
7. **Business loan** (keyword map row 14): offered or not? Until decided, no business-loan content.
8. **Who reviews claims**: the admin users who may clear the financial-claims review (could be narrower than "any admin").
