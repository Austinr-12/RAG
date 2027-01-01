# rag-finetune progress log

Running log of what has been done, in order, so any future session can pick up
without re-deriving state. Newest entries at the bottom. The plan itself and
the current status block live in `PLAN.md`; this file is the step-by-step
record. Update this file whenever a step finishes, succeeds or fails.

Conventions:
- Each entry: date, what was done, exact commands or files, outcome, and what
  it unblocks. Failures are logged too, with the fix.
- Windows paths use backslashes, Ubuntu paths use forward slashes.
- Secrets never go here. Only names of env vars.

## Where things live

| Thing | Location |
|---|---|
| Code (git-tracked, edited from Windows) | `D:\dev\RAG\rag-finetune` = `/mnt/d/dev/RAG/rag-finetune` in Ubuntu (moved from C: on 2026-10-30) |
| Ubuntu distro disk image | `D:\wsl\Ubuntu\ext4.vhdx` (moved from C: on 2026-10-11) |
| WSL global config | `%USERPROFILE%\.wslconfig` |
| Python venv | `~/.venvs/ragft` in Ubuntu (Linux filesystem, not `/mnt/<drive>`) |
| Hugging Face cache | `~/hf` in Ubuntu (`HF_HOME`) |
| Secrets | `rag-finetune/.env` (gitignored): `HF_TOKEN`, `WANDB_API_KEY`, `OPENAI_API_KEY` |
| App contract file | `../rag-knowledge-base/contract/prompt-contract.json` |

## Log

### 2026-10-11 — Phase 0 kickoff

- Machine audit done. (The audit and the Phase 0 start sequence first lived
  in the `PLAN.md` status block; that block was replaced by a dated status on
  2026-12-28 and this entry is the record.) Summary: WSL 2.7.14 + Ubuntu
  26.04.1 present and fresh; RTX 3060 12 GB visible inside WSL; host driver
  616.92 reports CUDA 13.4 (never install a Linux NVIDIA driver inside WSL);
  Ubuntu Python 3.14, which vLLM 0.31 does not support (3.10 to 3.13, 3.12
  recommended), so the venv uses a uv-managed 3.12; WSL RAM capped at 7 GB of
  the host's 15.8 GB; distro vhdx on C: with 44 GB free; OpenAI still
  `429 credit_balance_exhausted`.
- Base model decision re-verified: Qwen3-4B-Instruct-2507 headline,
  Qwen3-1.7B (thinking off) for ablations. Qwen3.5-4B rejected for now
  (needs transformers/vLLM from main, has a vision encoder).
- **Step 1 done (Windows side).** `wsl --manage Ubuntu --move D:\wsl\Ubuntu`
  moved the 1.4 GB distro image off C:. Wrote `%USERPROFILE%\.wslconfig`
  (memory 10GB, swap 24GB at `D:\wsl\swap.vhdx`, localhostForwarding). After
  `wsl --shutdown`, Ubuntu shows 10 GB RAM, 24 GB swap, 955 GB free on `/`,
  GPU visible.
- Scaffolding written: `pyproject.toml` (package `ragft`, Python 3.12,
  deps), `.env.example`, `.gitattributes` (LF for .sh/.py), and
  `scripts/setup-ubuntu.sh` (idempotent env setup, `--system` part as root).
- **Step 2 done (Ubuntu user env).** `scripts/setup-ubuntu.sh --system` as
  root installed gcc 15.2, git 2.53, curl. The user part installed uv 0.13.0,
  CPython 3.12.15, venv at `~/.venvs/ragft`, `HF_HOME=~/hf`, and the `ragft`
  alias in `~/.bashrc`.
- **Step 3 started (background).** `uv pip install vllm` then `-e .` then
  `uv pip freeze > requirements.lock.txt`, log at `~/install.log` in Ubuntu
  (ends with `INSTALL_OK` or `INSTALL_FAILED`). Model downloads
  Qwen/Qwen3-4B-Instruct-2507 and Qwen/Qwen3-1.7B into `~/hf`, log at
  `~/download.log` (ends with `DL_OK` or `DL_FAILED`).
- **Step 3 relaunched correctly.** First attempt never started: PowerShell
  expands `$HOME` inside double-quoted strings before Ubuntu sees the command.
  Lesson: put background work in a script file and launch it with
  `wsl.exe -d Ubuntu -- bash -c 'setsid nohup bash <script> > ~/x.log 2>&1 < /dev/null &'`
  from Git Bash (single quotes). Scripts: `scripts/install-deps.sh` (log
  `~/install.log`, ends `INSTALL_OK`/`INSTALL_FAILED`, also prints installed
  versions and freezes `requirements.lock.txt`) and
  `scripts/download-models.sh` (log `~/download.log`, ends `DL_OK`/`DL_FAILED`).
  vLLM 0.31 pulled the CUDA 13 torch stack (`nvidia-cudnn-cu13`), which the
  616.92 driver (CUDA 13.4) supports.
- Code written for Phase 0 steps 5 and 6: `ragft/client.py` (the single
  OpenAI-compatible streaming client with contract sampling and TTFT),
  `scripts/serve.sh` (vLLM flags for the 3060), `scripts/smoke_serve.py`
  (golden prompts through the served model, citation-scanned, exit 1 on
  failure), `scripts/smoke_train.py` (4-bit load, template print, masked-label
  proof, 50-step throughput and peak VRAM, summary JSON, W&B optional).
  None of these have run yet; they wait on the install.
- **Step 4 half done.** `tests/test_contract.py` passes on the Ubuntu venv
  Python 3.12 (5 tests, contract sha256 `943f4e1c…`). The three new Python
  files compile. `scripts/check-env.sh` added as the start-of-session health
  check (contract test, compile, installed stack, GPU, HF cache). The
  `torch.cuda` check waits on the install.
- Qwen/Qwen3-4B-Instruct-2507 downloaded (7.6 GB in `~/hf/hub`), Qwen3-1.7B in
  progress.
- Lesson for ad-hoc Ubuntu commands from this harness: Git Bash mangles
  `$VAR` inside `wsl.exe -- bash -c '...'`; use PowerShell with a
  single-quoted string instead, e.g.
  `wsl -d Ubuntu -- bash -c 'source ~/.venvs/ragft/bin/activate; python ...'`.
- **Step 3 done.** `~/install.log` ended `INSTALL_OK`. Installed into
  `~/.venvs/ragft` (8.3 GB): torch 2.13.0+cu130 (CUDA available), transformers
  5.17.0, trl 1.15.0, peft 0.21.2, bitsandbytes 0.50.2, vllm 0.31.0, wandb
  0.30.0. Exact set frozen in `requirements.lock.txt`. Both base models are in
  `~/hf/hub` (12 GB total): Qwen3-4B-Instruct-2507 and Qwen3-1.7B.
- Note for the training script: transformers 5.x and TRL 1.x are newer than
  the APIs the plan was written against; `scripts/smoke_train.py` uses the
  TRL 1.x names (`max_length`, `completion_only_loss`, `processing_class`).
  Fix forward if the first run objects.
- `scripts/serve-bg.sh` added: starts vLLM detached, blocks until
  `/v1/models` answers 200 or the log shows a Traceback, `--stop` and
  `--status` subcommands. Log at `~/vllm.log`.
- **GPU contention noted.** At 21:55 the GPU already had 3.2 GB in use by
  other processes on Windows. Serving the 4B in bf16 needs about 10 GB, so
  step 5 (vLLM serve + `smoke_serve.py`) waits for an idle GPU. Step 6
  launched anyway with `--steps 20` for the template and masking checks; its
  tokens/s is contaminated by the other GPU load and must be re-measured on
  an idle GPU.
  Launched with `scripts/run-bg.sh smoke4b python scripts/smoke_train.py
  --no-wandb --steps 20`, log `~/smoke4b.log`, ends with `EXIT=<code>`.

### 2026-10-11 evening — paused

- The session that launched `smoke4b` ended while it was running; WSL shut
  down with it and the detached run died before flushing anything
  (`~/smoke4b.log` is 0 bytes). **The training smoke test has not run yet.** Fix applied:
  `scripts/run-bg.sh` now exports `PYTHONUNBUFFERED=1` so partial output
  survives a kill.
- Paused: the GPU was needed elsewhere. WSL shut down with `wsl --shutdown`;
  nothing of ours is running.
- Phase 0 state: steps 1 to 4 done, step 5 (serve + `smoke_serve.py`) and
  step 6 (`smoke_train.py` on 4B and 1.7B) not started, step 7 waits on
  OpenAI credits.

**Resume checklist for tomorrow (idle GPU, nothing else using VRAM):**

1. `wsl -d Ubuntu -- bash /mnt/d/dev/RAG/rag-finetune/scripts/check-env.sh`
   should show the full stack and the GPU with under 1 GB used.
2. Serve: `bash scripts/serve-bg.sh` (prints READY), then
   `source ~/.venvs/ragft/bin/activate && python scripts/smoke_serve.py --json outputs/smoke/serve-base.json`.
   Then `bash scripts/serve-bg.sh --stop` to free VRAM.
3. Train smoke: `bash scripts/run-bg.sh smoke4b python scripts/smoke_train.py --no-wandb`
   (50 steps), wait for `EXIT=0` in `~/smoke4b.log`, read
   `outputs/smoke/Qwen3-4B-Instruct-2507/summary.json`. Then the same with
   `--model Qwen/Qwen3-1.7B --steps 20` as `smoke17b`.
4. If TRL 1.15 rejects an `SFTConfig` field, fix forward in
   `scripts/smoke_train.py` and note the change here.
5. Record tokens/s and peak VRAM in the PLAN.md status block; size Phase 1
   and Phase 3 from them.
6. Still needed from the user: OpenAI credits (about $20), `HF_TOKEN` and
   `WANDB_API_KEY` in `rag-finetune/.env`.
- **Shutdown gotcha, fixed.** `wsl --shutdown` kept being undone within
  seconds. Cause: the three background PowerShell wait loops from the
  earlier session (install, download, smoke4b) outlived that session and kept
  running `wsl -d Ubuntu -- grep ...` every 20 s, which boots the VM. Stopped
  them by PID, then `wsl --shutdown` held. Lesson: before pausing, kill
  leftover wait loops (`Get-CimInstance Win32_Process -Filter "name='powershell.exe'"`
  filtered on `grep -q` + `wsl` in CommandLine), then shut down.

### 2026-10-12 — Phase 0 resumed

- GPU idle at start (0.5 GB used). OpenAI credits live (chat ping HTTP 200).
  `HF_TOKEN`, `WANDB_API_KEY`, `OPENAI_API_KEY` were saved in the app's
  `.env`; copied by name into `rag-finetune/.env` (gitignored). The app's
  copy was left in place.
- **gpt-4o-mini through `ragft.client` works** (`scripts/smoke_serve.py
  --openai --all`, output `outputs/smoke/serve-gpt4omini.json`): 2 of 3
  golden prompts pass. The failure is informative, not a harness bug: on the
  two-document prompt gpt-4o-mini wrapped both quotes in double quotes
  (`— "Every Aurora…"`), so the app's verbatim check marks them invalid.
  Record this as the first baseline observation for Phase 2 (strict vs
  lenient citation precision). TTFT 0.5 to 1.0 s, 1.0 to 1.3 s total.
- `npm run eval` (HNSW gate) failed before reaching OpenAI:
  Supabase pooler answered `tenant/user postgres.<ref> not found`. Diagnosing
  (likely the free-tier project was paused after three idle weeks).
- **Database unreachable, user action needed.** Both `DATABASE_URL` (pooler
  :6543) and `DIRECT_URL` (pooler :5432) return
  `(ENOTFOUND) tenant/user postgres.<project-ref> not found` from
  `<region>.pooler.supabase.com`. That is Supavisor saying the project
  does not exist on that pooler: a free-tier project paused after inactivity
  (last verified 2026-09-21), or deleted. Fix: restore the project in the
  Supabase dashboard, then re-run `npm run eval`. If the project was
  recreated instead, the URLs, password and the Aurora upload all need
  redoing. Blocks: HNSW gate, `npm run eval:generation`, in-app end-to-end
  check (Phase 0 step 7), Phase 5. Does not block Phase 0 GPU steps or
  Phase 1 corpus work.
- **vLLM first start failed** (`~/vllm.log`): weights loaded (9.3 GB on GPU,
  FlashAttention 2 backend chosen), then torch inductor failed during the
  compile phase of memory profiling. The visible exception,
  `PermissionError: [Errno 13] Permission denied: 'nvcc'`, is a red herring:
  there is no nvcc, and Python reports PermissionError instead of
  FileNotFoundError because WSL appends Windows PATH entries that include an
  unreadable `systemprofile` folder. That call happens while inductor writes
  a crash repro, so the primary error is masked. Diagnosing with a minimal
  `torch.compile` test under a PATH without `/mnt/` entries. Fallback if it
  stays broken: `--enforce-eager` for the seam check (no torch.compile, no
  CUDA graphs; latency numbers from that mode are not final).
- Harness lesson (root cause of every quoting failure so far): `wsl.exe --`
  runs the rest of the line through the Linux login shell before `bash -c`
  sees it, so `$VAR`, `$(...)` and inner double quotes get expanded or
  stripped once too often. Ad-hoc diagnostics now go into a script file in
  the scratchpad and run as `wsl.exe -d Ubuntu -- bash /mnt/c/.../script.sh`.
- **vLLM second start, real cause found.** With Windows PATH entries
  stripped, the masked error appeared: FlashInfer's JIT sampler needs
  `nvcc` (`Could not find nvcc and default cuda_home='/usr/local/cuda'
  doesn't exist`). The pip `nvidia-cuda-nvcc` 13.4 exists in the venv but
  FlashInfer's bundled headers are 13.0, so pointing `CUDA_HOME` at it fails
  with "CUDA compiler and CUDA toolkit headers are incompatible". Fix:
  `VLLM_USE_FLASHINFER_SAMPLER=0` in `scripts/serve.sh` (PyTorch sampler;
  torch.compile verified working separately). Later option if another JIT
  needs nvcc: install a matching toolkit (apt or runfile) and set
  `CUDA_HOME`.
- Client defaults switched from `localhost` to `127.0.0.1`
  (`ragft/client.py`, `scripts/smoke_serve.py`, `scripts/serve-bg.sh`): vLLM
  binds IPv4 and Python may resolve localhost to `::1` first.
- **Step 5 DONE: seam proven on the local GPU.** vLLM 0.31 serves
  Qwen3-4B-Instruct-2507 as `rag-grounded` (bf16, 8k context, FlashAttention 2,
  torch.compile + CUDA graphs, PyTorch sampler) using 10.9 GB of the 12 GB.
  Startup from cold: about 3.5 min (1 min imports, 67 s weight load, compile).
  `scripts/smoke_serve.py --all` through `ragft.client` against it
  (`outputs/smoke/serve-base.json`): full-top-k prompt PASS with a verbatim
  citation (TTFT 0.12 s, 1.7 s total); no-sources prompt PASS (abstains, no
  citation); two-documents prompt FAIL because the base model fabricated a
  quote ("Answer: How long is the warranty…") that is not in the source. That
  failure is the training target, not a harness problem. For comparison,
  gpt-4o-mini failed the two-documents prompt differently (quotation marks
  around otherwise verbatim quotes).
- Bug fixed in `scripts/serve-bg.sh --status`: it exited with the status of
  the wrong test and always reported ready. Now exits 1 unless `/v1/models`
  answers 200.
- **Open item for Phase 3 (ablation model).** Qwen3-1.7B's chat template
  renders an empty `<think>\n\n</think>` block inside the assistant turn of a
  training example, while the plain generation prompt ends at
  `<|im_start|>assistant\n` with no block (thinking on by default). Before
  ablations: render training and serving with `enable_thinking=False` on
  both sides (TRL `chat_template_kwargs` if supported, else pre-render), and
  serve with `--chat-template-kwargs '{"enable_thinking": false}'` or
  equivalent. The 4B Instruct-2507 has no think block and needs nothing.
- Session wrap-up 2026-10-12 19:07: no vLLM or training process running,
  GPU back to 0.5 GB. Uncommitted: `PROGRESS.md`, `scripts/serve-bg.sh`,
  `scripts/smoke_train.py`, new `results/smoke/`.

- **Step 6 DONE: training smoke tests pass on both models** (W&B project
  `rag-finetune`, runs `smoke-Qwen3-4B-Instruct-2507-r16-s50` and
  `smoke-Qwen3-1.7B-r16-s20`; summaries copied to `results/smoke/`).
  TRL 1.15 fixes applied in `scripts/smoke_train.py`: `warmup_ratio` →
  `warmup_steps`, `include_tokens_per_second` removed (tokens/s now derived
  from `trainer.state.num_input_tokens_seen`).

  | model | steps × accum | seq tokens | tok/s | peak VRAM | runtime |
  |---|---|---|---|---|---|
  | Qwen3-4B-Instruct-2507 (nf4, r=16) | 50 × 4 | ~1.5k | 598 | 3.4 GB | 485 s |
  | Qwen3-1.7B (nf4, r=16) | 20 × 4 | ~1.5k | 1292 | 1.8 GB | 90 s |

  Masking proof: supervised tokens are exactly the assistant completion
  (4.4% of the toy sequence; real answers will be longer). Loss on the toy
  set fell 2.03 → 0.03, which only shows the pipeline learns.
- **Sizing from these numbers.** 3,000 examples at about 2k tokens each is
  roughly 6M tokens per epoch: about 2.8 h per epoch for the 4B, 3 epochs in
  under 9 h. 1,000-example ablations on the 1.7B are about 25 min per epoch.
  VRAM headroom (8 GB unused) allows per-device batch 2 to 4, which should
  raise throughput; try in Phase 3.
- **Phase 0 exit reached except step 7.** Contract test green on Linux; the
  base model served on the 3060 answers a golden prompt with a valid
  citation through `ragft/client.py`; both smoke training runs logged to
  W&B. Step 7 (HNSW gate, in-app check) waits for the Supabase project.
- **Push blocked by GitHub secret scanning, fixed 2026-10-12.** The commit
  "more training setup" was rejected because
  `results/smoke/serve-gpt-4o-mini.json` contained the real OpenAI key:
  `smoke_serve.py` had written `endpoint.__dict__` into the JSON. Fix:
  the script now records only `model` and `base_url`; the key was stripped
  from the tracked and the `outputs/` copies; the unpushed commit was
  amended (a new commit on top would have left the key in history and the
  push would still fail) and pushed as `0124d42`. The key never reached the
  remote. Rotating it is optional insurance.
  Rule from now on: result files never carry credentials; check with
  `git grep -c -E 'sk-[A-Za-z0-9_-]{20,}|hf_[A-Za-z0-9]{20,}' HEAD` before
  pushing.
- **Security hardening after the push block (2026-10-12).**
  - Leaked commit `5efe88c` purged locally (`git reflog expire` + `gc`);
    it no longer exists anywhere.
  - Whole-history scan for key patterns (OpenAI, HF, AWS, GitHub tokens,
    DB URLs with passwords): the only matches are placeholder database URLs
    in `CREDENTIALS.md` and `.env.example`. No real secret in any commit.
  - `.env` files confirmed untracked and ignored in both projects;
    `outputs/` and `wandb/` ignored.
  - Pre-commit hook added at `.githooks/pre-commit` (repo root) and
    activated with `git config core.hooksPath .githooks`. It refuses any
    staged file containing a key-shaped string and prints a masked hit.
    Tested: fake key refused, clean file passes. On a fresh clone, run the
    `git config` line once.
  - `CREDENTIALS.md` status row updated: OpenAI key rotation recommended.
  - Still the user's call: rotate the OpenAI key (recommended), then update
    both `.env` files. Optional: enable secret scanning alerts in the GitHub
    repo settings so a future leak also notifies by email.
- **OpenAI key rotated by the user 2026-10-12, verified.** New key answers
  200 from both `.env` files (the fine-tune copy was synced from the app's
  file); the old key returns 401. `CREDENTIALS.md` row updated. Pre-commit
  hook committed by the user; `core.hooksPath` is set. Supabase restore
  still pending (their side was having trouble).

### 2026-10-13 — Phase 0 step 7 done, Phase 0 complete

- Supabase project restored by the user. The restore invalidated the DB
  password; the user reset it. Connection still failed with `28P01` because
  the new password contains a literal `%` followed by two hex characters,
  which URL clients decode. Fixed by writing `%` as `%25` in both URLs (the
  rewrite printed only character counts). `CREDENTIALS.md` row updated with
  the rule: percent-encode every password character outside `A-Za-z0-9-._~`.
  Data intact: 1 document, 10 chunks.
- **Retrieval gate passed:** `npm run eval` hybrid-rrf hit@5 1.000, MRR
  0.944, identical to the pre-index baseline. Dense-only 0.917 / 0.861.
- **In-app generation eval, 12 Aurora questions, real hybrid retrieval**
  (`results/phase0/`):

  | provider | format OK | citations verified | replies with a valid cite | median TTFT | median total |
  |---|---|---|---|---|---|
  | gpt-4o-mini | 100% | 0/12 | 0% | 868 ms | 1658 ms |
  | Qwen3-4B-Instruct-2507 base via vLLM | 100% | 3/11 | 25% | 347 ms | 2282 ms |

  Failure modes read from the JSONL: gpt-4o-mini wraps every quote in
  straight double quotes, so the strict verbatim rule fails all of them even
  though the text is exact. The base 4B copies text verbatim but cites the
  wrong document name on many answers (it reuses the title from the system
  prompt's format example instead of the filename), and q1's answer is in
  that example, as the plan predicted. The Windows app reaches the WSL vLLM
  on localhost; the custom provider path works end to end with zero UI
  changes.
- **Decision needed before Phase 1 (user):** should the app's citation
  verifier tolerate one pair of wrapping quotation marks around the quote?
  Recommendation: yes, strip straight or curly wrapping quotes before the
  substring check and re-export the contract. It keeps the comparison honest
  (gpt-4o-mini's quotes are exact) and the fine-tune is still measured on
  the strict rule as a second metric. Nothing is trained yet, so the
  contract hash change costs nothing now and a lot later.
- vLLM stopped; GPU free. Phase 1 (dataset) starts next.

### 2026-10-13 (later) — lenient quote rule, cleanup, corpus start

- **Decision taken: wrapping quotation marks are tolerated.** The app's
  `verifyCitation` now strips one pair of wrapping marks (straight, curly,
  guillemets; list exported as `citation.quoteWrapperPairs`) before the
  substring check; `verbatimStrict` reports the old no-stripping verdict.
  The Python mirror reads the pair list from the contract and reproduces the
  verdicts; a new golden case `quote-wrapped-in-quotation-marks` guards
  both sides. Checks: tsc clean, vitest 95/95, eslint clean, Python 5/5.
  **Contract sha256 changed: `943f4e1c…` → `00e407e9…`.** No dataset or
  model existed under the old hash, so nothing is invalidated.
- `scripts/rescore.py` re-scores any eval-generation JSONL under the current
  contract, no model calls. Phase 0 runs re-scored with q1 excluded (its
  answer is in the system prompt example); table in
  `results/phase0/rescore-lenient-contract.json`:

  | metric | gpt-4o-mini | Qwen3-4B base |
  |---|---|---|
  | citation precision, lenient | 45.5% | 30.0% |
  | citation precision, strict | 0.0% | 30.0% |
  | replies with ≥1 valid citation | 45.5% | 27.3% |
  | format-compliant | 100% | 100% |
  | median TTFT | 773 ms | 347 ms |

  Reading: after allowing quotation marks, gpt-4o-mini's remaining misses
  are wrong document names (title instead of filename) and light
  paraphrases; the base 4B's are mostly wrong names. Both are training
  targets.
- **Cleanup:** removed `rag-knowledge-base/scripts/test-chunker.ts`
  (superseded by `chunking.test.ts`), the untracked generated
  `scripts/fixtures/`, and local `outputs/smoke/` (tracked copies live in
  `results/smoke/`). README tree updated. Kept: `test-extract.ts` (only
  extraction check), `debug-retrieve.ts` (useful one-off), all tracking
  docs. `.gitignore` now keeps `results/**/*.jsonl` so the Phase 0 JSONLs
  are tracked (they were silently ignored before).
- **Phase 1 corpus started.** `data/corpus-manifest.json` lists 16
  libraries / 92 candidate documents with licenses and the selection
  criteria; `scripts/fetch_corpus.py` downloads into `data/raw/` (ignored),
  verifies PDF headers and text cleanliness, and writes
  `data/raw/fetch-report.json`. Sources: IRS, NIST, Copyright Office, SSA,
  OSHA, CFPB/FDIC/FTC/HUD, HHS/NIH, EPA/FEMA, USCIS (all public domain),
  CPython tutorial (PSF), Rust book (MIT/Apache), Django docs (BSD),
  Wikipedia via the extracts API (CC BY-SA 4.0), Project Gutenberg.
- **Phase 1 corpus collected (2026-10-13).** `scripts/fetch_corpus.py`
  (parallel, resumable, browser-style user agent, splits over-long texts
  into `-partNofM` files the way a user would upload them) fetched
  **101/101 manifest entries, 0 failures**: 78 MB, 45 PDFs. The app's own
  ingestion (`npm run export:corpus`) produced **12,735 chunks from 104
  files** in **16 libraries**; `scripts/corpus_stats.py` writes
  `results/phase1/corpus-report.md` (101/104 pass every heuristic; the 3
  flagged PDFs are real content with sidebars, a menu table and an address
  appendix, kept on purpose as realistic uploads).

  | library | docs | PDFs | chunks |
  |---|---|---|---|
  | tax-help (IRS) | 7 | 7 | 1869 |
  | security-standards (NIST) | 7 | 7 | 1827 |
  | classic-books (Gutenberg) | 6 | 0 | 1753 |
  | workplace-safety (OSHA) | 7 | 7 | 893 |
  | wikipedia-history / -science / -technology | 7 / 7 / 7 | 0 | 755 / 683 / 582 |
  | money-and-home (CFPB, Federal Reserve) | 5 | 5 | 661 |
  | health-guides (NHLBI) | 4 | 4 | 506 |
  | earth-and-space (USGS, NASA) | 4 | 4 | 313 |
  | python-tutorial (PSF) | 8 | 0 | 309 |
  | django-docs (BSD) | 7 | 0 | 273 |
  | us-founding-documents (Gutenberg, Federalist in 4 parts) | 6 (9 files) | 0 | 1845 |
  | rust-book (MIT/Apache) | 8 | 0 | 195 |
  | copyright-office | 7 | 7 | 138 |
  | home-hazards (EPA) | 4 | 4 | 133 |

  Dropped, recorded under `dropped_sources` in the manifest: SSA, USCIS,
  FEMA and CFPB files (hosts block scripted downloads with 403 even with a
  browser agent), four wrong URLs (404), and two HHS guides over the app's
  10 MB upload limit. Selection criteria are written in the manifest.
- **Next (Phase 1 continued):** build retrieval contexts per library with
  BM25 (gold chunk + plausible same-library neighbours, hard negatives with
  the gold and its overlapping neighbours removed), generate questions and
  grounded answers with gpt-4o-mini as teacher, run the filter chain with
  logged rejection rates (format, document name, verbatim under the new
  lenient rule, length, gold-cited, abstention correctness, dedup, second
  teacher check on negatives), split by library, push to the HF Hub with the
  contract hash `00e407e9…` in the card.

### 2026-10-23 — Phase 1 build: decisions and first modules

- Decisions (user): teacher gpt-4o-mini (keep token spend low); judge a
  cheap newer OpenAI model; test libraries `health-guides` +
  `wikipedia-technology`, validation `rust-book`; user spot-checks the
  Aurora questions and 25 judge labels. Hub dataset defaults to private
  `rag-grounded-answers`. Design written into PLAN.md ("Phase 1 build
  design").
- Starting with `ragft/corpus.py` and `ragft/retrieval_sim.py` plus tests;
  no API calls until the teacher dry run.
- **Teacher dry run done (2026-10-23, 30 candidates, 71 calls, 75 s, a
  few cents).** 9/30 kept. Rejections: `unknown_document_name` 33% (the
  teacher shortens long display names, e.g. drops "(Oscar Wilde)" from a
  title), `quote_not_verbatim` 23% (trailing "...", small edits),
  `no_citation` 10% (all three two_gold candidates: relational "how does X
  relate to Y" questions made the teacher abstain), `gold_not_cited` 3%.
  Side rejections: two_gold spans not in passage 5, negative still
  answerable 2 (the confirm call works). Negatives: 5/5 kept, canonical
  sentence + a one-line "The sources cover…" description. Name styles and
  short contexts appear in the expected proportions. Build modules
  committed by the user (`c05e197`).
- **Queued before the full build** (next session, in this order):
  1. Programmatic repair in `filters.py` for near misses, counted in the
     stats: a cited name that is a unique case-insensitive prefix/substring
     of one provided document name → exact name; a quote that differs only
     by trailing ellipsis/punctuation or that fuzzy-matches one exact span
     of the same length → exact span. Repairs make targets exact, which is
     the training goal; the student must never learn the near-miss.
  2. Two-passage prompt: ask for one question with two factual parts (one
     per passage), not a relationship essay.
  3. Thread pool (4 to 6 workers) in `build_dataset.py`; the cache makes
     re-runs free. Expected full build: ~4,500 candidates, ~10k calls,
     roughly $3 to $5, under an hour with concurrency.
  4. 100-candidate dry run read by hand, then `--target 3000`, then
     `scripts/corpus_stats.py`-style review of `results/phase1/dataset-stats.json`.

### 2026-10-30 — repository moved to D:

- The repository moved from `C:\dev\RAG` to `D:\dev\RAG` because C: was
  full. `node_modules` and `.next` were deleted before the move and
  reinstalled with `npm ci` afterwards.
- The old `/mnt/c` repo path was rewritten to `/mnt/d/dev/RAG` in
  `rag-finetune/scripts/*.sh`, this file and the Ubuntu `ragft` alias by the
  move script, and by hand in `PLAN.md` and `requirements.lock.txt`, which
  were outside the script's file list.
- Move verified the same evening: `git fsck` clean, all 101 manifest
  documents present in `data/raw` (the Federalist Papers as four parts),
  both `.env` files intact, every file still LF (`git ls-files --eol`).
  `check-env.sh` in Ubuntu: full stack, CUDA 13.0, RTX 3060 with 1.1 GB of
  12 GB used. Windows `python tests/*.py`: 28 passed. `npm test`: 95 passed.
- **Fixed: stale editable install.** The venv's editable install of `ragft`
  still mapped to `/mnt/c/dev/RAG/rag-finetune/ragft`. pip's `__editable__`
  finder stores an absolute path, which a path rewrite over the repo cannot
  reach, so `import ragft` from `scripts/` would have failed. Re-pointed with
  `pip install --no-deps -e .` from `/mnt/d`; imports resolve to D: now.
  Lesson: after moving a repo, re-run the editable install.
- Next: continue Phase 1 with the queued items above.

### 2026-11-06 — queued fixes done, 100-candidate dry run

Written on 2026-12-28 from the four commits of that evening (`git show
--stat`) and the local dry-run stats file. Nothing here is from memory.

- **Queued items 1 to 3 from 2026-10-23 are done**, in four commits:
  - `f0eee54` "pipeline runs end to end" (`ragft/filters.py`,
    `ragft/teacher.py`, `scripts/build_dataset.py`, both test files; 560
    lines added). Repairs in `filters.py`: `resolve_document_name`,
    `repair_quote`, `repair_example`, with a fuzzy alignment of a quote to
    its source span. Two-gold prompt in `teacher.py` rewritten to ask for one
    question with two factual parts, one per passage, because the first dry
    run's "how does X relate to Y" questions made the teacher abstain. Thread
    pool in `build_dataset.py` (`--workers`, default 5) with a lock around
    the teacher cache, plus `--dry-run`.
  - `b8f03ea`: document-name matching ignores case and punctuation and
    tolerates one wrong digit; a quote split by an ellipsis keeps the segment
    that best matches the gold span and the answer text.
  - `d906fbd`: a quote that starts in the gold chunk and runs into the
    overlapping neighbor counts as citing the gold (shared run of 40
    characters or more); all quotation marks map to one symbol in the loose
    match; each ellipsis segment gets the fuzzy alignment (PDF hyphenation);
    a verbatim quote over 200 characters is shortened to the whole-word
    window that keeps the most answer words. The commit message records 25
    filter tests and a kept rate of 70% to 78% on a cached 23-candidate run.
  - `a57e279`: the fuzzy alignment must start and end on the quote's first
    and last words, so it cannot slide onto a page marker or a chunk edge; an
    indented citation line is dedented.
- **Dry run with about 100 candidates** (teacher gpt-4o-mini, seed 20261023,
  5 workers, contract `00e407e9…`, stats written 18:53). Planned mix 60
  single, 10 two-gold, 18 negative, 5 partial, 7 multi-turn; 101 candidates
  were produced. **90 of 101 kept (89.1%)**, up from 9 of 30 on 2026-10-23.
  - Rejected: `no_citation` 3, `gold_not_cited` 3, `quote_not_verbatim` 3,
    `near_duplicate_question` 2.
  - Repairs: 73 examples had at least one repair and 69 of them were kept.
    By kind: `quote_unwrapped` 57, `document_name_partial` 13,
    `quote_trimmed` 12, `quote_normalized` 7, `quote_segment` 7,
    `quote_fuzzy` 5, `citation_dedented` 2, `quote_shortened` 1,
    `document_name_fuzzy` 1.
  - Kept by type: single 55, negative 19, two-gold 8, partial 3, multi-turn
    5 (3 answerable, 1 uncovered, 1 empty-sources). Name styles among the
    kept: 54 filename, 36 title. Short contexts: 5.
  - Side rejections before the filter chain: `negative_still_answerable` 17,
    `two_gold_span_not_in_passage` 5, `question_span_not_in_passage` 5.
  - The run was almost entirely a cache replay (237 hits, 7 misses), so it
    measures the repairs and filters on answers the teacher had already
    given, not a fresh sample.
- Caveats:
  - The stats file is local and untracked, and it was written three minutes
    before the last commit. Whether it includes that commit's change is not
    recorded.
  - The suite was left red: the test added in `a57e279` failed at HEAD
    (1 failed, 44 passed). Fixed on 2026-12-28, see below.
  - Both near-duplicate drops were multi-turn follow-ups that repeated a
    single-turn question on the same or an overlapping chunk (found in the
    2026-12-28 audit). Multi-turn has no top-up loop, so its share undershot.
  - Whether the review file of this dry run was read by hand is not
    recorded. It stays on the list.
- Next: hand read of the dry run, then the `--target 3000` build.

### 2026-12-28 — clean sweep before continuing: audit fixes, dependencies, docs, CI

No dataset work this session. The repository was audited end to end and
cleaned up before Phase 1 continues. No paid API call was made.

- **App dependencies updated** (commit `0ec0620`): Next 16.5.3, React 19.3.1,
  AI SDK 7.1.21, Prisma 7.10.1 (CLI, client and adapter aligned), Clerk
  7.15.3, Vitest 5.1.2, openai 7.82.1; `engines` set to Node 22.12 or newer.
  `npm audit` went from 24 advisories to 4. The remaining 4 are in the
  Prisma CLI's own tooling (`effect`, `mysql2`) and have no fix in Prisma 7.
  The contract hash did not move.
- **App fixes from the audit.** The largest: the chat panel never sent
  `conversationId`, so `/api/chat` answered 400 to every message from the
  browser. It now goes through a transport factory with its own unit test.
  This is verified by unit test, typecheck and build; one message through
  the browser is still to be sent. App suite: 155 tests in 16 files (was 95
  in 10).
- **rag-finetune fixes from the audit:**
  - The red test is fixed: `_mid_word` requires a letter or digit on both
    sides, and the fuzzy span may extend over one sentence-ending mark. The
    effect on the 89.1% kept rate was not re-measured.
  - Examples dropped as near-duplicates are now marked
    `near_duplicate_question` in the candidates file and counted per type.
  - Example ids use the full document name. The 24-character prefix collided
    461 times over the corpus; full names collide 0 times.
  - The teacher no longer caches an empty reply or one cut off by the
    endpoint (`finish_reason` of `length` or `content_filter`); a production
    answer in that state is rejected as `empty_target`.
  - The build warns when the gold-chunk pool is smaller than the plan needs
    and records `gold_pool` and `golds_exhausted` in the stats.
  - `scripts/install-deps.sh` installs from `requirements.lock.txt` by
    default and re-resolves only with `--refresh`. The lock lost its
    machine-specific editable line and the unused `rank-bm25` (BM25 here is
    standard-library code in `ragft/retrieval_sim.py`).
  - `serve.sh` and `serve-bg.sh` agree on `VLLM_PORT`; `smoke_serve.py`
    loads `.env`; `check-env.sh` runs the whole test folder.
  - Manifest corrections: two OSHA entries whose id and title did not match
    their file, one Django id, two library descriptions.
  - Tests: 74 pytest tests (45 at the 2026-11-06 HEAD), now covering the
    multi-turn types, the remaining rejection branches, `write_splits`, the
    `Teacher` and `ChatClient` classes with stub clients, and helper
    functions in `scripts/`.
- **Repository:** a CI workflow (`.github/workflows/ci.yml`) runs lint,
  typecheck and unit tests for the app and pytest for this folder. It has
  not run on GitHub yet. The pre-commit hook prints only `file:line` for a
  hit, never the matching text, and recognises two more key shapes.
- **Docs:** `PLAN.md` has a dated status block and its 2026-09-16 scan
  sections are marked as such; this log has the 2026-11-06 entry above;
  `README.md` is new. Personal machine details were removed from older
  entries here, and the database project reference is masked in the current files (earlier
  commits, already pushed, still contain it; it is an identifier, not a
  credential).
- **Checks at the end of the session:** `python -m pytest -q` in the Ubuntu
  venv: `74 passed`. In `rag-knowledge-base`: `npm test` 155 passed in 16
  files, `npx eslint` clean, `npx tsc --noEmit` clean.
- **Not verified:**
  - The new lock-install path of `install-deps.sh` and the edited serve and
    setup scripts were syntax-checked only. Confirm them on the next real
    install and the next serve.
  - The id change and the two corrected OSHA titles make a few cached
    teacher calls miss once on the next run.
- **Open decisions** are listed in the `PLAN.md` status block. The one with a
  deadline: OpenAI retires gpt-4o-mini, the teacher, the baseline and the
  app's default answer model, on 2027-01-14. Nothing was switched in this
  part of the session; the switch is recorded in the next entry.
- Next: decide the teacher question, fix the chunker and PDF extraction as
  one re-chunk event, repeat the dry run and read it by hand, then the full
  build.

### 2026-12-28 (later) — teacher switched to gpt-6-luna, re-chunk, new dry run

Commits `57fe15e` (model switch, re-chunk, pipeline, license) and `e715e95`
(Node 26 in CI, package bumps in `rag-knowledge-base`).
Paid API calls were made in this part of the session: the parameter checks
and two dry runs below.

- **Decisions (owner):**
  1. Switch the teacher and the app's default answer model from gpt-4o-mini
     to gpt-6-luna now, before the full build, so the dataset has one
     teacher. OpenAI shuts gpt-4o-mini down on 2027-01-14 and lists
     gpt-6-luna as the replacement (deprecations page, checked 2026-12-28).
  2. Fix the chunker and PDF extraction and re-export the corpus before the
     full build.
  3. MIT license for the repository.
- **Hosted model changed.** `CHAT_MODEL` in
  `rag-knowledge-base/src/lib/rag/prompt.ts` and `DEFAULT_OPENAI_MODEL` in
  `ragft/client.py` (also the `--teacher` default of
  `scripts/build_dataset.py`) are `gpt-6-luna`. The app wraps the default
  model in `model.ts` so reasoning effort "none" is always sent; the Python
  client shapes the request per endpoint in `ChatClient.request_kwargs`.
  Requests to vLLM are unchanged. The contract sha256 is unchanged
  (`00e407e9…`): the model id is not part of the contract.
- **Live checks of gpt-6-luna parameters (2026-12-28):**

  | Request | Result |
  |---|---|
  | Custom temperature at the default reasoning effort (medium) | HTTP 400, "Only the default (1) value is supported" |
  | `max_tokens` | HTTP 400; `max_completion_tokens` is accepted |
  | Reasoning effort "none" with temperature 0.2 and a seed | Accepted; no reasoning tokens billed |

  Hence effort "none": the contract's pinned sampling (temperature 0.2, 1024
  output tokens) applies to the teacher as it does to the app and the
  student, and the whole output cap is visible answer.
- **Chunker and extraction fixed** (`chunking.ts`, `extract.ts` in the app).
  Every chunk is a verbatim slice of the input, so sentence-ending
  punctuation, newlines and lists survive. The overlap starts on a word
  boundary and is at most 200 characters; a chunk is still at most 1000
  characters; large files are chunked in linear time. PDF text no longer
  carries pdf-parse page-marker lines. Chunk size and overlap did not change.
- **Corpus re-exported** with the fixed code (same 101 documents, 16
  libraries, 104 files after splitting); `results/phase1/corpus-report.md`
  regenerated.

  | Corpus, 104 files | Before (2026-10-13) | After (2026-12-28) |
  |---|---|---|
  | Chunks | 12,735 | 12,645 |
  | Chunks containing a page marker | 2,412 | 0 |
  | Chunks starting mid-word | 7,798 | 0 |
  | Files passing every heuristic | 101 of 104 | 100 of 104 |

  The four flagged files, all for a high share of short lines:
  `nhlbi-dash-eating-plan-guide.pdf`, `osha-3071-job-hazard-analysis.pdf`,
  `wikipedia-black-hole.txt`, `wikipedia-qr-code.txt`.
- **Consequences of the re-chunk, not yet acted on.** Documents already
  stored in a database were chunked by the old code and need re-uploading.
  The retrieval eval numbers in `rag-knowledge-base/eval-results.md`
  (2026-10-13) were measured on old-style chunks and have not been re-run.
- **Pipeline changes:**
  - The teacher cache key is built from the request the client really sends:
    model id, messages, temperature, output cap, reasoning effort, seed and
    JSON mode. An answer from another model or other sampling is never
    replayed. The gpt-4o-mini cache and dry-run files were set aside under
    separate local names.
  - The gold pool is shuffled before the types are filled (see the first dry
    run below).
  - New filter `answerable_abstained`: a fully answerable target (any type
    but partial) whose prose says the sources lack the answer is rejected.
    Citation lines are ignored by the check.
- **Dry run 1** (stats written 13:02; teacher gpt-6-luna, new chunks, seed
  20261023, 5 workers): **95 of 101 kept (94.1%)**, 216 fresh teacher calls,
  0 cache hits, 54 s. Rejected: `gold_not_cited` 4, `quote_not_verbatim` 2.
  The kept examples came from 11 of 16 libraries. None came from `tax-help`,
  `workplace-safety` or the three Wikipedia libraries, because the sampler
  returned chunks library by library and the types were filled in order.
  The rate is therefore not a result for the corpus.
- **Dry run 2**, after the shuffle and the new filter (stats written 13:13,
  same settings): **102 of 113 kept (90.3%)**, all 16 libraries represented
  among the kept (2 to 9 each), 192 fresh teacher calls and 43 cache hits,
  46 s. The hits are gpt-6-luna answers from a run minutes earlier; none is
  from gpt-4o-mini.
  - Rejected (11): `gold_not_cited` 6 (3 single, 3 two-gold),
    `answerable_abstained` 1, `quote_not_verbatim` 1,
    `partial_uncovered_not_acknowledged` 1, `partial_covered_part_missing`
    1, `near_duplicate_question` 1.
  - Kept by type (n=102): single 65, negative 18, two-gold 10, partial 3,
    multi-turn 6 (3 answerable, 2 uncovered, 1 empty-sources). Name styles:
    72 filename, 30 title. Short contexts: 10.
  - Repairs: 45 examples had at least one repair and 44 of them were kept.
    By kind: `quote_unwrapped` 36, `quote_shortened` 9, `quote_trimmed` 3,
    `quote_normalized` 2, `quote_fuzzy` 2. No document-name repair was
    needed, against 14 in the 2026-11-06 run (101 candidates).
  - Side rejections before the filter chain: `negative_still_answerable` 8,
    `question_span_not_in_passage` 5, `two_gold_span_not_in_passage` 2.
  - Weak spots read from the run: the partial type yields about 3 of 5;
    `quote_shortened` repairs can produce a quote that starts mid-sentence;
    fiction dialogue is occasionally misread by the teacher.
  - The stats and review files are local and untracked. The run has not been
    read by hand in full.
- **Tooling:** local Node is 26.15.1 and CI uses Node 26; `engines` in
  `package.json` is still `>=22.12`. ESLint 10, dotenv 18 and
  `@types/node` 26 adopted. Two
  packages are behind `latest` on purpose: `typescript` 5.9.3 (TypeScript 7
  is not supported by typescript-eslint and eslint-config-next) and `prisma`
  7.10.1 (the npm `latest` tag is Prisma 8, a different product line).
  `npm audit`: 4 high, all in the Prisma CLI's own tooling (`effect`,
  `mysql2`), no fix in Prisma 7.
- **Repository:** `LICENSE` (MIT, Copyright (c) 2026 Austin Ramirez) at the
  root. The corpus documents keep their own licenses
  (`data/corpus-manifest.json`) and are not in git.
  `.github/dependabot.yml` added: weekly npm pull requests, monthly GitHub
  Actions; the Python GPU stack is left out and upgraded by hand at a phase
  boundary. The CI workflow has still not run on GitHub; nothing was pushed
  today.
- **Checks:** `python -m pytest -q` in the Ubuntu venv: `83 passed` (was 74).
  `npm test` in `rag-knowledge-base` on Node 26.15.1: 170 passed in 17 files
  (was 155 in 16).
- **Incident: tokens echoed into a session transcript.** On 2026-12-28 an
  assistant session ran `source` on `rag-finetune/.env` in a shell. The file
  has spaces after `=`, and because of that the shell echoed the Hugging
  Face token and the W&B key into that session's transcript. They did not
  reach git or any file. Action:
  rotate both tokens. Done: the owner rotated both and they were verified on
  2026-12-29 (see the 2027-01-01 entry). Rule: never `source` this `.env`;
  load it with python-dotenv, as the scripts do.
- **Not done, still true:**
  - No gpt-6-luna baseline. The in-app generation eval needs the database,
    and the Supabase project was unreachable on 2026-12-28 (the free tier
    pauses idle projects), so nothing that needs the database was run today.
    The gpt-4o-mini numbers of 2026-10-13 (n=11) remain as a historical
    reference.
  - The chat-panel fix is verified by unit test, typecheck and build, not
    yet in a browser. The app is not deployed.
  - The Python GPU stack lock is about 12 weeks old (vLLM 0.31); it is
    upgraded as one set before Phase 3. The base model stays
    Qwen3-4B-Instruct-2507, re-checked at Phase 3.
  - The Supabase project ref is masked in current files and remains in
    earlier pushed commits (an identifier, not a credential).
- Next: rotate the two tokens; read the dry run by hand; set `--target` and
  `--oversample`; run the full `--target 3000` build; write the dataset card
  and `scripts/push_dataset.py`; push to the Hub. In Phase 2, measure the
  gpt-6-luna baseline once the database is reachable and the Aurora fixture
  has been re-uploaded.

### 2027-01-01 — database restored, fixture re-uploaded, evals re-run, first gpt-6-luna baseline

Covers 2026-12-29 to 2027-01-01. Commits `5545eda` (Dependabot: hold
TypeScript at 5.x), `c409246` (keys replaced, setup for the browser test)
and `9900822` (upload zone). Paid API calls were made on 2027-01-01: the
retrieval eval and the generation eval below.

- **2026-12-29, tokens rotated (owner).** The Hugging Face token and the W&B
  key in `rag-finetune/.env` were rotated by the owner and verified the same
  day. This closes the action from the 2026-12-28 incident note. No secret
  value is recorded here.
- **2026-12-29, Supabase project restored (owner).** Checked afterwards:
  both connection URLs (`DATABASE_URL` and `DIRECT_URL`) work; all three
  migrations are applied; the HNSW and full-text indexes are present;
  row-level security is enabled on every table with no policies, so
  Supabase's anon and authenticated API roles can read nothing. Those roles
  still hold Supabase's default table grants, which RLS blocks.
- **CI has run on GitHub.** The workflow is green on `main` for pushes
  through `5545eda`. Dependabot's TypeScript 7 pull request failed lint, as
  expected, and was closed. `.github/dependabot.yml` now ignores TypeScript
  major versions.
- **Aurora fixture re-uploaded (2027-01-01).**
  `rag-knowledge-base/test-fixtures/aurora-notebook-handbook.md` was deleted
  and uploaded again through the app's UI. The stored chunks now come from
  the fixed chunker: 10 chunks, all 10 identical to what the current
  `chunkText` produces. This closes, for the fixture, the re-upload
  consequence noted on 2026-12-28. Any other document stored before
  2026-12-28 still needs re-uploading.
- **Retrieval eval re-run on the new chunks** (`npm run eval`, n=12
  questions, K=5, one 10-chunk document;
  `rag-knowledge-base/eval-results.md` regenerated):

  | Strategy | Chunks | hit@5 | MRR | mean top-1 similarity |
  |---|---|---|---|---|
  | Dense-only | fixed, 2027-01-01 | 1.000 | 0.878 | 0.529 |
  | Hybrid RRF | fixed, 2027-01-01 | 1.000 | 0.944 | 0.524 |
  | Dense-only | old, 2026-10-13 | 0.917 | 0.861 | 0.538 |
  | Hybrid RRF | old, 2026-10-13 | 1.000 | 0.944 | 0.531 |

  On the new chunks dense-only no longer misses q10: it is at rank 5, and
  hybrid puts it at rank 1. q12 is at rank 3 under both. Hybrid's advantage
  on this fixture is therefore in MRR (0.944 against 0.878), not in hit@5.
  The statement "hybrid recovers the one dense-only miss" was true on the
  old chunks only. It remains a regression gate, not a benchmark. The
  2026-10-13 table is archived at
  `results/phase0/retrieval-eval-results-2026-10-13.md`.
- **First gpt-6-luna generation baseline** (`npm run eval:generation`, the
  production answer path, on the new chunks; contract sha256 `00e407e9…`,
  temperature 0.2, 1024 output tokens, reasoning effort "none"). Raw rows:
  `results/phase0/generation-gpt-6-luna-2027-01-01.jsonl` (12 rows).

  | gpt-6-luna, 2027-01-01 | All questions (n=12) | q1 excluded (n=11) |
  |---|---|---|
  | Answered | 12 of 12 | 11 of 11 |
  | Format-compliant replies | 12 of 12 (100%) | 11 of 11 (100%) |
  | Citations per reply | 1 | 1 |
  | Citations naming the correct document | 12 of 12 | 11 of 11 |
  | Citation precision, strict | 6 of 12 (50.0%) | 6 of 11 (54.5%) |
  | Citation precision, lenient | 6 of 12 (50.0%) | 6 of 11 (54.5%) |
  | Replies with ≥1 valid citation | 6 of 12 (50.0%) | 6 of 11 (54.5%) |
  | Median time to first token | 315.5 ms | 278 ms |
  | Median total latency | 620 ms | 602 ms |

  Strict and lenient agree because gpt-6-luna does not wrap quotes in
  quotation marks. The 6 invalid citations:
  - 2 verbatim but longer than the 200-character limit: q2 (246
    characters), q7 (323).
  - 1 both non-verbatim and too long: q8 (307 characters).
  - 3 within the limit but not verbatim: q1, q5, q11. The model drops
    markdown markers from the source text, such as the leading `- ` and
    `**`.

  Next to the gpt-4o-mini row of 2026-10-13 (45.5% lenient, 0% strict,
  n=11) this is not a controlled comparison: the two were measured on
  different chunk versions (old against fixed chunker), and n is tiny.
  gpt-4o-mini cannot be re-measured after OpenAI's shutdown on 2027-01-14.
  The larger frozen baseline on the held-out test set still belongs to
  Phase 2.
- **Upload zone fixed** (commit `9900822`, 2027-01-01). A drag that carries
  no file (for example a file dragged out of the VS Code file list, which
  gives the browser a path and not a file), a folder, or an unsupported type
  used to do nothing, silently. Each now shows a message. A file released
  outside the zone no longer makes the browser navigate away. The whole zone
  is clickable and keyboard accessible. The logic is in
  `rag-knowledge-base/src/components/documents/dropFile.ts`, with tests. The
  owner confirmed in a browser on 2027-01-01 that a drag from File Explorer
  uploads, and that the earlier failure was a drag from VS Code.
- **Checks:** `npm test` in `rag-knowledge-base` on Node 26.15.1: 179 passed
  in 18 files (was 170 in 17). Pipeline tests unchanged at 83.
- **Not done, still true:**
  - The chat-panel fix has not yet been exercised in a browser (0
    conversations in the database). The app is not deployed.
  - The gpt-4o-mini and base-model baselines (2026-10-13, n=11) were
    measured on old-style chunks and have not been re-run.
  - The 2026-12-28 dry run has not been read by hand; the full build has
    not been run.
- Next: test the chat panel in a browser; read the dry run by hand; set
  `--target` and `--oversample`; run the full `--target 3000` build; write
  the dataset card and `scripts/push_dataset.py`; push to the Hub.

### 2027-01-01 (later) — dry run read in full, pipeline fixes, full build: 3,527 examples

Commits `dea51ee` (dataset pipeline fixes), `91acf1e` (app auth) and
`3daa0f6` (dataset stats and card). Paid API calls were made: the validation
dry run and the full build below. Nothing was pushed to the Hugging Face
Hub.

- **Chat-panel fix confirmed in a browser (owner, 2027-01-01).** With the
  Aurora fixture re-uploaded, the owner asked questions in the chat panel,
  got cited answers, and the conversation persisted. This closes the "not
  yet exercised in a browser" item of the entry above; the "0 conversations"
  remark there no longer holds. The app is still not deployed.
- **The 2026-12-28 dry run was read in full** (all 113 candidates). Faults
  found in examples the filters had kept:
  1. Project Gutenberg's header and licence text was used as gold text. It
     is identical in every Gutenberg file (18 KB, 83% of the Bill of Rights
     file). Because the same passage sat under several document names, one
     kept example cited the wrong document.
  2. Quotes shortened to the 200-character limit began or ended
     mid-sentence.
  3. Some questions referred to "the passage".
  4. Targets had trailing spaces.
  5. One answer's prose stated CFR paragraph letters that its quote did not
     contain.
- **Fixes** (commit `dea51ee`):
  - `scripts/fetch_corpus.py`: `strip_gutenberg` keeps only the text between
    Project Gutenberg's START and END marker lines and raises an error when
    a marker is missing, so a changed file format fails loudly. It is
    applied to every entry fetched from gutenberg.org.
  - `ragft/filters.py`: a gold chunk counts as cited only when a valid
    citation names the gold document (before, a verbatim quote of the gold
    text under any document name passed). New check
    `question_refers_to_passage` ("the passage", "this excerpt", "according
    to the text" and similar). New check `number_not_in_sources`: every
    number in the answer prose must appear in the sources, the question or
    the history; list markers and citation lines are ignored. Trailing
    whitespace is stripped from every target line. `shorten_quote` now
    scores each window on its edges as well as on the hint words it keeps:
    whole-sentence windows first, then clause edges.
  - `ragft/teacher.py`: both question prompts explain that the user uploaded
    whole documents and never sees passages, and ask for the subject to be
    named instead of "the passage".
  - `scripts/build_dataset.py`: `TYPE_BOOST` plans extra candidates per type
    on top of `--oversample` (partial 1.3, two-gold 1.2, multi-turn 1.4), so
    the kept mix lands nearer the plan.
- **Corpus re-exported.** The 12 Gutenberg documents were fetched again and
  the corpus re-exported: 12,332 chunks (was 12,645), still 101 documents,
  104 files and 16 libraries. `results/phase1/corpus-report.md` regenerated:
  100 of 104 files pass every heuristic.
- **Validation dry run after the fixes** (stats written 14:20; teacher
  gpt-6-luna, 12,332 chunks, 5 workers): **269 of 327 candidates kept
  (82.3%)**, all 16 libraries represented among the kept, 660 teacher calls
  and 26 cache hits, 123 s.
  - Rejected (58): `gold_not_cited` 26, `quote_not_verbatim` 10,
    `question_refers_to_passage` 8, `partial_covered_part_missing` 5,
    `near_duplicate_question` 5, `answerable_abstained` 2,
    `partial_uncovered_not_acknowledged` 2.
  - Kept by type (n=269): single 152, negative 54, two-gold 27, partial 13,
    multi-turn 23 (12 answerable, 6 uncovered, 5 empty-sources).
  - The stats and review files are local and untracked.
- **Full build** (stats written 14:41):
  `python scripts/build_dataset.py --target 3000 --oversample 1.25 --workers 6`,
  teacher gpt-6-luna, seed 20261023, contract sha256
  `00e407e90e90cac386c799ff360373dd7b820f3d4dfeee093ebad79d6b12ce19`.
  Numbers from `results/phase1/dataset-stats.json` (tracked).
  - **3,963 candidates, 3,527 kept (89.0%).** 8,256 teacher calls plus 410
    cache hits, 1,220 s. Candidates planned: single 2,250, two-gold 450,
    negative 675, partial 244, multi-turn 368. Gold pool 3,494 chunks, not
    exhausted.
  - Split by library, no library in two splits:

    | Split | Examples | Libraries |
    |---|---|---|
    | train | 2,881 | 13 |
    | validation | 166 | `rust-book` |
    | test | 480 | `health-guides`, `wikipedia-technology` |

  - Kept by type (n=3,527):

    | Type | Kept | Share |
    |---|---|---|
    | single | 2,032 | 57.6% |
    | negative | 671 | 19.0% |
    | two_gold | 393 | 11.1% |
    | partial | 165 | 4.7% |
    | multiturn_answerable | 151 | 4.3% |
    | multiturn_empty | 63 | 1.8% |
    | multiturn_uncovered | 52 | 1.5% |

    Multi-turn in total: 266 (7.5%).
  - Rejected by the filter chain (436 of 3,963):

    | Check | Count | Share of candidates |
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

  - Side rejections before the filter chain: `negative_still_answerable`
    338, `question_span_not_in_passage` 130, `two_gold_span_not_in_passage`
    24.
  - Repairs: 1,736 candidates had at least one repair and 1,503 of them were
    kept. By kind, per citation: `quote_unwrapped` 1,361, `quote_shortened`
    513, `quote_fuzzy` 189, `quote_trimmed` 73, `quote_normalized` 35,
    `quote_segment` 11, `document_name_partial` 2.
  - Name styles (n=3,527): 2,462 filename, 1,065 title. Short contexts: 279.
  - Kept per library: between 96 (`copyright-office`) and 341
    (`wikipedia-history`).
- **Verification after the build.** All 3,527 examples were re-checked
  independently of the build script: every citation is valid under the
  contract checker, no refusal carries a citation, no example id repeats,
  and no library appears in two splits.
- **Dataset card written:** `results/phase1/dataset-card.md` (tracked),
  licence CC BY-SA 4.0. It records the limitations: synthetic, one teacher,
  answer prose checked by people only in the fully read 113-candidate dry
  run and in samples of later runs. The data files (`train.jsonl`,
  `validation.jsonl`, `test.jsonl`) stay in `data/generated/`, which is
  gitignored. The split stats record file names, not absolute paths.
- **App auth changed** (commit `91acf1e`). Clerk deprecated
  `createRouteMatcher`, because a path pattern can diverge from how Next.js
  routes a request. `rag-knowledge-base/src/proxy.ts` is now a plain
  `clerkMiddleware()` that only attaches the session. Each dashboard page
  calls `auth.protect()` and each API route calls `requireUser()`. Verified
  on a production build as a signed-out visitor: the dashboard pages
  redirect to sign-in and all five API routes return a 401 JSON body.
- **Checks:** pipeline tests: 92 (was 83). `npm test` in
  `rag-knowledge-base`: still 179 in 18 files; build, lint and typecheck
  pass.
- **Not done, still true:**
  - The Hub push. It waits for the owner's go-ahead; `scripts/push_dataset.py`
    is not written. Phase 1 is complete except for this.
  - The app is not deployed.
  - Supabase's anon and authenticated roles keep their default table
    grants, which row-level security blocks. Revoking them is an option
    that has not been decided.
  - The Python GPU stack lock is old (vLLM 0.31); it is upgraded as one set
    before Phase 3.
  - The gpt-4o-mini baseline rows cannot be re-measured after 2027-01-14.
- Next: the Hub push once the owner approves; then Phase 2, the frozen
  baseline on the 480-example test set, with the judge validated on hand
  labels.
