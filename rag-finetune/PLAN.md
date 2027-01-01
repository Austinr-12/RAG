# Grounded-answer fine-tune for RAG: integration-checked plan

Checked against `rag-knowledge-base` at commit `0602a12` on 2026-09-16.
Every "code reality" claim below was read from the repo or from the installed
packages in `node_modules`, not assumed.

The status block is current. Sections 1 to 3 are the record of the 2026-09-16
scan and keep its findings as written. Section 4 lists the blockers found then
with the date each was cleared. Sections 5 to 11 are the plan the work follows.

## Status as of 2027-01-01

| Phase | State |
|---|---|
| 0. Setup and seam | Done 2026-10-13 |
| 1. Dataset | Done except the Hub push: full build on 2027-01-01 with gpt-6-luna, 3,963 candidates, 3,527 kept (89.0%), train 2,881 / validation 166 / test 480. The dataset card is written. The push to the Hugging Face Hub waits for the owner's go-ahead. |
| 2. Baseline eval | Not started (a first in-app gpt-6-luna baseline on the 12 Aurora questions was measured on 2027-01-01; the frozen baseline on the 480-example held-out test set is next and not started) |
| 3. Training | Not started (smoke runs only) |
| 4. Eval and analysis | Not started |
| 5. Serving and integration | Not started (the provider switch in the app is done and proven against the base model) |
| 6. Packaging | Not started |

**Prompt contract:** sha256 `00e407e9…`, unchanged since the lenient quote
rule of 2026-10-13. Every number below was scored under it unless it says
otherwise. `PROGRESS.md` is the dated step-by-step record behind this block.

**Hosted model:** gpt-6-luna since 2026-12-28, for the app's default answer
path and for the dataset teacher. OpenAI shuts gpt-4o-mini down on 2027-01-14
(deprecations page, checked 2026-12-28; `gpt-6-luna` is the listed
replacement). Requests go out with reasoning effort "none": gpt-6-luna is a
reasoning model with a default effort of medium, and the API rejects a custom
temperature at any effort other than "none" (HTTP 400, checked live
2026-12-28). It also rejects `max_tokens`, so the cap is sent as
`max_completion_tokens`. At effort "none" the contract's pinned sampling
applies (temperature 0.2, 1024 output tokens) and no reasoning tokens are
billed. vLLM requests are unchanged. The model id is not part of the
contract, so the hash did not move. In this file gpt-4o-mini now appears only
as the label on numbers measured with it and in the 2026-09-16 scan record.

**Phase 0 (done).** The app answers from the local vLLM base model with zero
UI changes, with embeddings still going to OpenAI. The retrieval gate matched
its baseline on 2026-10-13 (hybrid hit@5 1.000, MRR 0.944 on the 12-question
Aurora fixture, old chunks). In-app generation baseline on the same 12
questions, q1 excluded because the system prompt's format example contains
its answer (n=11). The first two rows were measured 2026-10-13 and re-scored
by `scripts/rescore.py`; the gpt-6-luna row was measured 2027-01-01 with
`npm run eval:generation`:

| Model | Measured | Citation precision, lenient | Citation precision, strict |
|---|---|---|---|
| gpt-4o-mini (hosted default at the time) | 2026-10-13, old chunks | 45.5% (5 of 11 citations) | 0% (0 of 11) |
| Qwen3-4B-Instruct-2507, base, via vLLM | 2026-10-13, old chunks | 30% (3 of 10) | 30% (3 of 10) |
| gpt-6-luna (hosted default, reasoning effort "none") | 2027-01-01, fixed chunks | 54.5% (6 of 11) | 54.5% (6 of 11) |

The sample is small. These are baselines to beat, not a benchmark. The raw
replies and the re-score are in `results/phase0/`. The gpt-4o-mini row is a
historical reference: it cannot be re-measured after 2027-01-14. The
gpt-6-luna row is not a controlled comparison with the other two, because it
was measured on chunks from the fixed chunker and they were measured on
chunks from the old one.

**gpt-6-luna in-app baseline (2027-01-01).** Production answer path on the
re-uploaded Aurora fixture, contract `00e407e9…`, temperature 0.2, 1024
output tokens, reasoning effort "none". Raw rows:
`results/phase0/generation-gpt-6-luna-2027-01-01.jsonl` (12 rows). On all 12
questions: 12 answered, 12 of 12 replies format-compliant, one citation per
reply, every citation names the correct document, 6 of 12 citations valid
(50.0%) under both the strict and the lenient rule (gpt-6-luna does not wrap
quotes in quotation marks). Median time to first token 315.5 ms, median
total latency 620 ms (n=12). The 6 invalid citations: 2 verbatim but longer
than the 200-character limit (q2, q7); 1 both non-verbatim and too long
(q8); 3 within the limit but not verbatim (q1, q5, q11), where the model
dropped markdown markers such as a leading `- ` and `**`. With q1 excluded
(n=11): 6 of 11 valid, 54.5%, strict and lenient. The larger frozen baseline
on the held-out test set still belongs to Phase 2.

**Retrieval gate on the new chunks (2027-01-01).** The Supabase project was
restored by the owner on 2026-12-29. The Aurora fixture was deleted and
re-uploaded through the app's UI on 2027-01-01; its 10 stored chunks are
identical to what the current `chunkText` produces. `npm run eval`, n=12
questions, K=5:

| Strategy | hit@5 | MRR | mean top-1 similarity |
|---|---|---|---|
| Dense-only, 2027-01-01, fixed chunks | 1.000 | 0.878 | 0.529 |
| Hybrid RRF, 2027-01-01, fixed chunks | 1.000 | 0.944 | 0.524 |
| Dense-only, 2026-10-13, old chunks | 0.917 | 0.861 | 0.538 |
| Hybrid RRF, 2026-10-13, old chunks | 1.000 | 0.944 | 0.531 |

On the new chunks dense-only no longer misses q10 (rank 5; hybrid ranks it
1), so hybrid's advantage on this fixture is in MRR, not in hit@5. It is a
regression gate on one 10-chunk document, not a benchmark. The 2026-10-13
table is archived at `results/phase0/retrieval-eval-results-2026-10-13.md`.

Measured on the RTX 3060 12 GB (2026-10-12): vLLM 0.31 serves the 4B in bf16
at 10.9 GB with torch.compile and CUDA graphs (FlashInfer sampler off, no
CUDA toolkit in WSL). QLoRA r=16 trains the 4B at about 600 tokens/s (3.4 GB
peak) and the 1.7B at about 1,300 tokens/s (1.8 GB peak). From those figures
a 3,000-example epoch is about 2.8 h on the 4B, and a 1,000-example ablation
epoch is about 25 min on the 1.7B. `results/smoke/` holds the 2026-10-12
smoke records; they were written under the earlier contract hash `943f4e1c…`
(before the lenient quote rule) and are kept as recorded.

**Phase 1 (done except the Hub push).**

- Corpus collected 2026-10-13: 101 public documents (45 PDFs) in 16
  libraries, 104 files after splitting over-long texts.
- Re-chunked 2026-12-28. The app's chunker and PDF extraction were fixed
  (`rag-knowledge-base/src/lib/rag/chunking.ts`, `extract.ts`): every chunk
  is a verbatim slice of the input, the overlap starts on a word boundary (at
  most 200 characters), a chunk is still at most 1000 characters, and
  pdf-parse page-marker lines are removed. The corpus was re-exported with
  that code: 12,645 chunks (was 12,735), 0 chunks with a page marker (was
  2,412), 0 starting mid-word (was 7,798); 100 of 104 files pass the quality
  heuristics. Chunk size and overlap are unchanged, so the contract hash is
  unchanged.
- Re-exported again 2027-01-01, after Project Gutenberg's header and licence
  were stripped from the 12 Gutenberg documents (see the read of the dry run
  below): 12,332 chunks, still 101 documents, 104 files and 16 libraries;
  100 of 104 files pass the quality heuristics. This is the export the full
  build used. Report in `results/phase1/corpus-report.md`.
- Build pipeline implemented: retrieval simulation, teacher generation with
  an on-disk cache, repair of near-miss citations, the filter chain, the
  split by library and the orchestrating script. Unit tests: 92 pytest tests
  on 2027-01-01 (83 on 2026-12-28).
- The three fixes queued after the first dry run are done (2026-11-06):
  near-miss repair in `ragft/filters.py`, the two-part question prompt for
  two-gold examples, and the thread pool in `scripts/build_dataset.py`.
- Pipeline changes of 2026-12-28: the teacher cache key includes the model
  and the sampling settings actually sent; the gold pool is shuffled so every
  library is sampled; a new filter, `answerable_abstained`, rejects a fully
  answerable target that hedges.
- Dry run 2026-12-28, teacher gpt-6-luna, 12,645-chunk export: 102 of 113 candidates
  kept (90.3%), all 16 libraries represented, 192 fresh teacher calls and 43
  cache hits (gpt-6-luna answers from a run minutes earlier, none from
  gpt-4o-mini), 46 s. Rejected: `gold_not_cited` 6, and one each of
  `answerable_abstained`, `quote_not_verbatim`,
  `partial_uncovered_not_acknowledged`, `partial_covered_part_missing` and
  `near_duplicate_question`. Kept by type: single 65, negative 18, two-gold
  10, partial 3, multi-turn 6.
- Known weak spots from that run: the partial type yields about 3 of 5
  candidates; `quote_shortened` repairs (9) can produce quotes that start
  mid-sentence; fiction dialogue is occasionally misread.
- Earlier dry runs, gpt-4o-mini as teacher on the old chunks, kept as
  history: 9 of 30 candidates kept on 2026-10-23; 90 of 101 kept (89.1%) on
  2026-11-06. They are not comparable with the 2026-12-28 run.
- The 2026-12-28 dry run was read in full on 2027-01-01 (all 113
  candidates). Faults found in kept examples: (a) Project Gutenberg's header
  and licence text, identical in every Gutenberg file (18 KB, 83% of the
  Bill of Rights file), was used as gold text, and because the same passage
  sat under several document names one kept example cited the wrong
  document; (b) quotes shortened to the 200-character limit began or ended
  mid-sentence; (c) some questions referred to "the passage"; (d) targets
  had trailing spaces; (e) one answer's prose stated CFR paragraph letters
  that its quote did not.
- Fixes of 2027-01-01 (commit `dea51ee`): `strip_gutenberg` in
  `scripts/fetch_corpus.py` keeps only the text between the START and END
  markers and fails loudly when they are missing; a gold chunk must be cited
  under the gold document's name; new checks `question_refers_to_passage`
  and `number_not_in_sources` (a number in the answer prose must appear in
  the sources, the question or the history); trailing whitespace is
  stripped; `shorten_quote` prefers whole-sentence windows, then clause
  edges; the question prompt explains why not to write "the passage";
  `TYPE_BOOST` in `scripts/build_dataset.py` oversamples per type (partial
  1.3, two-gold 1.2, multi-turn 1.4).
- Validation dry run after the fixes (2027-01-01, gpt-6-luna, 12,332
  chunks): 269 of 327 candidates kept (82.3%).
- All dry-run files are local and untracked.

**Full build (2027-01-01).** Command:
`python scripts/build_dataset.py --target 3000 --oversample 1.25 --workers 6`.
Teacher gpt-6-luna, seed 20261023, contract sha256
`00e407e90e90cac386c799ff360373dd7b820f3d4dfeee093ebad79d6b12ce19`. Source of
every number here: `results/phase1/dataset-stats.json` and
`results/phase1/dataset-card.md`, both tracked.

- 3,963 candidates, 3,527 kept (89.0%). 8,256 teacher calls plus 410 cache
  hits, 1,220 s, 6 workers. Gold pool 3,494 chunks, not exhausted.
- Split by library with no library in two splits:

  | Split | Examples | Libraries |
  |---|---|---|
  | train | 2,881 | 13 |
  | validation | 166 | `rust-book` |
  | test | 480 | `health-guides`, `wikipedia-technology` |

- Kept mix against the plan in section 7 (n=3,527):

  | Type | Kept | Share | Planned share |
  |---|---|---|---|
  | single | 2,032 | 57.6% | 60% |
  | two_gold | 393 | 11.1% | 10% |
  | negative | 671 | 19.0% | 18% |
  | partial | 165 | 4.7% | 5% |
  | multi-turn (answerable 151, empty sources 63, uncovered 52) | 266 | 7.5% | 7% |

- Rejections (436 of 3,963): `gold_not_cited` 205, `near_duplicate_question`
  51, `quote_not_verbatim` 49, `partial_covered_part_missing` 49,
  `question_refers_to_passage` 42, `partial_uncovered_not_acknowledged` 14,
  `number_not_in_sources` 13, `answerable_abstained` 11, `no_citation` 2.
- After the build all 3,527 examples were re-verified independently of the
  build script: every citation is valid under the contract checker, no
  refusal carries a citation, no example id repeats, and no library is in
  two splits.
- The data files stay in `data/generated/` (gitignored). Nothing is on the
  Hub.

Remaining for the Phase 1 exit:

1. Push to the Hub. It waits for the owner's go-ahead. The dataset card is
   written (`results/phase1/dataset-card.md`); `scripts/push_dataset.py` is
   not written yet.

Next after that is Phase 2: the frozen baseline on the 480-example test set,
with the judge validated on hand labels.

**Resolved on 2026-12-28 (owner decisions, now in the code).** The teacher
and default answer model moved to gpt-6-luna; the chunker and PDF extraction
were fixed and the corpus re-exported before the full build; the repository
has an MIT `LICENSE` at its root (Copyright (c) 2026 Austin Ramirez). The
corpus documents keep their own licenses, listed in
`data/corpus-manifest.json`, and are not in git.

**Consequences of the re-chunk.**

- Closed 2027-01-01: the Aurora fixture was re-uploaded and the retrieval
  eval re-run on its new chunks (`rag-knowledge-base/eval-results.md`; table
  above).
- Still open: any other document stored in a database before 2026-12-28 was
  chunked by the old code and needs re-uploading.
- Still open: the gpt-4o-mini and base-model generation baselines
  (2026-10-13, n=11) were measured on old-style chunks and have not been
  re-run. gpt-4o-mini cannot be re-measured after 2027-01-14.

**Open decisions and open items (owner).**

- **gpt-6-luna baseline.** A first in-app baseline was measured on
  2027-01-01 (6 of 12 citations valid; see above). The frozen baseline on
  the held-out test set is Phase 2 work.
- **Hub push.** The dataset is built and its card is written. The push has
  not been made and waits for the owner's go-ahead.
- **Build sizing (closed 2027-01-01).** The full build ran with
  `--target 3000 --oversample 1.25` plus the per-type `TYPE_BOOST`. The gold
  pool (3,494 chunks) was not exhausted, and 3,527 examples were kept.
- **Base model.** Qwen3.5-4B is supported by stable vLLM and transformers
  releases, so the reason recorded on 2026-10-11 for rejecting it (support
  only on `main`) no longer holds. The decision to stay on
  Qwen3-4B-Instruct-2507 stands for other reasons: it is text-only and
  non-thinking, and it is the model measured on this GPU and in the Phase 0
  baseline. Re-check once at the start of Phase 3. Model choices were last
  verified on 2026-10-11.
- **Python stack.** `requirements.lock.txt` is about 12 weeks old (vLLM 0.31;
  0.36 is current). Upgrade at a phase boundary, after the dataset is pushed
  and before Phase 3, and move vLLM, torch and transformers as one set.
  `scripts/serve.sh` carries workarounds tied to vLLM 0.31. Dependabot
  (`.github/dependabot.yml`) covers npm weekly and GitHub Actions monthly and
  leaves this stack out on purpose.
- **Retrieval with several users.** The app's dense search filters by user
  after an approximate HNSW scan, which can return too few candidates once
  more than one user has chunks. The single-user eval cannot show this. It
  is an app-side item.
- **Chat-panel fix (closed 2027-01-01).** The owner confirmed it in a
  browser: the Aurora fixture was re-uploaded, questions got cited answers,
  and the conversation persisted. The app is still not deployed.
- **App auth (changed 2027-01-01, commit `91acf1e`).** Clerk deprecated
  `createRouteMatcher`. `rag-knowledge-base/src/proxy.ts` now only attaches
  the session (a plain `clerkMiddleware()`); each dashboard page calls
  `auth.protect()` and each API route calls `requireUser()`. Verified on a
  production build as a signed-out visitor: the dashboard pages redirect to
  sign-in and all five API routes return a 401 JSON body. App tests are
  still 179 in 18 files; build, lint and typecheck pass (2027-01-01).
- **Supabase table grants.** The anon and authenticated roles keep
  Supabase's default table grants, which row-level security blocks.
  Revoking them is an option that has not been decided.
- **Verified since 2026-12-28.** The Supabase project, unreachable on
  2026-12-28, was restored by the owner on 2026-12-29 and checked on
  2027-01-01: both connection URLs work, all three migrations are applied,
  the HNSW and full-text indexes are present, and row-level security is
  enabled on every table with no policies (Supabase's anon and authenticated
  API roles can read nothing; they still hold Supabase's default table
  grants, which RLS blocks). The Hugging Face token and the W&B key in
  `rag-finetune/.env` were rotated by the owner and verified on 2026-12-29.
  The CI workflow has run on GitHub and is green on `main` for pushes
  through `5545eda`. Dependabot's TypeScript 7 pull request failed lint, as
  expected, and was closed; `.github/dependabot.yml` now ignores TypeScript
  major versions.
- **Project reference in history.** The Supabase project ref is masked in
  the current files but remains in earlier pushed commits. It is an
  identifier, not a credential.

## 1. Verdict

*Sections 1 to 3 record the scan of 2026-09-16. "Today" in them means that
date. Line numbers and package versions are as they were then; the fixes in
the tables have been applied (section 8).*

The idea fits the app. There is exactly one generation call site, the prompt is
a pure module, the citation format and refusal rule already exist, and the app
has no generation eval today (only retrieval hit@5 / MRR). The fine-tune fills a
real gap.

The original plan does not merge cleanly as written. The scan found 17
mismatches plus one hard blocker: the OpenAI account has no credits, so Phase 1
cannot start today. Of the 17, three break the integration outright and nine
would quietly corrupt the training signal or the eval numbers. All are fixable,
and the fixes are folded into the phases in section 7.

## 2. What the scan confirmed

| Plan assumption | Status | Evidence |
|---|---|---|
| One place to swap the model | True | `src/app/api/chat/route.ts:162`, `streamText({ model: openai(CHAT_MODEL), system: SYSTEM_PROMPT, messages })` |
| Citation format `> **Doc** — quote` | True | `src/lib/rag/prompt.ts:22`, quote capped at 200 chars |
| Chunking 1000 / 200 | True | `src/lib/rag/chunking.ts:1-2` |
| Refusal behavior is specified | True | System prompt rules 1 and 5 |
| `gpt-4o-mini` still served | True | Models endpoint returned 200 today |
| OpenAI integration is usable now | **False** at scan time | Chat call returned 429 `credit_balance_exhausted` on 2026-09-16; credits added 2026-10-12 |
| App is in production | **False** | README: "Not yet deployed publicly" |

One finding changes the GPU plan: this machine has an **RTX 3060 12 GB**. It is
Ampere, so it supports bf16 and FlashAttention 2, and it has no session limits.
A Colab or Kaggle T4 has neither bf16 nor FlashAttention 2.

## 3. Mismatches between the plan and the code

### Breaks the integration

| # | Plan says | Code reality | Fix |
|---|---|---|---|
| 1 | Point the AI SDK OpenAI provider at a `/v1/chat/completions` endpoint | In `@ai-sdk/openai` 4.0.43, `openai(id)` calls the **Responses API** (`/v1/responses`). The installed docs say so explicitly. A chat-completions-only server returns 404. | Build the model with `createOpenAI({ baseURL, apiKey }).chat(id)` |
| 2 | Switch "via env var" | `OPENAI_BASE_URL` is read by both `@ai-sdk/openai` and the `openai` SDK that does embeddings (`src/lib/openai.ts`). Setting it sends embedding calls to vLLM, and retrieval dies. | Use dedicated `CHAT_BASE_URL`, `CHAT_API_KEY`, `CHAT_MODEL_ID`. Never set `OPENAI_BASE_URL`. |
| 3 | Pick any current small instruct model | Many current small models are hybrid thinking models. The route persists raw `text` in `onFinish` and the UI renders text only, so `<think>` blocks leak into the bubble and the database. | Choose a non-thinking instruct variant, or hard-disable thinking in the chat template for both training and serving |

### Corrupts training data or eval numbers

| # | Plan says | Code reality | Fix |
|---|---|---|---|
| 4 | Verbatim check is a string match against the context | `buildRetrievalPrompt` collapses all whitespace (`prompt.ts:53`). The model never sees raw chunk text. | Match quotes against the **rendered prompt text**, per document |
| 5 | Port the TS chunker to Python | The chunker drops separators and rejoins with a space, so long paragraphs lose their `". "` boundaries. It counts UTF-16 units. PDFs also pass through `pdf-parse`. A port will drift. | Do not port. Build the corpus with the app's own `extractText` + `chunkText` from a `tsx` script |
| 6 | Negatives are "question + wrong context" | Hybrid retrieval has no similarity threshold. Any user with documents always gets 5 chunks. The zero-chunk first turn never reaches the model (`route.ts:110`). | Hard negatives: 5 plausible chunks from the same library, with the gold chunk **and its overlapping neighbors** removed |
| 7 | Single-turn examples | Prod sends up to 40 messages / 64k chars of history. Only the last user turn carries sources. Earlier assistant turns hold citations whose sources are gone. | Add multi-turn examples built with the same logic, and cap history for the small model |
| 8 | Doc names are titles | Doc names are **filenames** (`ingest.ts:62`), like `aurora-notebook-handbook.md` | Mix filename-style and title-style names in training |
| 9 | Eval uses its own sampling settings | The route sets no temperature and no output cap. OpenAI defaults to 1.0. vLLM uses the model's `generation_config`. A looping small model runs until `maxDuration = 60`. | Fix `temperature` and `maxOutputTokens` in the route, and use the same values in every eval |
| 10 | gpt-4o-mini is teacher, judge and baseline | The judge grades its own answers and its own references. | Use a different, stronger judge for correctness, validated on 50 hand labels |
| 11 | Split 90/5/5 | Splitting by example leaks chunks from one document into train and test | Split by document library |
| 12 | Product manuals in the corpus | The dataset embeds verbatim text and goes on the HF Hub. Product manuals are copyrighted. | Use only public-domain or permissively licensed sources |

### Overclaims

| # | Plan says | Reality | Fix |
|---|---|---|---|
| 13 | "Swapped into a production RAG app" | No live deployment exists | Deploy, or word the bullet as an env-flag provider switch in a full-stack app |
| 14 | "Cutting per-query cost Z%" | A dedicated GPU only beats gpt-4o-mini (the hosted model at scan time) at high utilization | Measure saturated throughput, report cost per 1k queries **and** the break-even query rate |

### Tooling

| # | Plan says | Reality | Fix |
|---|---|---|---|
| 15 | "Does your app's citation parser accept it? (regex)" | No parser or regex exists. `MessageBubble.tsx` styles any line starting with `> `. | Define the regex once, in the contract (section 6) |
| 16 | vLLM behind a FastAPI `/v1/chat/completions` endpoint | vLLM already ships an OpenAI-compatible FastAPI server. Re-implementing it is redundant and tends to break SSE streaming. | `vllm serve` plus a thin FastAPI **gateway**: auth, metrics, health, SSE passthrough |
| 17 | Benchmark "in the actual app" | `/api/chat` is behind Clerk and a 200 chats/day limit | Benchmark through a script that reuses the same modules, like `scripts/eval.ts` does |

Local tooling gaps at scan time: vLLM needs Linux, WSL2 was not installed,
Docker was not installed, and the only Python was 3.13. WSL2 with Ubuntu and
a uv-managed Python 3.12 were in place by 2026-10-11.

## 4. Blockers (all cleared by 2026-10-13)

1. **Add OpenAI credits.** Done 2026-10-12. About $20 covers generation,
   judging and baselines. The `npm run eval` regression gate for the HNSW
   index passed on 2026-10-13 (hybrid 1.000 / 0.944).
2. **Restore the Aurora fixture.** Done 2026-09-16. It had been deleted in
   `6ba562d`. It is the best held-out, prod-realistic test document.
   ```bash
   mkdir -p rag-knowledge-base/test-fixtures
   git show d7e4848:rag-knowledge-base/test-fixtures/aurora-notebook-handbook.md > rag-knowledge-base/test-fixtures/aurora-notebook-handbook.md
   ```
3. **Rotate the Supabase DB password.** Done 2026-09-21, and reset again on
   2026-10-13 when the project was restored.
4. **Install WSL2** (`wsl --install`, reboot), Ubuntu, `uv`, and a Python 3.12
   venv. Done 2026-10-11. The HF cache is on the Linux side.
5. **Watch disk.** Done: the WSL distro image moved to a second drive on
   2026-10-11 and the repository on 2026-10-30. Budget about 50 GB for the
   env, two base models and the merged model.

## 5. Decisions made (change any of these before starting)

- **Repo layout:** `rag-finetune/` as a sibling folder in this git repo. The
  export scripts and the contract test then live beside the code they guard.
  If a standalone public repo is wanted later, `git subtree split` extracts it.
- **GPU:** local RTX 3060 in WSL2 for training and serving. Kaggle is overflow
  for parallel ablations. One rented hour of an L4 or A10G gives the throughput
  number that the cost claim needs.
- **Base model:** choose at Phase 0 with this checklist: Apache-2.0 or MIT
  license, non-thinking instruct variant, supported by vLLM + TRL +
  bitsandbytes, 8k or more context. Chosen 2026-10-11:
  **Qwen3-4B-Instruct-2507** (text-only, non-thinking), which passes all four.
  Ablation sibling: Qwen3-1.7B with `enable_thinking=false` in both the
  training template and serving; fallback Qwen2.5-1.5B-Instruct.
  Qwen3.5-4B was rejected on 2026-10-11 because it then needed transformers
  and vLLM from `main`. That reason is outdated: stable releases support it
  now. It is still not the choice, because it is a larger multimodal model
  with a vision encoder and no non-thinking instruct variant was found, and
  because every measurement so far (serving footprint, training throughput,
  Phase 0 baseline) was taken on Qwen3-4B-Instruct-2507. Re-check once at the
  start of Phase 3.
- **System prompt:** keep the full `SYSTEM_PROMPT` at inference for the
  fine-tuned model. Every provider then sees identical input, and the
  comparison stays fair.
- **Serving:** `vllm serve` with a thin FastAPI gateway in front.

## 6. The seam: a contract file between the app and the fine-tune

This is what makes the merge safe. The app is the single source of truth, and
the Python side never re-types a prompt.

`npm run export:contract` in the app writes
`rag-knowledge-base/contract/prompt-contract.json`. The app owns the file, so
its guard test never depends on this folder existing. The Python side reads it
through `ragft/contract.py`. It contains:

- `SYSTEM_PROMPT` and `NO_SOURCES_REPLY`, verbatim
- the citation regex: `^> \*\*(.+?)\*\* — (.+)$` with a 200-char quote cap.
  Doc names can themselves contain an em-dash, so the match anchors on the
  closing `**`.
- chunk size, overlap, top-k, temperature, max output tokens
- three golden `(chunks, question) -> rendered prompt` samples
- seven golden citation cases with the app's verdict for each citation
- a sha256 of all of the above

Two guards keep it honest, and both are in place:

- A **vitest test** in the app (`src/lib/rag/contract.test.ts`) fails when the
  contract file no longer matches the code. Changing the prompt without
  re-exporting breaks `npm test`.
- A **Python test** (`tests/test_contract.py`, stdlib only) asserts the Python
  prompt renderer and citation checker reproduce every golden sample, and
  `load_contract` refuses a file whose hash does not match its body.

The dataset card and the model card both record the contract hash. A model is
only valid for the app when the hashes match.

## 7. Phases

### Phase 0: setup and seam (3 to 4 days)

- Clear the five blockers in section 4.
- Create `rag-finetune/` with a `.gitignore` for `.venv`, `wandb/`, `outputs/`,
  weights and raw data.
- Write `export-contract.ts` and both contract tests.
- Add the provider switch to the app (section 8) and prove it against **base
  model + vLLM** locally. This de-risks the integration on day 3 instead of
  week 5.
- Load the base model in 4-bit, confirm the chat template, and measure training
  tokens per second on 50 steps. Size the dataset and ablations from that number.

**Exit:** the app streams a cited answer from a local vLLM base model, with
embeddings still going to OpenAI, and `npm test` passes.

### Phase 1: dataset (8 to 10 days)

- **Corpus:** 60 to 100 documents grouped into about 15 "libraries" of 4 to 8
  documents, to mimic one user's uploads. At least 30% real PDFs. Sources:
  Wikipedia (CC BY-SA), US government publications (public domain), and
  permissively licensed project docs.
- **Chunks:** `scripts/export-corpus.ts` runs the app's `extractText` and
  `chunkText` and writes `chunks.jsonl`.
- **Contexts:** simulate retrieval with BM25 inside a library. Shuffle the gold
  chunk position. About 10% of examples get fewer than 5 chunks.
- **Mix, about 3,000 kept examples:**

  | Type | Share |
  |---|---|
  | Answerable, one gold chunk | 60% |
  | Answerable, two gold chunks, often two documents | 10% |
  | Unanswerable hard negatives, canonical abstention | 18% |
  | Partially answerable | 5% |
  | Multi-turn, including uncovered follow-ups and the empty-sources prompt | 7% |

- **Abstention target:** starts with the first sentence of `NO_SOURCES_REPLY`
  so the app has one voice.
- **Filters, each with a logged rejection rate:** regex parses; doc name is in
  the provided set; quote is a substring of that document's rendered text;
  quote is 200 chars or fewer; answerable has at least one citation; abstention
  has none; gold chunk is actually cited; under the max sequence length;
  near-duplicate questions removed; a second teacher call confirms each
  negative is truly unanswerable.
- **Split by library.** Test set is about 300 synthetic held-out examples plus
  an Aurora slice: the 12 existing questions plus about 20 new ones, 8 of them
  unanswerable, hand-checked. Drop Aurora q1 from generation scoring, because
  the system prompt's format example already contains its answer.
- Push to the HF Hub with a dataset card, license CC BY-SA 4.0 if Wikipedia is
  included.

**Exit:** the dataset is on the Hub, filter rejection rates are recorded, and
50 random examples have been read by hand.

#### Phase 1 build design (decided 2026-10-23, teacher changed 2026-12-28)

Decisions: the teacher is gpt-6-luna with reasoning effort "none" since
2026-12-28 (the 2026-10-23 decision was gpt-4o-mini, for cost, which OpenAI
shuts down on 2027-01-14); the filter chain enforces faithfulness whichever
model is the teacher, and one dataset never mixes teachers. Judge: a
different small OpenAI model that is not the teacher, validated on 50 hand
labels. Held out by library: test = `health-guides`
(PDFs) and `wikipedia-technology` (text) plus the Aurora slice; validation =
`rust-book`; the other 13 libraries train. Hub: private dataset
`rag-grounded-answers` under the user's account until the card and license
review are done. Sampling is capped per document so the large IRS and NIST
files do not dominate.

Modules, all reading the contract rather than re-typing it:

| Module | Job |
|---|---|
| `ragft/corpus.py` | chunks.jsonl + manifest → documents with library, filename, title, neighbor links (chunk index ±1); `-partNofM` files map back to their manifest entry |
| `ragft/retrieval_sim.py` | stdlib BM25 per library; answerable context = gold chunk(s) + plausible same-library chunks, gold position shuffled; hard negative = top-k with the gold chunk and its overlapping neighbors removed; about 10% short contexts; about 30% title-style document names |
| `ragft/teacher.py` | question generation from a gold chunk, then answer generation through `build_messages` with the production system prompt; a second call confirms each negative; every call is cached on disk under a key that covers the model and the settings sent |
| `ragft/client.py` | one chat-completions path for vLLM and OpenAI; shapes the request per endpoint (`max_tokens` for vLLM; `max_completion_tokens` and `reasoning_effort` for gpt-6-luna) |
| `ragft/filters.py` | repair of near-miss citations (exact document name, exact source span), then the filter chain with a counter per filter, written to the stats file; includes `answerable_abstained` since 2026-12-28, and since 2027-01-01 `question_refers_to_passage`, `number_not_in_sources` and the rule that a gold chunk is cited under the gold document's name |
| `ragft/split.py` | split by library; writes train/val/test JSONL |
| `scripts/build_dataset.py` | orchestrates sampling, generation, repair, filtering, splitting and stats for the five example types in the mix above (multi-turn has three variants) |
| Dataset card | `results/phase1/dataset-card.md`, written 2027-01-01 |
| `scripts/push_dataset.py` (Hub upload) | not written yet |

Budget: under $10 of OpenAI usage for about 4,500 generated candidates. That
estimate was made on 2026-10-23 for gpt-4o-mini and has not been recomputed.
gpt-6-luna is priced at $0.10 per 1M input tokens and $0.50 per 1M output
tokens (official pricing page, 2026-12-28).
Order of work: corpus + retrieval simulation with tests (no API), then
teacher dry runs read by hand, then the full build. Dry runs so far: 30
candidates (2026-10-23) and about 100 candidates (2026-11-06) with
gpt-4o-mini, and 113 candidates (2026-12-28) with gpt-6-luna on the
re-chunked corpus. The 113-candidate run was read in full on 2027-01-01; a
327-candidate dry run followed the fixes, and the full build ran the same
day (3,963 candidates, 3,527 kept; status block at the top).

### Phase 2: baseline eval (4 to 5 days)

- **One client path.** Every model is called through an OpenAI-compatible chat
  endpoint: vLLM for local models, OpenAI for gpt-6-luna (reasoning effort
  "none", so the contract's temperature and output cap apply). Same contract
  sampling settings everywhere. Skip the separate HF `generate` path; it is a
  second chat-template implementation waiting to disagree.
- **Metrics:**
  - format compliance (contract regex)
  - citation precision, strict and lenient, and response-level faithfulness
  - answers with at least one valid citation, and gold-chunk-cited rate
  - abstention precision, recall and over-refusal rate, using one detector for
    all systems: no citation lines plus a cheap LLM check
  - correctness from a judge that is not the teacher, validated on 50 hand labels
  - time to first token and total latency at p50 and p95
  - bootstrap 95% intervals on headline metrics
- Run base zero-shot, base few-shot, and gpt-6-luna, the hosted baseline.
  Record the table. A first in-app gpt-6-luna run on the 12 Aurora questions
  exists (2027-01-01, 6 of 12 citations valid); it does not replace the
  frozen baseline on the held-out test set.
- The gpt-4o-mini numbers of Phase 0 (n=11, 2026-10-13) stay in the table as
  a historical reference, labelled as such. They cannot be re-measured after
  2027-01-14, and they were taken on old-style chunks.
- Done 2027-01-01: the Aurora fixture was re-uploaded, so the eval runs on
  chunks from the fixed chunker, and the retrieval gate was re-run (status
  block).

**Exit:** a frozen "before" table, and judge-versus-human agreement reported.

### Phase 3: training (1 week)

- QLoRA: nf4 with double quantization, bf16 compute, r=16, alpha=32, dropout
  0.05, all linear projections, lr 2e-4 cosine, 3% warmup, effective batch 16,
  max sequence 3072, gradient checkpointing, packing off.
- **Loss on the assistant completion only.** Context is about 85% of tokens.
  Print one batch and confirm the prompt labels are masked. This is the most
  common silent SFT bug.
- Drop over-length examples; never truncate them, since truncation cuts the answer.
- Log loss, per-epoch generation metrics on 100 validation examples, and config
  to W&B. Push adapters to a private Hub repo every epoch.
- **Ablations** on a 1,000-example subset with the small sibling model first:
  LoRA rank 8/16/32, with versus without negatives, 1 versus 3 epochs, with
  versus without multi-turn data. Headline run on the full set.

**Exit:** a headline adapter plus at least four tracked ablation runs.

### Phase 4: eval and analysis (3 to 4 days)

- Merge the adapter into the **bf16** base, not the 4-bit one.
- **Evaluate the artifact that will be served:** the merged model under vLLM.
- Full table: base, fine-tuned, gpt-6-luna, across every metric, on both the
  synthetic test set and the Aurora slice.
- Read 30 failures and categorize them. Write the W&B report.

**Exit:** final table with intervals, error taxonomy, W&B report link.

### Phase 5: serving and integration (1 week)

- Push the merged model and model card to the Hub.
- `vllm serve` with `--served-model-name`, `--max-model-len 8192` and an API
  key. Add the thin FastAPI gateway and a Dockerfile for it.
- Finish the app changes in section 8.
- **In-app benchmark** with `scripts/eval-generation.ts`: real hybrid
  retrieval, real prompt builder, both providers, JSONL out, scored by the
  Python metrics.
- **Cost:** rent an L4 or A10G for an hour, measure saturated throughput at
  concurrency 1, 4 and 16, then compute cost per 1k queries and the break-even
  query rate against gpt-6-luna token pricing ($0.10 input and $0.50 output
  per 1M tokens on 2026-12-28; re-check the pricing page when measuring).
- **Deployment decision:** local demo with a screen recording, or Vercel plus a
  scale-to-zero GPU host. Scale-to-zero cold starts can exceed the route's 60
  second limit, so the public option needs a warm-up ping and a health-checked
  fallback to OpenAI.

**Exit:** the app answers from the fine-tuned model with zero UI changes, and
the latency and cost table is recorded.

### Phase 6: packaging (3 to 4 days)

- Done 2026-12-28: a root README indexing both projects. The `rag-finetune` README (a landing
  page since 2026-12-28) gets the results table, ablation chart and
  reproduction steps once those results exist.
- Done 2026-12-28: stale README references in `rag-knowledge-base` fixed.
- Hub links for model, adapter and dataset, each carrying the contract hash.

## 8. App-side change list

| File | Change |
|---|---|
| `src/lib/rag/model.ts` (new) | Provider factory, resolved lazily at request time like `openai.ts` does |
| `src/lib/rag/model.test.ts` (new) | Env switching, and a guard that `OPENAI_BASE_URL` is not used |
| `src/app/api/chat/route.ts` | Use the factory; set `temperature` and `maxOutputTokens` from shared constants |
| `src/lib/chat/sanitize.ts` | Make the history character budget configurable so prompts fit `--max-model-len` |
| `scripts/export-contract.ts`, `export-corpus.ts`, `eval-generation.ts` (new) | The three bridge scripts |
| `src/lib/rag/contract.test.ts` (new) | Fails when the contract file is stale |
| `.env.example`, `CREDENTIALS.md` | Document `CHAT_*`, HF and W&B tokens |
| `prisma/schema.prisma` (optional) | Nullable `Message.model` so answers can be attributed per provider |

The factory, in outline:

```ts
import { createOpenAI, openai } from "@ai-sdk/openai";
import { CHAT_MODEL } from "@/lib/rag/prompt";

export function getChatModel() {
  const baseURL = process.env.CHAT_BASE_URL;
  if (!baseURL) return openai(CHAT_MODEL); // unchanged default path
  const provider = createOpenAI({
    baseURL,
    apiKey: process.env.CHAT_API_KEY ?? "none",
    name: "rag-finetune",
  });
  // .chat() targets /v1/chat/completions. The bare call targets /v1/responses.
  return provider.chat(process.env.CHAT_MODEL_ID ?? "rag-grounded");
}
```

`AGENTS.md` requires reading `node_modules/next/dist/docs/` before touching
Next APIs. These changes stay inside the AI SDK and pure modules.

## 9. Risks

| Risk | Mitigation |
|---|---|
| Student learns to copy the teacher's mistakes | Filters reject unfaithful teacher outputs. The student can then beat the teacher on faithfulness, which is a good result to report. |
| Over-refusal after training on negatives | Track over-refusal on answerable items every epoch; the negatives ablation shows the trade-off |
| Small differences over-read in ablations | Bootstrap intervals; about 300 test items gives roughly plus or minus 5 points |
| 12 GB VRAM is tight for a 4B model in bf16 under vLLM | Cap `--max-model-len`, or serve the small sibling locally and benchmark the 4B on the rented GPU |
| Prompt changes after training | Contract hash mismatch fails the test suite |
| Em-dash or format drift in small models | Format compliance is a first-class metric and a per-epoch signal |

## 10. Budget and timeline

| Item | Cost |
|---|---|
| OpenAI credits: teacher, baseline, judge | about $20 |
| One to two hours of rented L4 or A10G | about $5 |
| Everything else | free |

About 6 to 7 weeks of part-time work in total, by the per-phase durations in
section 7. That is roughly 4 days more than the original plan, spent on the
seam, the multi-turn data and the judge validation. No calendar date is
attached: work started on 2026-09-17, is done in part-time sessions with gaps
between them, and on 2027-01-01 had finished Phase 1 except the Hub push.
The status block at the top records where each phase stands.

## 11. What the resume bullets can honestly say

- Faithfulness and abstention gains: measured against the **same base model
  under the same prompt**, with the hosted baseline (gpt-6-luna) alongside.
- "Production" only if the app is actually deployed. Otherwise: "integrated
  into a full-stack RAG app behind an env-flag provider switch with zero UI
  changes."
- Cost: "X% lower cost per 1k queries at saturated throughput on an L4, break-even
  at N queries per hour." An unqualified cost claim does not survive an interview.
