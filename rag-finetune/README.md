# rag-finetune: grounded-answer fine-tune

This folder is the second half of the repository. The first half,
[`rag-knowledge-base`](../rag-knowledge-base), is a document Q&A app that
answers with citations and checks every citation against the retrieved
chunks. This half distills that grounded-answer behaviour from a hosted model
into a self-hosted 4B model (Qwen3-4B-Instruct-2507) with QLoRA, on a filtered
synthetic dataset, so the app can answer from a model served on one 12 GB GPU.

**Status as of 2027-01-01:** Phase 0 (setup and integration seam) is done.
Phase 1 (dataset) is complete except for the Hugging Face Hub push. The full
build ran on 2027-01-01 with gpt-6-luna as teacher: 3,963 candidates, 3,527
kept (89.0%), split by library into train 2,881 / validation 166 / test 480.
The numbers are in
[`results/phase1/dataset-stats.json`](./results/phase1/dataset-stats.json)
and the description in
[`results/phase1/dataset-card.md`](./results/phase1/dataset-card.md). The
data files are local and the dataset has not been published; the push waits
for the owner's go-ahead. No model has been fine-tuned yet. A first in-app
gpt-6-luna baseline was measured on 2027-01-01 (6 of 12 citations valid).
Phase 2 (the frozen baseline on the 480-example test set) is next. Details
are in [Status](#status).

## How it connects to the app

The app owns a versioned prompt contract,
[`rag-knowledge-base/contract/prompt-contract.json`](../rag-knowledge-base/contract/prompt-contract.json).
It holds the system prompt, the citation line pattern and quote-length cap,
the chunking and sampling settings, golden prompts and golden citation
verdicts, and a sha256 over all of it (currently `00e407e9…`). The Python side
only reads that file through [`ragft/contract.py`](./ragft/contract.py). It
never re-types a prompt or a regex.

Two tests keep training and serving in step. A vitest test in the app fails
when the contract file no longer matches the code, and
[`tests/test_contract.py`](./tests/test_contract.py) fails when the Python
prompt renderer or citation checker stops reproducing the golden samples. A
dataset or a model is only valid for the app while the hashes match.

The citation check is deterministic: a citation counts when it names a
document that was provided and its quote is a verbatim substring of that
document's text as the model saw it. It is reported two ways. The strict rule
takes the quote as written. The lenient rule first strips one pair of wrapping
quotation marks. No LLM judge is involved in this metric.

## Pipeline

Each stage maps to a file that exists today.

| Stage | Where | What it does |
|---|---|---|
| Contract | [`ragft/contract.py`](./ragft/contract.py), [`tests/test_contract.py`](./tests/test_contract.py) | Loads the app's contract, refuses a file whose hash does not match its body, renders prompts and scans citations the way the app does |
| Corpus | [`data/corpus-manifest.json`](./data/corpus-manifest.json), [`scripts/fetch_corpus.py`](./scripts/fetch_corpus.py) | Lists the public source documents with their licenses and downloads them into `data/raw/` (not tracked); for Project Gutenberg files it keeps only the text between the START and END markers and fails if they are missing |
| Chunks | [`../rag-knowledge-base/scripts/export-corpus.ts`](../rag-knowledge-base/scripts/export-corpus.ts), [`scripts/corpus_stats.py`](./scripts/corpus_stats.py) | Chunks the corpus with the app's own extraction and chunking code, then writes a quality report |
| Retrieval simulation | [`ragft/corpus.py`](./ragft/corpus.py), [`ragft/retrieval_sim.py`](./ragft/retrieval_sim.py) | Builds each training context inside one library with a small BM25: the gold chunk plus plausible neighbours, or a hard negative with the gold chunk and its overlapping neighbours removed |
| Teacher generation | [`ragft/teacher.py`](./ragft/teacher.py), [`ragft/client.py`](./ragft/client.py) | Generates questions with gpt-6-luna, then answers through the production system prompt and sampling settings; every call is cached on disk under a key that includes the model and the sampling |
| Repair and filter | [`ragft/filters.py`](./ragft/filters.py) | Rewrites near-miss citations to the exact document name and source span, then rejects anything that still fails, including a gold chunk cited under another document's name, a question that refers to "the passage", a number in the answer prose that is nowhere in the sources, question or history, and a fully answerable target that says the sources lack the answer; every repair and rejection is counted |
| Split | [`ragft/split.py`](./ragft/split.py) | Splits by library so no document appears in more than one of train, validation and test |
| Build | [`scripts/build_dataset.py`](./scripts/build_dataset.py) | Runs the stages above with a thread pool and writes the candidates, the kept set, the three splits and the stats ([`results/phase1/dataset-stats.json`](./results/phase1/dataset-stats.json)) |
| Serving | [`scripts/serve.sh`](./scripts/serve.sh), [`scripts/serve-bg.sh`](./scripts/serve-bg.sh), [`scripts/smoke_serve.py`](./scripts/smoke_serve.py) | Serves a model with vLLM under the fixed name `rag-grounded` and streams the golden prompts through it as a gate |
| Training smoke test | [`scripts/smoke_train.py`](./scripts/smoke_train.py) | 4-bit load, proof that the loss covers the assistant completion only, throughput and peak VRAM. It is not the training recipe |
| Scoring | [`scripts/rescore.py`](./scripts/rescore.py) | Re-scores the app's generation-eval output under the current contract without calling a model |

The app reaches a served model through three environment variables
(`CHAT_BASE_URL`, `CHAT_MODEL_ID`, `CHAT_API_KEY`), with no change to its
route or UI. Embeddings always stay on OpenAI.

### The teacher: gpt-6-luna with reasoning effort "none"

The teacher was gpt-4o-mini until 2026-12-28. OpenAI shuts that model down on
2027-01-14 and names gpt-6-luna as the replacement (deprecations page, checked
2026-12-28). The teacher default (`DEFAULT_OPENAI_MODEL` in
[`ragft/client.py`](./ragft/client.py), `--teacher` in
[`scripts/build_dataset.py`](./scripts/build_dataset.py)) and the app's
default answer model (`CHAT_MODEL` in
[`prompt.ts`](../rag-knowledge-base/src/lib/rag/prompt.ts)) are both
gpt-6-luna now. One dataset must not mix teachers, so the switch was made
before the full build.

gpt-6-luna is a reasoning model and its default effort is medium. Requests to
it are sent with reasoning effort "none", for two reasons checked against the
live API on 2026-12-28:

- At any other effort the API rejects a custom temperature with HTTP 400. At
  "none" the contract's pinned sampling applies (temperature 0.2, 1024 output
  tokens), the same as for the app and the student.
- The output cap counts reasoning tokens. At "none" no reasoning tokens are
  billed and the whole cap is visible answer.

The API also rejects `max_tokens` for this model, so the cap is sent as
`max_completion_tokens`. Requests to vLLM are unchanged: `temperature` and
`max_tokens`, and never a reasoning field. The request is shaped per endpoint
in one function, `ChatClient.request_kwargs`. The contract sha256 did not
change (`00e407e9…`), because the contract describes the prompt and not the
model that answers it.

## Status

| Phase | State |
|---|---|
| 0. Setup and seam | Done 2026-10-13 |
| 1. Dataset | Built 2027-01-01 (3,527 examples); Hub push not done |
| 2. Baseline eval | Not started |
| 3. Training | Not started |
| 4. Eval and analysis | Not started |
| 5. Serving and integration | Not started |
| 6. Packaging | Not started |

### In-app baselines on the Aurora fixture

The app's production answer path (real hybrid retrieval, real prompt) was run
on the 12 questions of the Aurora test handbook: on 2026-10-13 for
gpt-4o-mini and the base model, and on 2027-01-01 for gpt-6-luna. Question 1
is excluded because the system prompt's format example contains its answer,
which leaves **n=11**. Scored under contract `00e407e9…`.

| Metric (n=11) | gpt-4o-mini (2026-10-13, old chunks) | Qwen3-4B-Instruct-2507, base (2026-10-13, old chunks) | gpt-6-luna (2027-01-01, fixed chunks) |
|---|---|---|---|
| Citation precision, lenient | 45.5% (5 of 11 citations) | 30.0% (3 of 10 citations) | 54.5% (6 of 11 citations) |
| Citation precision, strict | 0.0% | 30.0% | 54.5% (6 of 11 citations) |
| Replies with at least one valid citation | 45.5% | 27.3% | 54.5% (6 of 11 replies) |
| Format-compliant replies | 100% | 100% | 100% (11 of 11) |
| Median time to first token | 773 ms | 347 ms | 278 ms |

The gpt-6-luna column is not a controlled comparison with the other two. It
was measured on the chunks the fixed chunker produces (the fixture was
re-uploaded on 2027-01-01), the other columns on chunks from the old
chunker, and n=11 is tiny. The gpt-4o-mini column is a historical reference:
that model was the hosted default when it was measured and cannot be
measured again after OpenAI shuts it down on 2027-01-14.

gpt-6-luna on all 12 questions (q1 included; `npm run eval:generation`,
temperature 0.2, 1024 output tokens, reasoning effort "none"):

- 12 of 12 answered, 12 of 12 replies format-compliant, exactly one citation
  per reply, and every citation names the correct document.
- 6 of 12 citations valid (50.0%), the same under the strict and the lenient
  rule, because gpt-6-luna does not wrap its quotes in quotation marks.
- The 6 invalid citations: 2 are verbatim but longer than the 200-character
  limit (q2, q7); 1 is both non-verbatim and too long (q8); 3 are within the
  limit but not verbatim (q1, q5, q11), where the model dropped markdown
  markers such as a leading `- ` and `**` from the source text.
- Median time to first token 315.5 ms, median total latency 620 ms (n=12).

Raw rows:
[`results/phase0/generation-gpt-6-luna-2027-01-01.jsonl`](./results/phase0/generation-gpt-6-luna-2027-01-01.jsonl).
The larger frozen baseline on the held-out test set still belongs to
Phase 2.

The sample is small, so these are baselines to beat and not a benchmark.
gpt-4o-mini wraps every quote in quotation marks, which fails the strict rule;
its remaining misses are wrong document names and light paraphrases. The base
4B model copies text verbatim but often cites the wrong document name.
gpt-6-luna names the right document but quotes too much or strips markdown
markers. All of these failure modes are training targets. The latency row
compares a hosted API with a local RTX 3060 and is not a like-for-like
measurement.

Sources: [`results/phase0/`](./results/phase0); the 2026-10-13 records are
re-scored into
[`rescore-lenient-contract.json`](./results/phase0/rescore-lenient-contract.json).
The files in [`results/smoke/`](./results/smoke) are the 2026-10-12 smoke
records, written under the earlier contract hash `943f4e1c…`.

Also measured in Phase 0 on the RTX 3060 12 GB: vLLM 0.31 serves the 4B in
bf16 at 10.9 GB, and QLoRA r=16 trains it at about 600 tokens/s with a 3.4 GB
peak (50-step smoke run).

### Phase 1: the dataset

- **Corpus:** 101 public documents in 16 libraries, collected 2026-10-13
  (104 files after splitting over-long texts, 45 of them PDFs). Re-exported
  on 2026-12-28 with the fixed chunker and PDF extraction (12,645 chunks),
  and again on 2027-01-01 after the Project Gutenberg header and licence were
  stripped from the 12 Gutenberg documents: 12,332 chunks, and 100 of 104
  files pass the quality heuristics. Report:
  [`results/phase1/corpus-report.md`](./results/phase1/corpus-report.md).
- **Build pipeline:** implemented and unit-tested (92 tests on 2027-01-01).
- **Dataset:** built on 2027-01-01, 3,527 examples (train 2,881 /
  validation 166 / test 480). See
  [Full build](#full-build-of-2027-01-01-gpt-6-luna-12332-chunks) below,
  [`results/phase1/dataset-stats.json`](./results/phase1/dataset-stats.json)
  and [`results/phase1/dataset-card.md`](./results/phase1/dataset-card.md).
  Not published.

#### Re-chunk (2026-12-28)

The app's chunker used to drop the separator it split on, and PDF extraction
left pdf-parse page-marker lines such as `-- 1 of 2 --` in the text. Both are
fixed in the app. Every chunk is now a verbatim slice of the input, so
sentence-ending punctuation, newlines and list structure survive. The overlap
starts on a word boundary and is at most 200 characters, and a chunk is still
at most 1000 characters. Chunk size and overlap did not change, so the
contract hash did not either.

| Corpus, 104 files | Before (2026-10-13 export) | After (2026-12-28 export) |
|---|---|---|
| Chunks | 12,735 | 12,645 |
| Chunks containing a page marker | 2,412 | 0 |
| Chunks starting mid-word | 7,798 | 0 |
| Files passing the quality heuristics | 101 of 104 | 100 of 104 |

The four flagged files are flagged for a high share of short lines (two PDFs
and two Wikipedia articles) and are kept.

A third export followed on 2027-01-01, after the Project Gutenberg wrapper
was stripped (see [the read of the dry run](#read-of-the-2026-12-28-dry-run-and-fixes-2027-01-01)):
12,332 chunks in the same 104 files, 100 of 104 passing the heuristics. The
full build used that export.

#### Dry run of 2026-12-28 (gpt-6-luna, 12,645-chunk export)

Seed 20261023, 5 workers, contract `00e407e9…`, planned mix 60 single, 10
two-gold, 18 negative, 5 partial, 7 multi-turn.

- **102 of 113 candidates kept (90.3%)**, with all 16 libraries represented
  among the kept examples (between 2 and 9 each).
- 192 fresh teacher calls and 43 cache hits, 46 s. The hits are gpt-6-luna
  answers from a run minutes earlier. None is a gpt-4o-mini answer: the
  cache key includes the model and the sampling.
- Rejected (11 of 113): `gold_not_cited` 6, and one each of
  `answerable_abstained`, `quote_not_verbatim`,
  `partial_uncovered_not_acknowledged`, `partial_covered_part_missing` and
  `near_duplicate_question`.
- Kept by type (n=102): single 65, negative 18, two-gold 10, partial 3,
  multi-turn 6.

Two pipeline changes went in before this run. The gold-chunk pool is now
shuffled, because a first run the same day (95 of 101 kept) drew its
candidates library by library and kept nothing from five of the 16
libraries, the three Wikipedia ones among them. A new filter, `answerable_abstained`, rejects a
fully answerable target that hedges ("the sources do not specify").

Weak spots read from this run:

- The partial type yields about 3 of 5 candidates.
- `quote_shortened` repairs (9 in this run) can produce a quote that starts
  mid-sentence.
- Fiction dialogue is occasionally misread by the teacher.

One run of 113 candidates is a check of the pipeline, not an estimate of the
full build's kept rate. The dry-run files are local and not in the
repository.

#### Read of the 2026-12-28 dry run, and fixes (2027-01-01)

All 113 candidates of that dry run were read on 2027-01-01. Faults found in
examples the filters had kept:

- Project Gutenberg's header and licence text was used as gold text. It is
  identical in every Gutenberg file (18 KB, 83% of the Bill of Rights file).
  Because the same passage sat under several document names, one kept
  example cited the wrong document.
- Quotes shortened to the 200-character limit began or ended mid-sentence.
- Some questions referred to "the passage", which a user of the app never
  sees.
- Targets carried trailing spaces.
- One answer's prose stated CFR paragraph letters that its quote did not
  contain.

Fixes, in commit `dea51ee`:

- `strip_gutenberg` in [`scripts/fetch_corpus.py`](./scripts/fetch_corpus.py)
  keeps only the text between Project Gutenberg's START and END marker lines
  and raises an error when a marker is missing. The 12 Gutenberg documents
  were fetched again and the corpus re-exported: 12,332 chunks (was 12,645),
  still 101 documents, 104 files and 16 libraries.
- In [`ragft/filters.py`](./ragft/filters.py): a gold chunk counts as cited
  only when the citation names the gold document; `question_refers_to_passage`
  rejects questions about "the passage", "this excerpt" and similar wording;
  `number_not_in_sources` rejects an answer whose prose contains a number
  found nowhere in the sources, the question or the history; trailing
  whitespace is stripped from every target line; `shorten_quote` prefers a
  window of whole sentences, then one that starts and ends at a clause edge.
- In [`ragft/teacher.py`](./ragft/teacher.py): the question prompt explains
  that the user uploaded whole documents and never sees passages, so the
  question must name its subject.
- In [`scripts/build_dataset.py`](./scripts/build_dataset.py): `TYPE_BOOST`
  plans extra candidates for the types that lose the most to the filters
  (partial 1.3, two-gold 1.2, multi-turn 1.4), on top of `--oversample`.

Validation dry run after the fixes (2027-01-01, gpt-6-luna, 12,332 chunks):
**269 of 327 candidates kept (82.3%)**. Rejected (58 of 327):
`gold_not_cited` 26, `quote_not_verbatim` 10, `question_refers_to_passage`
8, `partial_covered_part_missing` 5, `near_duplicate_question` 5,
`answerable_abstained` 2, `partial_uncovered_not_acknowledged` 2. Its files
are local and not in the repository.

#### Full build of 2027-01-01 (gpt-6-luna, 12,332 chunks)

```bash
python scripts/build_dataset.py --target 3000 --oversample 1.25 --workers 6
```

Seed 20261023, contract sha256
`00e407e90e90cac386c799ff360373dd7b820f3d4dfeee093ebad79d6b12ce19`. Every
number in this section is from
[`results/phase1/dataset-stats.json`](./results/phase1/dataset-stats.json)
or [`results/phase1/dataset-card.md`](./results/phase1/dataset-card.md).

- **3,527 of 3,963 candidates kept (89.0%).**
- 8,256 teacher calls plus 410 cache hits, 1,220 s, 6 workers.
- The gold pool held 3,494 chunks and was not exhausted.

| Type | Kept (n=3,527) | Share |
|---|---|---|
| single | 2,032 | 57.6% |
| negative | 671 | 19.0% |
| two_gold | 393 | 11.1% |
| partial | 165 | 4.7% |
| multi-turn, answerable | 151 | 4.3% |
| multi-turn, empty sources | 63 | 1.8% |
| multi-turn, uncovered | 52 | 1.5% |

The three multi-turn variants add up to 266 (7.5%).

| Split | Examples | Libraries |
|---|---|---|
| train | 2,881 | 13 |
| validation | 166 | 1 (`rust-book`) |
| test | 480 | 2 (`health-guides`, `wikipedia-technology`) |

The split is by library, so no library and no document is in two splits.

| Rejected for | Count | Share of 3,963 candidates |
|---|---|---|
| `gold_not_cited` | 205 | 5.2% |
| `near_duplicate_question` | 51 | 1.3% |
| `quote_not_verbatim` | 49 | 1.2% |
| `partial_covered_part_missing` | 49 | 1.2% |
| `question_refers_to_passage` | 42 | 1.1% |
| `partial_uncovered_not_acknowledged` | 14 | 0.4% |
| `number_not_in_sources` | 13 | 0.3% |
| `answerable_abstained` | 11 | 0.3% |
| `no_citation` | 2 | 0.1% |

Dropped before the filter chain: 130 questions and 24 two-part questions
whose answer span was not in the chunk, and 338 negative candidates that the
second teacher call found still answerable. 1,736 of the 3,963 candidates
had at least one citation repaired (1,503 of the 3,527 kept). 2,462 kept
examples name documents by filename and 1,065 by title; 279 show fewer than
five passages.

After the build all 3,527 examples were re-verified independently of the
build script: every citation is valid under the contract checker, no refusal
carries a citation, no example id repeats, and no library is in two splits.

The data files (`train.jsonl`, `validation.jsonl`, `test.jsonl` and the
candidates) stay in `data/generated/`, which is gitignored. The stats file
and the dataset card are tracked. The card lists the dataset's limitations:
it is synthetic, it has one teacher, and the answer prose was checked by
people only in the fully read 113-candidate dry run and in samples of later
runs.

#### Earlier dry runs (gpt-4o-mini, old chunks)

Kept as history. They used the previous teacher and the old chunks, so their
rates are not comparable with the run above.

- 2026-10-23: 9 of 30 candidates kept.
- 2026-11-06: 90 of 101 kept (89.1%), after near-miss repair, a reworded
  two-source question prompt and concurrency were added. That run mostly
  replayed cached teacher answers, so it measured the repairs and filters and
  not a fresh sample.

### Not done yet

- The dataset has not been pushed to the Hugging Face Hub. The card is
  written; `scripts/push_dataset.py` is not, and the push waits for the
  owner's go-ahead. This is the one open part of Phase 1.
- The Phase 2 metric module (bootstrap intervals, abstention metrics, a judge
  for correctness) is not written. `scripts/rescore.py` is the small version.
- There is no training script beyond the smoke test, no fine-tuned model, no
  ablations, no serving gateway and no cost measurement.

### Open items

The teacher question, the re-chunk and the licence were settled on 2026-12-28
and are no longer open. What remains, also recorded in the
[`PLAN.md`](./PLAN.md) status block:

- The gpt-6-luna baseline so far is the 12-question in-app run of 2027-01-01
  (see the baselines above). The larger frozen baseline on the held-out test
  set is measured in Phase 2.
- The Supabase project, unreachable on 2026-12-28, was restored by the owner
  on 2026-12-29. The Aurora fixture was re-uploaded on 2027-01-01 and the
  retrieval eval re-run on its 10 new chunks
  (`rag-knowledge-base/eval-results.md`, n=12): dense-only hit@5 1.000, MRR
  0.878; hybrid hit@5 1.000, MRR 0.944. The 2026-10-13 table, measured on
  old-style chunks (dense-only 0.917 / 0.861, hybrid 1.000 / 0.944), is
  archived at
  [`results/phase0/retrieval-eval-results-2026-10-13.md`](./results/phase0/retrieval-eval-results-2026-10-13.md).
  Any other document stored in a database before 2026-12-28 was chunked by
  the old code and needs re-uploading.
- The gpt-4o-mini and base-model baselines (2026-10-13, n=11) were measured
  on old-style chunks and have not been re-run.
- The gpt-4o-mini baseline cannot be re-measured after OpenAI shuts the
  model down on 2027-01-14.
- The app's chat-panel fix of 2026-12-28 was confirmed in a browser by the
  owner on 2027-01-01 (cited answers on the re-uploaded Aurora fixture, and
  the conversation persisted). The app is not deployed.
- Supabase's anon and authenticated roles keep their default table grants,
  which row-level security blocks. Revoking them is an option that has not
  been decided.
- The base model stays Qwen3-4B-Instruct-2507 (text-only, non-thinking, and
  the model measured on this GPU). Qwen3.5-4B is re-checked at the start of
  Phase 3.
- The locked Python stack is about 12 weeks old (vLLM 0.31). It is upgraded
  as one set before Phase 3.

## Setup

Training and serving need Linux and an NVIDIA GPU. The setup used here is
Windows with WSL2 (Ubuntu), an RTX 3060 12 GB, Python 3.12 managed by `uv`,
and the code on the Windows drive. The venv and the Hugging Face cache live
on the Linux filesystem because `/mnt/<drive>` is slow for many small files.
Use the Windows NVIDIA driver only; do not install a Linux NVIDIA driver
inside WSL.

The scripts default to `CODE=/mnt/d/dev/RAG/rag-finetune` and
`VENV=~/.venvs/ragft`. Set `CODE` and `VENV` if your paths differ. Run them
in this order, inside Ubuntu, from this folder:

```bash
# 1. System packages, once, as root. From Windows, in this folder:
#      wsl -d Ubuntu -u root -- bash scripts/setup-ubuntu.sh --system

# 2. uv, Python 3.12, the venv, HF_HOME
bash scripts/setup-ubuntu.sh

# 3. Dependencies, at the versions in requirements.lock.txt
bash scripts/install-deps.sh

# 4. Base models into the Hugging Face cache (about 12 GB)
bash scripts/download-models.sh

# 5. Keys: HF_TOKEN, WANDB_API_KEY, OPENAI_API_KEY
#    Never `source` this file in a shell. The scripts load it with
#    python-dotenv.
cp .env.example .env

# 6. Health check: tests, compile, installed stack, GPU
bash scripts/check-env.sh
```

`install-deps.sh` was changed on 2026-12-28 to install from the lock file by
default (`--refresh` re-resolves). That path has been syntax-checked but not
yet run end to end.

To serve the base model and check it against the contract's golden prompts:

```bash
bash scripts/serve-bg.sh            # prints READY when /v1/models answers
source ~/.venvs/ragft/bin/activate
python scripts/smoke_serve.py --all
bash scripts/serve-bg.sh --stop
```

To build a small dry run (spends a few cents of OpenAI usage, needs
`data/generated/chunks.jsonl` from the corpus steps):

```bash
python scripts/fetch_corpus.py
# in ../rag-knowledge-base:
#   npm run export:corpus -- --in <dir of source docs> --out <chunks.jsonl>
python scripts/build_dataset.py --limit 100 --dry-run
```

The full build of 2027-01-01 was
`python scripts/build_dataset.py --target 3000 --oversample 1.25 --workers 6`
(8,256 teacher calls, 1,220 s).

WSL memory is set in `%USERPROFILE%\.wslconfig`; this setup uses 10 GB of
memory and a 24 GB swap file.

## Tests

```bash
python -m pytest -q
```

92 tests on 2027-01-01 (83 on 2026-12-28). They need no GPU, no network and no API key: the
contract, corpus, retrieval, filter, split and teacher tests use the standard
library and stub clients. Tests that import `openai` or `python-dotenv` skip
when those packages are missing. The contract test reads the app's contract
file, so it needs the whole repository checked out.

The repository's CI workflow
([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)) runs this suite
with `pytest`, `openai` and `python-dotenv` installed, next to the app's
lint, typecheck and unit tests on Node 26. The workflow has run on GitHub and
is green on `main` for pushes through commit `5545eda`.

## License

The code is under the MIT license ([`LICENSE`](../LICENSE) at the repository
root). The corpus documents keep their own licenses, listed in
[`data/corpus-manifest.json`](./data/corpus-manifest.json), and are not in
git.

## Layout

```
rag-finetune/
  ragft/                  package: contract, corpus, retrieval_sim, teacher,
                          client, filters, split
  scripts/                build, corpus, serving, smoke and setup scripts
  tests/                  pytest suite
  data/
    corpus-manifest.json  tracked: sources, licenses, selection criteria
    raw/, generated/      not tracked: downloads, chunks, dry runs, cache,
                          the built dataset (train/validation/test JSONL)
  results/                tracked: phase0, phase1 (corpus report, dataset
                          stats, dataset card) and smoke records
  PLAN.md                 the plan, with a dated status block
  PROGRESS.md             dated log of every step, failures included
  pyproject.toml          dependencies (lower bounds)
  requirements.lock.txt   the exact versions the measurements were taken on
```

## Further reading

- [`PLAN.md`](./PLAN.md): the integration-checked plan, the phase
  definitions and exit criteria, risks, and what a result may honestly claim.
- [`PROGRESS.md`](./PROGRESS.md): the dated log, including what failed and
  how it was fixed.
- [`prompt-contract.json`](../rag-knowledge-base/contract/prompt-contract.json):
  the contract both halves are pinned to.
- [`rag-knowledge-base/README.md`](../rag-knowledge-base/README.md): the app.
