# RAG Knowledge Base + Grounded-Answer Fine-Tune

Document Q&A with machine-checked citations: on a 12-question, one-document fixture hybrid search reaches hit@5 1.000 / MRR 0.944 and dense-only 1.000 / 0.878 (n=12, measured 2027-01-01), and a QLoRA fine-tune is in progress to move answer generation from a hosted API to a self-hosted 4B model.

**Status (2027-01-01):** the app is feature-complete and runs locally; it is not deployed. A chat-panel fix made on 2026-12-28 is verified by unit test, typecheck and build, and has not yet been exercised in a browser (the database holds 0 conversations). The hosted answer model moved from `gpt-4o-mini` to `gpt-6-luna` on 2026-12-28, and the chunker was fixed the same day. The Supabase project, unreachable on 2026-12-28, was restored by the owner on 2026-12-29 and checked on 2027-01-01. On 2027-01-01 the Aurora test fixture was deleted and re-uploaded through the app's UI, so its 10 stored chunks come from the fixed chunker, and both evals were re-run on them: the retrieval eval (n=12) and the first `gpt-6-luna` generation baseline (n=12), both under [Results](#results). Other documents stored before 2026-12-28 still need re-uploading. The fine-tune has finished Phase 0 (baselines and hardware checks) and is in Phase 1 (dataset build). No fine-tuned model exists yet.

**App stack:** Next.js 16 (App Router, Turbopack) · TypeScript · Postgres + pgvector on Supabase · Prisma 7 · Clerk auth · OpenAI (`text-embedding-3-small` + `gpt-6-luna`) · Vercel AI SDK v7 · Tailwind 4.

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
- **Answer model selected by env.** Unset, chat runs on `gpt-6-luna` with reasoning effort `none`; with `CHAT_BASE_URL` pointing at any OpenAI-compatible server (for example vLLM) the same route, prompt and UI run on a self-hosted model, so both can be compared on identical inputs. Why effort `none`: `gpt-6-luna` is a reasoning model whose default effort is medium, and the API accepts a custom temperature only when effort is `none`. With it, the contract's pinned sampling (temperature 0.2, 1024 output tokens) applies and no reasoning tokens are billed. Requests to a self-hosted server carry no reasoning field.
- **Filtered distillation.** Teacher answers become training targets only after passing the same citation check the app uses, so the dataset does not teach the failure modes measured below.
- **Tenant isolation and abuse limits.** Every query, insert and delete is scoped by `userId`, with six rate-limit buckets and per-user quotas, because the paid embedding and chat calls sit behind public routes.

## Results

### Retrieval (12-question Aurora fixture, K=5)

| Strategy | hit@5 | MRR | mean top-1 sim |
|---|---|---|---|
| Dense-only (baseline) | 1.000 | 0.878 | 0.529 |
| **Hybrid RRF (used by the app)** | 1.000 | **0.944** | 0.524 |

Measured 2027-01-01, n=12 questions, on the 10 chunks the fixed chunker produces for the fixture. Both strategies find a relevant chunk in the top 5 for all 12 questions, so on this fixture hybrid's advantage is in MRR (0.944 against 0.878), not in hit@5: q10, a question whose wording never appears in the target chunk, is at rank 5 under dense-only and rank 1 under hybrid. One question (q12) stays at rank 3 under both strategies. The fixture is a single ~7 KB handbook (10 chunks), so this is a regression gate for retrieval changes, not a benchmark. Per-question ranks: [`eval-results.md`](./rag-knowledge-base/eval-results.md).

History: on the chunks from the old chunker (2026-10-13, n=12) dense-only scored hit@5 0.917 / MRR 0.861 / similarity 0.538 and missed q10, and hybrid scored 1.000 / 0.944 / 0.531. That table is archived at [`retrieval-eval-results-2026-10-13.md`](./rag-finetune/results/phase0/retrieval-eval-results-2026-10-13.md).

### Answer-generation baselines (n=11, contract `00e407e9`)

The 12 Aurora questions run through the production answer path; q1 is excluded because its answer appears in the system prompt's format example. Strict requires the quote to be a verbatim substring of the cited document; lenient first strips one pair of wrapping quotation marks.

| Answer model | Measured | Citation precision, strict | Citation precision, lenient | Replies with a valid citation | Format compliance | Median TTFT |
|---|---|---|---|---|---|---|
| `gpt-4o-mini` (hosted) | 2026-10-13, old chunks | 0.0% (0 of 11 citations) | 45.5% (5 of 11) | 45.5% (5 of 11 replies) | 100% | 773 ms |
| `gpt-6-luna` (hosted, reasoning effort `none`) | 2027-01-01, fixed chunks | 54.5% (6 of 11 citations) | 54.5% (6 of 11) | 54.5% (6 of 11 replies) | 100% | 278 ms |
| Qwen3-4B-Instruct-2507, base (vLLM, local) | 2026-10-13, old chunks | 30.0% (3 of 10 citations) | 30.0% (3 of 10) | 27.3% (3 of 11 replies) | 100% | 347 ms |
| Qwen3-4B + QLoRA | pending | pending | pending | pending | pending | pending |

The `gpt-6-luna` row is not a controlled comparison with the other two: it was measured on chunks from the fixed chunker, the others on chunks from the old one, and n=11 is tiny. `gpt-4o-mini` cannot be re-measured on the new chunks after OpenAI shuts it down on 2027-01-14.

On all 12 questions (q1 included) `gpt-6-luna` answered 12 of 12, every reply was format-compliant and carried exactly one citation, and every citation named the correct document. 6 of 12 citations were valid (50.0%), the same under the strict and the lenient rule, because this model does not wrap its quotes in quotation marks. The 6 invalid citations: 2 are verbatim but longer than the 200-character limit (q2, q7), 1 is both non-verbatim and too long (q8), and 3 are within the limit but not verbatim (q1, q5, q11), where the model dropped markdown markers such as a leading `- ` and `**` from the source text. Median time to first token was 315.5 ms and median total latency 620 ms (n=12). Raw rows: [`generation-gpt-6-luna-2027-01-01.jsonl`](./rag-finetune/results/phase0/generation-gpt-6-luna-2027-01-01.jsonl). The larger frozen baseline on the held-out test set still belongs to Phase 2.

`gpt-4o-mini` wraps every quote in quotation marks, which fails the strict rule; under the lenient rule its remaining misses are wrong document names (title instead of filename) and light paraphrases. The base 4B model copies text verbatim but mostly cites the wrong document name. These failure modes, and `gpt-6-luna`'s over-long and marker-stripped quotes, are the training targets. TTFT compares a hosted API with one local 12 GB GPU, so read it as an order of magnitude. Source for the 2026-10-13 rows: [`rescore-lenient-contract.json`](./rag-finetune/results/phase0/rescore-lenient-contract.json).

### Fine-tune progress (Phase 1, dataset build)

- Corpus collected and re-exported on 2026-12-28 with the fixed chunker: 101 public documents in 16 libraries (104 files after splitting; 100 of the 104 files pass the quality heuristics), 12,645 chunks produced by the app's own ingestion code ([`corpus-report.md`](./rag-finetune/results/phase1/corpus-report.md)). The previous export had 12,735 chunks, of which 2,412 contained a PDF page marker and 7,798 started mid-word; the new export has 0 of each.
- Build pipeline implemented and unit-tested: context simulation, teacher generation with a response cache keyed on model and sampling, citation repair and filters, split by library. Since 2026-12-28 the teacher is `gpt-6-luna` (reasoning effort `none`), the gold pool is shuffled so every library is sampled, and a filter rejects fully answerable targets that hedge (`answerable_abstained`).
- Latest dry run (2026-12-28, teacher `gpt-6-luna`, new chunks): 102 of 113 candidates kept (90.3%), all 16 libraries represented, 192 fresh teacher calls and 43 cache hits, 46 s. The cache hits are `gpt-6-luna` answers from a run minutes earlier; none come from `gpt-4o-mini`. Rejections (11 of 113): `gold_not_cited` 6, and one each of `answerable_abstained`, `quote_not_verbatim`, `partial_uncovered_not_acknowledged`, `partial_covered_part_missing` and `near_duplicate_question`. Kept by type (n=102): single 65, negative 18, two-gold 10, partial 3, multi-turn 6. Earlier dry runs used `gpt-4o-mini` on the old chunks: 90 of 101 kept (89.1%) on 2026-11-06 and 9 of 30 on 2026-10-23.
- Weak spots seen in this run: the partial type kept 3 of 5 planned candidates; the 9 `quote_shortened` repairs can leave quotes that start mid-sentence; fiction dialogue is occasionally misread.
- Remaining for Phase 1 exit: hand-read of the dry run, the full `--target 3000` build, the dataset card and the Hub push.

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

Requirements: Node 22.12+ (developed on 26 LTS), a Supabase project with pgvector enabled, an OpenAI API key and a Clerk app.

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
npm test                # 179 unit tests in 18 files (2027-01-01, Node 26.15.1), database and model calls mocked

# fine-tune, from rag-finetune/ with its virtualenv active
python -m pytest -q     # 83 tests (2026-12-28), no GPU or network needed
```

Both suites include a guard that fails when the prompt contract drifts. The same commands are defined in a [CI workflow](./.github/workflows/ci.yml) (Node 26) for pushes and pull requests to `main`; it has run on GitHub and is green on `main` for pushes through commit `5545eda`. [Dependabot](./.github/dependabot.yml) is configured for weekly npm and monthly GitHub Actions update pull requests; its TypeScript 7 pull request failed lint, as expected, and was closed, and the configuration now ignores TypeScript major versions. The Python GPU stack is upgraded by hand at a phase boundary. `npm run eval` and `npm run eval:generation` need a live database and API key and are run by hand.

## Limitations

- **Not deployed.** The app runs locally only. Intended path: Vercel + Supabase + Upstash (the rate limiter switches to Upstash by env) for the app, and a GPU host or local vLLM for the model.
- **Small eval fixture.** Retrieval and generation numbers come from 12 questions over one document; they catch regressions and do not measure general quality.
- **Baselines span two chunk versions.** The chunker was fixed on 2026-12-28 (every chunk is now a verbatim slice of the input, overlap starts on a word boundary, and PDF page-marker lines are no longer extracted). The retrieval numbers above (n=12) and the `gpt-6-luna` row (n=11) were measured on 2027-01-01 on the re-uploaded fixture's new chunks. The `gpt-4o-mini` and base-model rows (n=11, 2026-10-13) were measured on old-style chunks and have not been re-run, so the rows are not a controlled comparison. Any other document stored before 2026-12-28 was chunked by the old code and needs re-uploading.
- **Half of the default model's citations fail the check.** `gpt-6-luna` produced 6 valid citations out of 12 (50.0%, n=12, 2027-01-01). The chat route does not verify citations before showing an answer. The larger frozen baseline on the held-out test set is part of Phase 2.
- **One-shot retrieval.** A single hybrid top-K query per question, with no reranker and no query rewriting.
- **No fine-tuned model yet.** Only the `gpt-4o-mini`, `gpt-6-luna` and base-model baselines are measured; the QLoRA row above is pending.
- **Chat-panel fix not browser-tested.** The 2026-12-28 fix is verified by unit test, typecheck and build only; it has not been exercised in a browser (0 conversations in the database on 2027-01-01).

Also open: the dense leg filters by user after the approximate HNSW scan, which is untested with more than one user's data; the Python GPU stack lock file is about 12 weeks old (vLLM 0.31) and will be upgraded as one set before Phase 3; the base model stays Qwen3-4B-Instruct-2507 and is re-checked at Phase 3; two npm packages are held behind `latest` on purpose (`typescript` 5.9.3 and `prisma` 7.10.1, reasons in the [app README](./rag-knowledge-base/README.md#limitations)); the Supabase project ref is masked in the current files but remains in earlier pushed commits (it is an identifier, not a credential).

## License

[MIT](./LICENSE), Copyright (c) 2026 Austin Ramirez. The corpus documents used for the fine-tune keep their own licences (listed in [`corpus-manifest.json`](./rag-finetune/data/corpus-manifest.json)) and are not in git.
