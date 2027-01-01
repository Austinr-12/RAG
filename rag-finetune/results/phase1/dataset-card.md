---
license: cc-by-sa-4.0
language:
  - en
task_categories:
  - question-answering
  - text-generation
tags:
  - rag
  - citations
  - grounded-generation
  - synthetic
size_categories:
  - 1K<n<10K
---

# Grounded answers with verbatim citations

3,527 synthetic training examples for one narrow behaviour: answer a question
from five retrieved passages, follow every sourced sentence with a citation
line that names the document and quotes it word for word, and refuse when the
passages do not contain the answer.

The dataset was built for a specific retrieval-augmented app. Every example is
rendered with that app's production system prompt and every citation in it
passes that app's citation checker. The prompt, the citation rule, the chunk
size and the sampling settings are pinned in one contract file; this dataset
was built under contract sha256
`00e407e90e90cac386c799ff360373dd7b820f3d4dfeee093ebad79d6b12ce19`. A model
trained on it is meant to be served behind the same prompt.

Built on 2027-01-01. Status: not yet published; not yet used for training.

## What an example looks like

The citation line format is `> **Document name** — exact quote`, with a quote
of at most 200 characters.

| Field | Meaning |
|---|---|
| `id` | Type, library, gold document, gold chunk index, sequence number |
| `type` | One of the seven types below |
| `library` | The group of documents the example was built from (one library stands in for one user's uploads) |
| `question` | The user's question |
| `sources` | The passages shown to the model, in order: `documentName`, `content` (the chunk as stored), `normalized` (the chunk as the prompt shows it) |
| `history` | Earlier turns, for the multi-turn types; empty otherwise |
| `target` | The assistant reply to train on |
| `gold` | The chunk(s) the question was written from |
| `reference` | Build notes: the answer span, the name style, and every repair made to the teacher's reply |
| `name_style` | `filename` (as the app shows documents) or `title` |
| `teacher_model`, `contract_sha256` | What wrote the reply, and under which contract |

## Composition

| Type | Examples | Share | What it teaches |
|---|---|---|---|
| `single` | 2,032 | 57.6% | One passage holds the answer; cite it |
| `negative` | 671 | 19.0% | Five plausible passages from the same library, none with the answer; refuse |
| `two_gold` | 393 | 11.1% | A two-part question answered from two passages; cite both |
| `partial` | 165 | 4.7% | A two-part question where only one part is covered; answer it and say the other is not in the documents |
| `multiturn_answerable` | 151 | 4.3% | A follow-up with new sources after an earlier cited answer |
| `multiturn_empty` | 63 | 1.8% | A follow-up when retrieval returned nothing; the app's fixed reply |
| `multiturn_uncovered` | 52 | 1.5% | A follow-up the sources do not cover; refuse |

- 3,185 examples show five passages, 279 show one to four, and 63 show none.
- 2,462 examples name documents by filename and 1,065 by title.
- Answerable examples carry 1.18 citations on average; the median quote is
  118 characters.

### Splits

The split is by library, so no document appears in two splits.

| Split | Examples | Libraries |
|---|---|---|
| train | 2,881 | 13: classic-books, copyright-office, django-docs, earth-and-space, home-hazards, money-and-home, python-tutorial, security-standards, tax-help, us-founding-documents, wikipedia-history, wikipedia-science, workplace-safety |
| validation | 166 | rust-book |
| test | 480 | health-guides, wikipedia-technology |

## Source documents

101 public documents in 16 libraries (104 files after long books are split to
fit the app's 500-chunks-per-file limit), 45 of them PDFs: US government
guides and circulars (IRS, OSHA, EPA, NIST, NHLBI, CFPB, the Copyright Office,
the Federal Reserve, NASA, USGS), the Python tutorial, Django and Rust
documentation, Wikipedia articles, and Project Gutenberg texts with the
Project Gutenberg header and licence removed. Each source and its licence is
listed in `corpus-manifest.json`.

The documents were chunked by the app's own ingestion code (1,000 characters,
200 overlap, every chunk a verbatim slice of the extracted text), giving
12,332 chunks. PDFs were extracted with the app's PDF parser, so the passages
carry the same extraction artifacts a user's upload would: hyphenated line
breaks ("activi- ties"), running headers, list bullets.

## How it was built

1. **Gold chunks.** Up to 40 chunks per document, skipping chunks under 350
   characters or mostly non-alphabetic; 3,494 in the pool.
2. **Questions.** `gpt-6-luna` wrote questions for a gold chunk together with
   the exact span that answers each. A question was dropped when its span was
   not in the chunk (130 questions, plus 24 two-part ones).
3. **Contexts.** A BM25 ranker filled each context with other chunks from the
   same library, in shuffled order. For refusal examples the gold chunk and
   its overlapping neighbours were removed, and a second call confirmed the
   question really was unanswerable from what remained (338 candidates were
   dropped because it still was answerable).
4. **Answers.** `gpt-6-luna` answered through the production prompt at the
   contract's settings (temperature 0.2, 1,024 output tokens, reasoning
   effort none). Refusal targets are the app's canonical refusal sentence,
   followed for single-turn refusals by one sentence on what the sources do
   cover.
5. **Repairs.** A citation one edit away from valid was rewritten to the
   exact source text; anything further away was left to be rejected.
6. **Filters.** Every candidate then had to pass the checks below.

### Filter results

3,963 candidates, 3,527 kept (89.0%).

| Rejected for | Count | Share of candidates |
|---|---|---|
| The answer did not cite the gold chunk under its own document's name | 205 | 5.2% |
| Near-duplicate question within a document | 51 | 1.3% |
| A quote was not verbatim, and not repairable | 49 | 1.2% |
| Partial question: the covered part was not answered | 49 | 1.2% |
| The question referred to "the passage" | 42 | 1.1% |
| Partial question: the uncovered part was not acknowledged | 14 | 0.4% |
| A number in the answer appeared nowhere in the sources, question or history | 13 | 0.3% |
| An answerable question was answered as if it were not | 11 | 0.3% |
| No citation | 2 | 0.1% |

### Repairs

1,736 of the 3,963 candidates had at least one citation repaired (1,503 of
the 3,527 kept examples). By kind, counted per citation:

| Repair | Count | What changed |
|---|---|---|
| `quote_unwrapped` | 1,361 | Quotation marks around the quote removed |
| `quote_shortened` | 513 | A verbatim quote over 200 characters cut to a window inside it, at sentence or clause edges where possible |
| `quote_fuzzy` | 189 | A small edit replaced by the exact source span |
| `quote_trimmed` | 73 | Edge ellipsis or trailing punctuation removed |
| `quote_normalized` | 35 | Letter case, quotation-mark or dash style restored |
| `quote_segment` | 11 | One verbatim part kept from a quote stitched with ellipses |
| `document_name_partial` | 2 | A shortened document name restored |

Every repair is stored on its example under `reference.repairs` with the text
before and after.

## Verification

After the build, all 3,527 examples were re-checked independently of the
build script: every citation in every answerable target is valid under the
contract's checker, no refusal target carries a citation, no example id
repeats, and no library appears in two splits.

## Limitations

- **Synthetic.** Questions and answers were written by one model. The answer
  prose was not checked by people beyond reading one 113-candidate dry run in
  full and samples of later runs. The checks guarantee that quotes are
  verbatim and documents exist; they do not guarantee that each sentence of
  prose follows from its quote. Only numbers are checked in the prose.
- **One teacher.** The student can inherit the teacher's habits, such as
  bolding the key value in an answer.
- **Shortened quotes.** Roughly one citation in six was cut to fit the
  200-character limit. Where the source sentence itself is longer than the
  limit, the quote starts or ends at a clause edge and not a sentence edge.
- **Two-part questions are artificial.** `two_gold` questions join two
  unrelated facts from the same library in one sentence. They teach citing
  two documents, not multi-hop reasoning.
- **Small validation set.** 166 examples from one library, 3 of them
  `partial`. Use it for loss curves, not for per-type conclusions.
- **Test libraries.** The test split is two libraries (health guides and
  Wikipedia technology articles). It measures transfer to unseen documents in
  those two domains.
- **English only**, and the refusal wording is the one app's.

## Licence

The examples quote their sources, so the dataset is released under CC BY-SA
4.0 to satisfy the Wikipedia articles' licence. The other sources are US
government works (public domain), public-domain texts, and documentation
under permissive licences (PSF, BSD, MIT / Apache-2.0); see
`corpus-manifest.json` for each one.
