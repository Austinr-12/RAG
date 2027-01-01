# RAG Knowledge Base + Grounded-Answer Fine-Tune

Document Q&A with machine-checked citations: on a 12-question, one-document fixture hybrid search reaches hit@5 1.000 / MRR 0.944 and dense-only 1.000 / 0.878 (n=12, measured 2027-01-01), and a QLoRA fine-tune is in progress (its 3,527-example training dataset was built on 2027-01-01) to move answer generation from a hosted API to a self-hosted 4B model.

**Status (2027-01-01):** the app is feature-complete and runs locally; it is not deployed. A chat-panel fix made on 2026-12-28 was confirmed in a browser by the owner on 2027-01-01: questions about the re-uploaded Aurora fixture got cited answers and the conversation persisted. The hosted answer model moved from `gpt-4o-mini` to `gpt-6-luna` on 2026-12-28, and the chunker was fixed the same day. The Supabase project, unreachable on 2026-12-28, was restored by the owner on 2026-12-29 and checked on 2027-01-01. On 2027-01-01 the Aurora test fixture was deleted and re-uploaded through the app's UI, so its 10 stored chunks come from the fixed chunker, and both evals were re-run on them: the retrieval eval (n=12) and the first `gpt-6-luna` generation baseline (n=12), both under [Results](#results). Other documents stored before 2026-12-28 still need re-uploading. Sign-in is now checked in each dashboard page and each API route and no longer by a path matcher in `proxy.ts` (commit `91acf1e`). The fine-tune has finished Phase 0 (baselines and hardware checks). Phase 1 (dataset build) is complete except for the Hugging Face Hub push: the full build ran on 2027-01-01 and kept 3,527 of 3,963 candidates (89.0%), split into train 2,881 / validation 166 / test 480; the push waits for the owner's go-ahead. Phase 2 (frozen baseline on the 480-example test set) is next. No fine-tuned model exists yet.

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

### Fine-tune progress (Phase 1, dataset build: done except the Hub push)

- Corpus: 101 public documents in 16 libraries (104 files after splitting; 100 of the 104 files pass the quality heuristics), 12,332 chunks produced by the app's own ingestion code ([`corpus-report.md`](./rag-finetune/results/phase1/corpus-report.md)). It was re-exported on 2026-12-28 with the fixed chunker (12,645 chunks; the export before that had 12,735, of which 2,412 contained a PDF page marker and 7,798 started mid-word, against 0 of each since), and again on 2027-01-01 after Project Gutenberg's header and licence text were stripped from the 12 Gutenberg documents (12,332 chunks).
- Build pipeline implemented and unit-tested: context simulation, teacher generation with a response cache keyed on model and sampling, citation repair and filters, split by library. Since 2026-12-28 the teacher is `gpt-6-luna` (reasoning effort `none`), the gold pool is shuffled so every library is sampled, and a filter rejects fully answerable targets that hedge (`answerable_abstained`). Pipeline tests: 92 (2027-01-01).
- Dry run of 2026-12-28 (teacher `gpt-6-luna`, 12,645-chunk export): 102 of 113 candidates kept (90.3%), all 16 libraries represented, 192 fresh teacher calls and 43 cache hits, 46 s. The cache hits are `gpt-6-luna` answers from a run minutes earlier; none come from `gpt-4o-mini`. Rejections (11 of 113): `gold_not_cited` 6, and one each of `answerable_abstained`, `quote_not_verbatim`, `partial_uncovered_not_acknowledged`, `partial_covered_part_missing` and `near_duplicate_question`. Kept by type (n=102): single 65, negative 18, two-gold 10, partial 3, multi-turn 6. Earlier dry runs used `gpt-4o-mini` on the old chunks: 90 of 101 kept (89.1%) on 2026-11-06 and 9 of 30 on 2026-10-23.
- That dry run was read in full (all 113 candidates) on 2027-01-01. Faults found in kept examples: Project Gutenberg's header and licence text (identical in every Gutenberg file; 18 KB, 83% of the Bill of Rights file) was used as gold text, and because the same passage sat under several document names one kept example cited the wrong document; quotes shortened to the 200-character limit began or ended mid-sentence; some questions referred to "the passage"; targets had trailing spaces; one answer's prose stated CFR paragraph letters that its quote did not.
- Fixes (commit `dea51ee`): the Gutenberg wrapper is stripped at fetch time and the corpus re-exported; a gold chunk must be cited under the gold document's name; questions that refer to "the passage" are rejected (`question_refers_to_passage`); numbers in the answer prose must appear in the sources, the question or the history (`number_not_in_sources`); trailing whitespace is stripped; quotes over the limit are cut to whole sentences where possible, otherwise at clause edges; the types that lose most to the filters are oversampled. A validation dry run after the fixes (2027-01-01) kept 269 of 327 candidates (82.3%).
- **Full build, 2027-01-01** (teacher `gpt-6-luna`, contract `00e407e9…`, `python scripts/build_dataset.py --target 3000 --oversample 1.25 --workers 6`): 3,527 of 3,963 candidates kept (89.0%); 8,256 teacher calls plus 410 cache hits; 1,220 s. Split by library with no library in two splits: train 2,881 (13 libraries) / validation 166 (1 library) / test 480 (2 libraries). Kept by type (n=3,527): single 2,032, negative 671, two-gold 393, partial 165, multi-turn 266. Largest rejection reason: `gold_not_cited`, 205 of 3,963 candidates (5.2%). Numbers: [`dataset-stats.json`](./rag-finetune/results/phase1/dataset-stats.json); description and limitations: [`dataset-card.md`](./rag-finetune/results/phase1/dataset-card.md).
- After the build all 3,527 examples were re-verified independently of the build script: every citation is valid under the contract checker, no refusal carries a citation, no id repeats and no library appears in two splits.
- The data files stay local (`rag-finetune/data/generated/`, gitignored). Not done: the Hugging Face Hub push, which waits for the owner's go-ahead; the card is written. Next is Phase 2: the frozen baseline on the 480-example test set, with a judge validated on hand labels.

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
python -m pytest -q     # 92 tests (2027-01-01), no GPU or network needed
```

Both suites include a guard that fails when the prompt contract drifts. The same commands are defined in a [CI workflow](./.github/workflows/ci.yml) (Node 26) for pushes and pull requests to `main`; it has run on GitHub and is green on `main` for pushes through commit `5545eda`. [Dependabot](./.github/dependabot.yml) is configured for weekly npm and monthly GitHub Actions update pull requests; its TypeScript 7 pull request failed lint, as expected, and was closed, and the configuration now ignores TypeScript major versions. The Python GPU stack is upgraded by hand at a phase boundary. `npm run eval` and `npm run eval:generation` need a live database and API key and are run by hand.

## Limitations

- **Not deployed.** The app runs locally only. Intended path: Vercel + Supabase + Upstash (the rate limiter switches to Upstash by env) for the app, and a GPU host or local vLLM for the model.
- **Small eval fixture.** Retrieval and generation numbers come from 12 questions over one document; they catch regressions and do not measure general quality.
- **Baselines span two chunk versions.** The chunker was fixed on 2026-12-28 (every chunk is now a verbatim slice of the input, overlap starts on a word boundary, and PDF page-marker lines are no longer extracted). The retrieval numbers above (n=12) and the `gpt-6-luna` row (n=11) were measured on 2027-01-01 on the re-uploaded fixture's new chunks. The `gpt-4o-mini` and base-model rows (n=11, 2026-10-13) were measured on old-style chunks and have not been re-run, so the rows are not a controlled comparison. Any other document stored before 2026-12-28 was chunked by the old code and needs re-uploading.
- **Half of the default model's citations fail the check.** `gpt-6-luna` produced 6 valid citations out of 12 (50.0%, n=12, 2027-01-01). The chat route does not verify citations before showing an answer. The larger frozen baseline on the held-out test set is part of Phase 2.
- **One-shot retrieval.** A single hybrid top-K query per question, with no reranker and no query rewriting.
- **No fine-tuned model yet.** Only the `gpt-4o-mini`, `gpt-6-luna` and base-model baselines are measured; the QLoRA row above is pending.
- **Dataset not published.** The 3,527-example dataset (built 2027-01-01) is on the owner's machine only; the Hugging Face Hub push has not been done. It is synthetic, written by one teacher model, and its answer prose was checked by people only through one fully read 113-candidate dry run and samples of later runs ([dataset card](./rag-finetune/results/phase1/dataset-card.md#limitations)).

Also open: Supabase's `anon` and `authenticated` roles keep their default table grants, which row-level security blocks (revoking them is an undecided option); the dense leg filters by user after the approximate HNSW scan, which is untested with more than one user's data; the Python GPU stack lock file is about 12 weeks old (vLLM 0.31) and will be upgraded as one set before Phase 3; the base model stays Qwen3-4B-Instruct-2507 and is re-checked at Phase 3; two npm packages are held behind `latest` on purpose (`typescript` 5.9.3 and `prisma` 7.10.1, reasons in the [app README](./rag-knowledge-base/README.md#limitations)); the Supabase project ref is masked in the current files but remains in earlier pushed commits (it is an identifier, not a credential).

## License

[MIT](./LICENSE), Copyright (c) 2026 Austin Ramirez. The corpus documents used for the fine-tune keep their own licences (listed in [`corpus-manifest.json`](./rag-finetune/data/corpus-manifest.json)) and are not in git.
