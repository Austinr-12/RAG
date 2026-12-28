# rag-knowledge-base

The application half of this repository: a Next.js app that ingests documents, retrieves with hybrid search (dense vectors + Postgres full-text, fused with RRF) and streams answers whose citations can be checked mechanically against the retrieved chunks.

For the project overview, the headline results and how this app relates to the fine-tuning work in [`../rag-finetune`](../rag-finetune), start at the [root README](../README.md). This file is the detailed reference for the app: setup, features, layout, security, limitations.

**Stack:** Next.js 16 (App Router, Turbopack) · React 19 · TypeScript · Postgres + pgvector on Supabase · Prisma 7 · Clerk auth · OpenAI (`text-embedding-3-small` for embeddings, `gpt-6-luna` as the default answer model) · Vercel AI SDK v7 · Tailwind 4.

**Status (2026-12-28):** feature-complete for its scope, runs locally, not deployed. The chat-panel fix of 2026-12-28 is verified by unit test, typecheck and build, not yet re-tested in a browser. On the same day the default answer model moved from `gpt-4o-mini` (shut down by OpenAI on 2027-01-14) to `gpt-6-luna`, and the chunker and PDF extraction were fixed, so documents stored before then need re-uploading. The Supabase project was unreachable that day (the free tier pauses idle projects), so nothing that needs the database was run: the evals have not been repeated on the new chunks or the new model, see [Limitations](#limitations).

---

## Key technical decisions

- **Hybrid search with RRF.** Dense vector search (pgvector, cosine) and Postgres full-text search (`ts_rank_cd`) each return 3×K candidates, fused with [Reciprocal Rank Fusion](https://plg.uwaterloo.ca/~gvcormac/cormacksigir09-rrf.pdf) (k=60). Why: dense search misses rare literal tokens (model codes, phone numbers, product names) that full-text search finds.
- **Retrieval eval with a baseline.** A 12-question fixture scored with hit@K, MRR and mean top-1 similarity. Every retrieval strategy is run on the same fixture and the before/after table is checked in ([`eval-results.md`](./eval-results.md)). Why: a retrieval change without a baseline number is a guess.
- **Deterministic groundedness check.** The citation format is an executable spec (`src/lib/rag/citations.ts`): each citation is parsed and checked for a known document name and a verbatim quote of at most 200 characters from a retrieved chunk. It reports citation precision under two rules: strict (the quote as written must appear in a chunk) and lenient (one pair of wrapping quotation marks is stripped first). It is a string check, not an LLM judge. `npm run eval:generation` runs the app's answer path and applies it to every reply.
- **Versioned prompt contract (sha256) for train/serve parity.** `contract/prompt-contract.json` is generated from the app's own prompt, citation and sampling code, and `npm test` fails if it goes stale. The fine-tuning pipeline reads this file and does not re-implement any of it.
- **Answer model selected by env.** Unset, the app answers with `gpt-6-luna` at reasoning effort `none`, which keeps the pinned sampling in force (see [Swap the answer model](#swap-the-answer-model)). Setting `CHAT_BASE_URL` points the same route, prompt and UI at any OpenAI-compatible Chat Completions server (for example vLLM serving a self-hosted model).
- **Per-user scoping on every query.** Every read, insert and delete filters by `userId`; ids that are missing and ids that belong to another user get the same 404.

## Retrieval quality

Aurora fixture, n=12 questions, K=5, one document of about 7 KB (10 chunks):

| Strategy | n | hit@5 | MRR | mean top-1 sim |
|---|---|---|---|---|
| Dense-only (baseline) | 12 | 0.917 | 0.861 | 0.538 |
| **Hybrid RRF (used by the chat route)** | 12 | **1.000** | **0.944** | 0.531 |

Hybrid recovers the one dense-only miss (q10, a question whose wording never appears in the target chunk). One question (q12) stays at rank 3 under both strategies. The fixture is a single small handbook, so this is a regression gate for retrieval changes, not a benchmark. Per-question ranks are in [`eval-results.md`](./eval-results.md); re-run with `npm run eval`. These numbers were measured on 2026-10-13 with chunks from the old chunker and have not been re-run since the chunker fix of 2026-12-28.

Answer generation was measured once, on 2026-10-13, with the same Aurora questions (q1 excluded, n=11, contract `00e407e9`): `gpt-4o-mini` reached 45.5% citation precision under the lenient rule and 0% under the strict rule; the Qwen3-4B-Instruct-2507 base model reached 30% / 30%. These are the baselines the fine-tune in [`../rag-finetune`](../rag-finetune) is meant to improve. The default answer model has since changed to `gpt-6-luna`; its baseline has not been measured yet and belongs to Phase 2 of the fine-tune plan. The raw records are in `../rag-finetune/results/phase0/`.

---

## Features

**Ingestion**
- Upload PDF, `.txt`, `.md`, `.markdown` (up to 10 MB) by drag and drop
- Recursive chunker (at most 1000 characters, at most 200 overlap), hand-written, no splitter dependency. Every chunk is a verbatim slice of the input, so sentence-ending punctuation, newlines and lists survive; the overlap starts on a word boundary; run time is linear on large files
- PDF text is extracted without pdf-parse's page-marker lines (`-- 1 of 12 --`)
- OpenAI embeddings in batches of 100 chunks, at most 4 batches in flight
- One multi-row `INSERT` with a `::vector` cast, inside a transaction, so a failed upload leaves no orphan `Document`

**Chat**
- Streaming answers with the AI SDK's `streamText` and `useChat`
- Pinned sampling (temperature 0.2, 1024 output tokens), so every provider and every offline eval generates the same way. The hosted default, `gpt-6-luna`, is called with reasoning effort `none` so that it accepts this temperature
- Citations rendered as cards by a small line-by-line parser (no Markdown library)
- When nothing is retrieved on the first turn, a fixed "not in your documents" reply is returned without a model call
- Messages are saved to `Conversation` and `Message` tables and loaded on page open. The reply is saved even if the browser disconnects mid-stream, which also means that after Stop the full answer is still generated and saved
- "New chat" starts a fresh conversation; older ones stay in the database and can be deleted through the API
- Conversations are titled from the first user message

**Security**
- Clerk session required for `/dashboard/*` and `/api/*`
- Per-user rate limits: 5 uploads/min · 50 uploads/day · 10 chats/min · 200 chats/day · 60 reads/min · 10 new conversations/min
- Per-user quotas: 100 documents max · 500 chunks max per file · 500 conversations max · 2,000 characters per chat message
- The chunk cap is enforced before the embedding call, so an oversized upload is rejected before it costs anything
- Error responses are sanitized; stack traces stay in the server log
- Ids in requests are shape-checked before they are used in a query
- Security headers on every route (`next.config.ts`): `Content-Security-Policy: frame-ancestors 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and a `Permissions-Policy` that disables camera, microphone and geolocation
- Rate limiter is in-memory by default and switches to Upstash Redis when both `UPSTASH_REDIS_REST_*` variables are set (`src/lib/security/rateLimit.ts`)

---

## Architecture

```
┌─────────────────┐    upload     ┌──────────────────────────────────────┐
│  Browser (user) │  ────────▶    │  /api/documents/upload               │
│  drag and drop  │               │  ├─ auth (Clerk) + rate limit        │
└─────────────────┘               │  ├─ pdf-parse | utf8 → text          │
                                  │  ├─ recursive chunker (1000/200)     │
                                  │  ├─ OpenAI embeddings (batches of    │
                                  │  │   100)                            │
                                  │  └─ transactional INSERT with vector │
                                  └──────────────┬───────────────────────┘
                                                 ▼
                                        ┌────────────────┐
                                        │  Postgres +    │
                                        │  pgvector      │
                                        │  (Supabase)    │
                                        └────────┬───────┘
                                                 ▲
┌─────────────────┐    question   ┌──────────────┴───────────────────────┐
│  Chat panel     │  ────────▶    │  /api/chat                           │
│  (streaming)    │               │  ├─ auth + rate limit                │
│                 │  ◀──stream─── │  ├─ embed query                      │
└─────────────────┘               │  ├─ hybrid retrieve (dense + FTS     │
                                  │  │   → RRF k=60)                     │
                                  │  ├─ build prompt with numbered srcs  │
                                  │  ├─ streamText(env-selected model)   │
                                  │  └─ onFinish → persist turn to DB    │
                                  └──────────────────────────────────────┘
```

FTS is Postgres full-text search ranked with `ts_rank_cd` (cover density). It is not BM25.

Both retrievers share one shape, `(userId, query, { k }) → chunks`. The eval harness wraps each in a `RetrieverFn`, so a new strategy can be compared on the same fixture and then swapped into the chat route with a one-line import change.

---

## Setup

Requirements: Node 22.12+ (developed on 26 LTS), a Supabase project with pgvector enabled, an OpenAI API key, a Clerk app.

```powershell
git clone https://github.com/Austinr-12/RAG.git
cd RAG
git config core.hooksPath .githooks   # enables the credential pre-commit hook (per clone)
cd rag-knowledge-base
npm install
npx prisma generate                   # the client is generated into a gitignored folder
cp .env.example .env
# fill in .env; CREDENTIALS.md says what each value is and where it comes from
npx prisma migrate deploy
npm run dev
```

Open `http://localhost:3000`, sign up, upload a document at `/dashboard/documents` (a test document is in `test-fixtures/`), then ask about it at `/dashboard/chat`.

Notes:
- `npx prisma generate` does not need the database. `npx prisma migrate deploy` does, and reads `DIRECT_URL`.
- The `0_init` migration enables the extensions Supabase turns on by default. The app itself only uses `vector`.
- The retrieval indexes (GIN full-text and HNSW vector) are created by a hand-written migration, `prisma/migrations/20260910194500_add_retrieval_indexes`, and do not appear in `schema.prisma`.

### Tests and evals

```powershell
npm test
# 170 unit tests in 17 files (2026-12-28, Node 26.15.1), no database or network needed:
# chunking, extraction (text and PDF), embedding batching, ingestion, RRF and query building,
# prompt, citations, model switch, prompt-contract guard, chat transport,
# chat-history sanitizer, persistence, eval metrics and runner, rate limiter,
# user bootstrap

npm run lint
npx tsc --noEmit

npm run eval
# retrieval: runs every strategy on the fixture and writes eval-results.md

npm run eval:generation
# generation: runs the app's answer path (hybrid retrieval → prompt → model)
# for every question and writes eval-output/*.jsonl with latency, token usage and
# a per-citation verdict (known document? verbatim quote? within 200 characters?)
```

Both evals need the live database and an OpenAI key, and use the Aurora questions, so upload `test-fixtures/aurora-notebook-handbook.md` to your account first.

The GitHub Actions workflow at `../.github/workflows/ci.yml` runs lint, typecheck and the unit tests for this app on Node 26 (and pytest for `../rag-finetune`) on pushes and pull requests to `main`. It uses no secrets. It has not run on GitHub yet, because nothing has been pushed since it was added. `../.github/dependabot.yml` asks for weekly npm update pull requests for this app and monthly ones for GitHub Actions.

### Swap the answer model

Chat runs on `gpt-6-luna` unless `CHAT_BASE_URL` is set (`CHAT_MODEL` in `src/lib/rag/prompt.ts`, wrapped in `src/lib/rag/model.ts`). It is a reasoning model whose default effort is medium, and it accepts a custom temperature only at effort `none`: at any other effort the AI SDK's OpenAI provider drops the pinned temperature with a warning, and a direct API call is rejected. `model.ts` therefore sets reasoning effort `none` on the hosted default. The pinned sampling then applies and no reasoning tokens are billed. Requests to a custom server are unchanged and carry no reasoning field. To answer with a self-hosted OpenAI-compatible server (for example vLLM):

```powershell
# .env
CHAT_BASE_URL="http://localhost:8000/v1"   # must include /v1
CHAT_MODEL_ID="rag-grounded"               # the name the server serves
CHAT_MAX_HISTORY_CHARS=16000               # optional: fit an 8k-token context
```

Embeddings stay on OpenAI either way. Do not use `OPENAI_BASE_URL` for this: the embeddings client reads it too (details in `src/lib/rag/model.ts`). Run `npm run eval:generation` once per provider to compare them on identical inputs.

### The prompt contract

`contract/prompt-contract.json` is generated from the code (`npm run export:contract`) and describes exactly what the chat model receives and must produce: the system prompt, golden rendered prompts, the citation rule with golden verdicts, chunking, top-K and sampling, all under one `sha256` (currently `00e407e9…`). The fine-tuning pipeline in `../rag-finetune` reads this file and does not re-implement any of it, and `npm test` fails if the file goes stale, so a prompt change cannot silently invalidate a trained model. `npm run export:corpus -- --in <docs> --out <chunks.jsonl>` chunks a folder of documents with the app's own ingestion code for the same reason.

---

## Repo layout

```
rag-knowledge-base/
├─ src/
│  ├─ app/
│  │  ├─ api/
│  │  │  ├─ chat/route.ts               retrieval, streaming answer, persistence
│  │  │  ├─ conversations/              list, create, read, delete chat history
│  │  │  └─ documents/                  list, delete; upload/route.ts ingests
│  │  ├─ dashboard/                     protected pages (documents, chat)
│  │  ├─ (auth)/                        sign-in and sign-up (Clerk)
│  │  ├─ page.tsx                       landing page
│  │  ├─ layout.tsx                     nav shell
│  │  ├─ icon.svg                       favicon, matches the nav brand mark
│  │  └─ globals.css                    Tailwind and design tokens
│  ├─ components/
│  │  ├─ chat/                          ChatPanel, MessageBubble, chatTransport
│  │  └─ documents/                     DocumentsPanel, FileUpload, DocumentList
│  ├─ lib/
│  │  ├─ api/guards.ts                  requireUser, 401/429 helpers, id validation
│  │  ├─ auth/getOrCreateUser.ts        Clerk session → Prisma User row
│  │  ├─ chat/
│  │  │  ├─ messageText.ts              text of a UI message
│  │  │  ├─ persistence.ts              Conversation and Message helpers
│  │  │  └─ sanitize.ts                 bounds client-supplied history
│  │  ├─ eval/                          question fixture, metrics, runner
│  │  ├─ rag/
│  │  │  ├─ chunking.ts                 recursive splitter, verbatim slices
│  │  │  ├─ citations.ts                citation format spec: parse and verify quotes
│  │  │  ├─ contract.ts                 builds the prompt contract (pure)
│  │  │  ├─ embeddings.ts               OpenAI batching
│  │  │  ├─ extract.ts                  pdf-parse and text passthrough, mime inference
│  │  │  ├─ hybrid.ts                   dense + full-text with RRF (used by chat)
│  │  │  ├─ ingest.ts                   chunk, embed, insert in one transaction
│  │  │  ├─ model.ts                    env-selected chat model (OpenAI or custom)
│  │  │  ├─ prompt.ts                   system prompt, prompt builder, pinned sampling
│  │  │  ├─ retrievalConfig.ts          top-K default (dependency-free)
│  │  │  └─ retrieve.ts                 dense search (baseline, shared by hybrid)
│  │  ├─ security/rateLimit.ts          limits, quotas, in-memory or Upstash limiter
│  │  ├─ openai.ts                      client singleton
│  │  └─ prisma.ts                      client singleton with the PrismaPg adapter
│  ├─ generated/prisma/                 generated client (gitignored)
│  └─ proxy.ts                          Clerk middleware (Next 16 name for middleware.ts)
├─ prisma/
│  ├─ schema.prisma                     User, Document, Chunk, Conversation, Message
│  └─ migrations/                       versioned SQL, including the retrieval indexes
├─ scripts/
│  ├─ eval.ts                           CLI: dense vs hybrid, writes eval-results.md
│  ├─ eval-generation.ts                CLI: the app's answer path per question → JSONL
│  ├─ export-contract.ts                writes contract/prompt-contract.json
│  ├─ export-corpus.ts                  docs folder → chunks.jsonl with the app's ingestion
│  ├─ debug-retrieve.ts                 top-K dump for a single query
│  ├─ test-extract.ts                   manual PDF/.txt extraction check (not in npm test)
│  └─ lib/resolveUser.ts                shared user lookup for the CLIs
├─ contract/prompt-contract.json        generated: what any answer model gets and must produce
├─ test-fixtures/                       sample document for ingestion and the evals
├─ eval-results.md                      checked-in retrieval eval output
├─ prisma.config.ts                     Prisma CLI config (reads DIRECT_URL)
├─ next.config.ts                       security headers
├─ vitest.config.mts                    unit test config
├─ .env.example                         every variable the app reads, no real values
├─ CREDENTIALS.md                       where each secret lives and how to rotate it
└─ AGENTS.md                            note for coding agents about Next 16 differences
```

Unit tests sit next to the code they cover as `*.test.ts`.

---

## Security posture

Two concerns: unauthorized access to another user's data, and spam or cost abuse.

- **In place:** rate limits (six buckets); per-user document, chunk and conversation caps; sanitized error responses; typed 401 responses; filename length cap; id shape validation; per-user scoping on every database query; security headers (clickjacking, MIME sniffing, referrer, camera/microphone/geolocation disabled); only verified email addresses are stored or used to relink an account.
- **Deferred:** no `script-src` Content Security Policy yet (Next's inline bootstrap and Clerk's scripts need nonce plumbing); no pagination on `GET /api/documents` (rate-limited and capped at 100 documents); no memory bound on PDF parsing beyond the 10 MB upload limit.
- **Reviewed, no change needed:** raw SQL is parameterized; Clerk session cookies are SameSite; React escapes all user-rendered strings.

Per-user scoping was checked by code review. The unit tests mock the database, so there is no automated cross-tenant test against a real one.

Credentials: [`CREDENTIALS.md`](./CREDENTIALS.md) lists every secret and how to rotate it. The repository's pre-commit hook (`../.githooks/pre-commit`) refuses commits containing key-shaped strings, once enabled with `git config core.hooksPath .githooks`.

---

## Limitations

- **Not deployed.** There is no live URL. The intended path is Vercel for the app, Supabase for Postgres and Upstash for rate limiting; the Upstash backend is covered only by unit tests against a stubbed API.
- **The current default model has no measured baseline.** The default moved from `gpt-4o-mini` to `gpt-6-luna` on 2026-12-28. The generation eval needs the database, which was unreachable that day, so no `gpt-6-luna` numbers exist yet; the measurement belongs to Phase 2 of the fine-tune plan.
- **Stored documents and eval numbers predate the chunker fix.** Documents already in a database were chunked by the old code (separators dropped, PDF page markers left in) and need re-uploading to get the fixed chunks. The checked-in retrieval numbers ([`eval-results.md`](./eval-results.md), 2026-10-13, n=12) and the generation baseline (n=11) were measured on old-style chunks and have not been re-run.
- **Chat-panel fix not browser-tested.** The 2026-12-28 fix is verified by unit test, typecheck and build only.
- **Small eval fixture.** Retrieval is measured on 12 questions over one 10-chunk document belonging to one user. It catches regressions; it says little about large or multi-user corpora.
- **Citation precision is low on the measured baseline** (45.5% lenient, 0% strict, n=11, measured 2026-10-13 with the previous default, `gpt-4o-mini`). The app renders citations and the eval checks them offline, but the chat route does not verify citations before showing an answer.
- **Dense search recall with several users is unverified.** The user filter is applied after the approximate HNSW scan, so with many users' chunks in one index a user could get fewer dense candidates than requested. Not yet measured; the eval has a single user.
- **No reranking stage.** Retrieval is one hybrid pass.
- **In-memory rate limits by default.** Correct for one process; a multi-instance deploy needs the Upstash variables.
- **No conversation list in the UI.** History is stored per user, but the UI shows only the most recent conversation and a "New chat" button.
- **`npm audit` reports 4 high-severity advisories** (as of 2026-12-28), all in packages used by the Prisma CLI's own tooling (`effect`, `mysql2`), with no fix available within Prisma 7.
- **Two packages are held behind `latest` on purpose** (as of 2026-12-28): `typescript` stays at 5.9.3 because TypeScript 7 is not supported by typescript-eslint and `eslint-config-next`, and `prisma` stays at 7.10.1 because the npm `latest` tag is Prisma 8, a different product line. ESLint 10, dotenv 18 and `@types/node` 26 are adopted. `package.json` still declares `engines.node >=22.12`; development and CI use Node 26.

License: MIT, see [`../LICENSE`](../LICENSE).

---

## Learn-log

Breaking changes hit while building this, and what resolved them:

- **AI SDK OpenAI provider v4:** `openai("model")` targets the Responses API (`/v1/responses`). Self-hosted OpenAI-compatible servers implement Chat Completions, so a custom `baseURL` needs `createOpenAI({ baseURL, apiKey }).chat("model")`. Also, `createOpenAI()` without an explicit `apiKey` falls back to `OPENAI_API_KEY`, so always pass one or the real key goes to the custom host.
- **AI SDK 7 `useChat`:** extra request fields are no longer a top-level `body` option; they belong to the transport (`new DefaultChatTransport({ api, body })`). A type cast had hidden this, so the chat client was not sending `conversationId`. Fixed on 2026-12-28 with a small transport factory and a unit test on the request body.
- **AI SDK 7, other changes:** `convertToModelMessages` became async; `useChat` dropped `input` / `handleInputChange` / `handleSubmit`, so the caller manages input state and calls `sendMessage({ text })`; `.toDataStreamResponse()` became `.toUIMessageStreamResponse()`.
- **Next 16** renamed `middleware.ts` to `proxy.ts`. In Clerk 7, `<SignedIn>` became `<Show when="signed-in">` and `auth.protect()` is async.
- **Prisma 7** moved `url` / `directUrl` out of `schema.prisma` into `prisma.config.ts`, needs `@prisma/adapter-pg`, and imports `PrismaClient` from a generated path, not from `@prisma/client`. As of 2026-12 the `latest` tag of the `prisma` npm package points at 8.x, a different product line, so install with an explicit 7.x version.
- **`gpt-6-luna` is a reasoning model:** its default reasoning effort is medium, and the Chat Completions API rejects a custom `temperature` unless the effort is `none` (HTTP 400, seen on a live call from the dataset pipeline on 2026-12-28). It also rejects `max_tokens`; the cap has to be sent as `max_completion_tokens`, and that cap counts reasoning tokens. In this app the failure is quieter: `@ai-sdk/openai` drops the temperature and emits a call warning. Setting effort `none` (in `src/lib/rag/model.ts`) restores the pinned temperature 0.2 and leaves the whole 1024-token cap for the answer.
- **Postgres full-text:** `websearch_to_tsquery` AND-joins terms, which misses too often on natural-language questions. `buildTsQuery` in `src/lib/rag/hybrid.ts` sanitizes the terms and OR-joins them.
- **Supabase free tier** pauses idle projects; the pooler then answers with a "tenant not found" error. Restoring the project and restarting the dev server clears it. A restore can also invalidate the database password (see `CREDENTIALS.md`).
