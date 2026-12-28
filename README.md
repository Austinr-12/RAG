# RAG Knowledge Base + Grounded-Answer Fine-Tune

Document Q&A with machine-checked citations: hybrid search reaches hit@5 1.000 / MRR 0.944 on a 12-question fixture (dense-only: 0.917 / 0.861), and a QLoRA fine-tune is in progress to move answer generation from a hosted API to a self-hosted 4B model.

**Status (2026-12-28):** the app is feature-complete and runs locally; it is not deployed. A chat-panel fix made on 2026-12-28 is verified by unit test, typecheck and build, and has not yet been re-tested in a browser. The fine-tune has finished Phase 0 (baselines and hardware checks) and is in Phase 1 (dataset build). No fine-tuned model exists yet.

**App stack:** Next.js 16 (App Router, Turbopack) · TypeScript · Postgres + pgvector on Supabase · Prisma 7 · Clerk auth · OpenAI (`text-embedding-3-small` + `gpt-4o-mini`) · Vercel AI SDK v7 · Tailwind 4.

**Fine-tune stack:** Python 3.12 · vLLM (serving) · TRL + PEFT + bitsandbytes (QLoRA) · base model Qwen3-4B-Instruct-2507 · Weights & Biases · Hugging Face Hub.

## What's in this repo

| Folder | What it is | Start here |
|---|---|---|
| [`rag-knowledge-base/`](./rag-knowledge-base) | The app: upload PDF / text / markdown, hybrid search, streaming chat with cited answers, retrieval and generation evals, per-user isolation and rate limits | [`rag-knowledge-base/README.md`](./rag-knowledge-base/README.md): features, setup, repo layout, security posture |
| [`rag-finetune/`](./rag-finetune) | In progress: distilling the hosted model's grounded-answer behaviour into a self-hosted 4B model with QLoRA, on a filtered synthetic dataset | [`rag-finetune/README.md`](./rag-finetune/README.md): pipeline and status. Plan: [`PLAN.md`](./rag-finetune/PLAN.md). Log: [`PROGRESS.md`](./rag-finetune/PROGRESS.md) |

The two halves meet at one file: [`rag-knowledge-base/contract/prompt-contract.json`](./rag-knowledge-base/contract/prompt-contract.json), a versioned prompt contract (sha256 `00e407e9…`) that enforces train/serve parity. The app generates it from its own prompt, citation and sampling code; the fine-tuning pipeline reads it instead of re-implementing any of it. Tests on both sides fail if it drifts, so a trained model cannot silently stop matching the app.

## Key technical decisions

- **Hybrid search with RRF.** Dense vector search (pgvector) is fused with Postgres full-text search (`ts_rank_cd`) by [Reciprocal Rank Fusion](https://plg.uwaterloo.ca/~gvcormac/cormacksigir09-rrf.pdf), because embeddings miss rare exact tokens (model codes, phone numbers) and RRF combines the two rankings without score calibration.
- **Deterministic groundedness check.** Every citation is verified in code against the retrieved chunks (known document name, verbatim quote of 200 characters or fewer) and reported as citation precision, strict and lenient. It is not an LLM judge, so the result is reproducible and costs nothing to re-run.
- **Versioned prompt contract.** One generated file holds the system prompt, golden rendered prompts, the citation rule with golden verdicts, chunking, top-K and sampling under one sha256, so training data and serving use the same inputs by construction.
- **Evals before changes.** A 12-question retrieval fixture (hit@K, MRR, mean top-1 similarity) and a generation harness that runs the production answer path give every retrieval or model change a before/after table.
- **Answer model selected by env.** Unset, chat runs on `gpt-4o-mini`; with `CHAT_BASE_URL` pointing at any OpenAI-compatible server (for example vLLM) the same route, prompt and UI run on a self-hosted model, so both can be compared on identical inputs.
- **Filtered distillation.** Teacher answers become training targets only after passing the same citation check the app uses, so the dataset does not teach the failure modes measured below.
- **Tenant isolation and abuse limits.** Every query, insert and delete is scoped by `userId`, with six rate-limit buckets and per-user quotas, because the paid embedding and chat calls sit behind public routes.

## Results

### Retrieval (12-question Aurora fixture, K=5)

| Strategy | hit@5 | MRR | mean top-1 sim |
|---|---|---|---|
| Dense-only (baseline) | 0.917 | 0.861 | 0.538 |
| **Hybrid RRF (used by the app)** | **1.000** | **0.944** | 0.531 |

Hybrid recovers the one dense-only miss (q10, a question whose wording never appears in the target chunk). One question (q12) stays at rank 3 under both strategies. The fixture is a single ~7 KB handbook (10 chunks), so this is a regression gate for retrieval changes, not a benchmark. Per-question ranks: [`eval-results.md`](./rag-knowledge-base/eval-results.md).

### Answer-generation baseline (Phase 0, 2026-10-13, n=11, contract `00e407e9`)

The 12 Aurora questions run through the production answer path; q1 is excluded because its answer appears in the system prompt's format example. Strict requires the quote to be a verbatim substring of the cited document; lenient first strips one pair of wrapping quotation marks.

| Answer model | Citation precision, strict | Citation precision, lenient | Replies with a valid citation | Format compliance | Median TTFT |
|---|---|---|---|---|---|
| `gpt-4o-mini` (hosted) | 0.0% (0 of 11 citations) | 45.5% (5 of 11) | 45.5% (5 of 11 replies) | 100% | 773 ms |
| Qwen3-4B-Instruct-2507, base (vLLM, local) | 30.0% (3 of 10 citations) | 30.0% (3 of 10) | 27.3% (3 of 11 replies) | 100% | 347 ms |
| Qwen3-4B + QLoRA | pending | pending | pending | pending | pending |

`gpt-4o-mini` wraps every quote in quotation marks, which fails the strict rule; under the lenient rule its remaining misses are wrong document names (title instead of filename) and light paraphrases. The base 4B model copies text verbatim but mostly cites the wrong document name. These failure modes are the training targets. TTFT compares a hosted API with one local 12 GB GPU, so read it as an order of magnitude. Source: [`rescore-lenient-contract.json`](./rag-finetune/results/phase0/rescore-lenient-contract.json).

### Fine-tune progress (Phase 1, dataset build)

- Corpus collected: 101 public documents in 16 libraries (104 files after splitting; 101 of the 104 files pass the quality checks), 12,735 chunks produced by the app's own ingestion code ([`corpus-report.md`](./rag-finetune/results/phase1/corpus-report.md)).
- Build pipeline implemented and unit-tested: context simulation, teacher generation with a response cache, citation repair and filters, split by library.
- Latest dry run (2026-11-06): 90 of 101 candidates kept (89.1%), up from 9 of 30 on 2026-10-23. It was mostly a replay of cached teacher answers and predates the last two filter changes, so it is not a fresh sample.
- Remaining for Phase 1 exit: hand-read of the dry run, the full 3,000-example build, the dataset card and the Hub push (the push script is not written yet).

## Architecture

```
┌─────────────────┐    upload     ┌──────────────────────────────────────┐
│  Browser (user) │  ────────▶    │  /api/documents/upload               │
│  drag & drop    │               │  ├─ auth (Clerk) + rate limit        │
└─────────────────┘               │  ├─ pdf-parse | utf8 → text          │
                                  │  ├─ recursive chunker (1000/200)     │
                                  │  ├─ OpenAI embeddings (batched 100)  │
                                  │  └─ transactional INSERT with vector │
                                  └──────────────┬───────────────────────┘
                                                 ▼
                                        ┌────────────────┐
                                        │  Postgres +    │
                                        │  pgvector      │
                                        │  (Supabase)    │
                                        └────────┬───────┘
                                                 ▲
┌─────────────────┐   question    ┌──────────────┴───────────────────────┐
│  Chat panel     │  ────────▶    │  /api/chat                           │
│  (streaming)    │               │  ├─ auth + rate limit                │
│                 │  ◀─stream──   │  ├─ embed query                      │
└─────────────────┘               │  ├─ hybrid retrieve (dense +         │
                                  │  │   Postgres full-text → RRF k=60)  │
                                  │  ├─ build prompt with numbered srcs  │
                                  │  ├─ streamText(env-selected model)   │
                                  │  └─ onFinish → persist turn to DB    │
                                  └──────────────────────────────────────┘
```

Both retrievers share one shape, `(userId, query, { k }) → chunks`; the eval harness wraps each in a `RetrieverFn`, so a new strategy can be A/B'd on the same fixture and then swapped into the chat route with a one-line import change.

## Quick start (app)

Requirements: Node 22.12+ (24 or 26 LTS recommended), a Supabase project with pgvector enabled, an OpenAI API key and a Clerk app.

```bash
git clone https://github.com/Austinr-12/RAG.git
cd RAG
git config core.hooksPath .githooks   # per clone: enables the credential-scanning pre-commit hook
cd rag-knowledge-base
npm install
npx prisma generate                   # the client is generated into a gitignored folder
cp .env.example .env                  # then fill it in, see CREDENTIALS.md
npx prisma migrate deploy
npm run dev
```

Open `http://localhost:3000`, sign up, upload a document (a test handbook is in [`test-fixtures/`](./rag-knowledge-base/test-fixtures)) and ask a question. What each `.env` value is and where it comes from: [`CREDENTIALS.md`](./rag-knowledge-base/CREDENTIALS.md). The eval commands and the model switch are in the [app README](./rag-knowledge-base/README.md); the fine-tune environment (WSL2 Ubuntu, one NVIDIA GPU) is in the [fine-tune README](./rag-finetune/README.md).

## Tests

```bash
# app, from rag-knowledge-base/
npm run lint
npx tsc --noEmit
npm test                # 155 unit tests in 16 files (2026-12-28), database and model calls mocked

# fine-tune, from rag-finetune/ with its virtualenv active
python -m pytest -q     # 74 tests (2026-12-28), no GPU or network needed
```

Both suites include a guard that fails when the prompt contract drifts. The same commands run in [CI](./.github/workflows/ci.yml) on pushes and pull requests to `main`. `npm run eval` and `npm run eval:generation` need a live database and API key and are run by hand.

## Limitations

- **Not deployed.** The app runs locally only. Intended path: Vercel + Supabase + Upstash (the rate limiter switches to Upstash by env) for the app, and a GPU host or local vLLM for the model.
- **Small eval fixture.** Retrieval and generation numbers come from 12 questions over one document; they catch regressions and do not measure general quality.
- **One-shot retrieval.** A single hybrid top-K query per question, with no reranker and no query rewriting.
- **No fine-tuned model yet.** Only the hosted and base-model baselines are measured; the QLoRA row above is pending.
- **`gpt-4o-mini` is being retired.** OpenAI's deprecations page lists it for shutdown on 2027-01-14 and names `gpt-6-luna` as the replacement. It is still the app default, the dataset teacher and the Phase 0 baseline; the replacement is an open decision and no code has changed.
- **Known ingestion issues.** The chunker drops the separator it splits on, and PDF page-joiner markers (`-- 1 of 2 --`) leak into chunks. Both will be fixed as one re-chunk before the full dataset build.

Also open: the dense leg filters by user after the approximate HNSW scan, which is untested with more than one user's data; the Python lock file is about 12 weeks old and will be upgraded as one set at a phase boundary; the base model choice is re-checked at Phase 3; no license has been chosen yet, so no `LICENSE` file is included.
