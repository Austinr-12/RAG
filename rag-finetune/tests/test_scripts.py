"""Tests for the pure functions in scripts/: gold sampling and example ids in
build_dataset.py, text splitting and file verification in fetch_corpus.py.
No network, no teacher, no corpus on disk.

    python tests/test_scripts.py
"""

from __future__ import annotations

import random
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scripts"))

import fetch_corpus  # noqa: E402  (stdlib only)
from ragft.corpus import Chunk, Corpus, Document  # noqa: E402

# Why importorskip: build_dataset.py imports the OpenAI SDK and python-dotenv
# at the top. Nothing here calls them, but a bare Python without the project
# environment should skip these tests, not fail to collect.
pytest.importorskip("openai")
pytest.importorskip("dotenv")
import build_dataset  # noqa: E402

PROSE = "The inspector records each reading in the logbook before the next shift begins and signs the page. "
assert len(PROSE * 4) >= build_dataset.MIN_GOLD_CHARS


def _doc(filename: str, library: str, texts: list[str]) -> Document:
    doc = Document(filename=filename, library=library, title=filename, manifest_id=filename, license="x")
    doc.chunks = [Chunk(document=filename, library=library, index=i, count=len(texts), content=t, normalized=t) for i, t in enumerate(texts)]
    return doc


def _corpus() -> Corpus:
    good = PROSE * 4
    return Corpus([
        _doc("big.pdf", "lib1", [f"{good} Reading {i}." for i in range(60)]),   # over the per-document cap
        _doc("small.md", "lib1", [f"{good} Note {i}." for i in range(3)] + ["Too short to be a gold chunk."]),
        _doc("table.txt", "lib2", ["1 2 3 4 5 6 7 8 9 0 " * 40]),               # numbers only: never gold
        _doc("guide.txt", "lib2", [f"{good} Step {i}." for i in range(5)]),
    ])


def test_gold_worthy_skips_short_and_numeric_chunks():
    corpus = _corpus()
    assert build_dataset.gold_worthy(corpus.chunk(("big.pdf", 0)))
    assert not build_dataset.gold_worthy(corpus.chunk(("small.md", 3)))
    assert not build_dataset.gold_worthy(corpus.chunk(("table.txt", 0)))


def test_sample_gold_chunks_caps_each_document_and_takes_turns():
    corpus = _corpus()
    cap = build_dataset.MAX_PER_DOCUMENT
    everything = build_dataset.sample_gold_chunks(corpus, 10_000, random.Random(1))
    per_doc = {name: sum(1 for c in everything if c.document == name) for name in corpus.documents}
    assert per_doc == {"big.pdf": cap, "small.md": 3, "table.txt": 0, "guide.txt": 5}
    assert len({c.key for c in everything}) == len(everything) == cap + 8  # the pool is smaller than the request
    assert all(build_dataset.gold_worthy(c) for c in everything)
    # round-robin: the first pass takes one chunk from every document that has any
    assert {c.document for c in everything[:3]} == {"big.pdf", "small.md", "guide.txt"}
    assert {c.document for c in everything[3:6]} == {"big.pdf", "small.md", "guide.txt"}


def test_sample_gold_chunks_returns_exactly_n_and_is_seeded():
    corpus = _corpus()
    a = build_dataset.sample_gold_chunks(corpus, 7, random.Random(5))
    b = build_dataset.sample_gold_chunks(corpus, 7, random.Random(5))
    c = build_dataset.sample_gold_chunks(corpus, 7, random.Random(6))
    assert len(a) == 7 and [x.key for x in a] == [x.key for x in b]
    assert [x.key for x in a] != [x.key for x in c]
    assert build_dataset.sample_gold_chunks(corpus, 0, random.Random(5)) == []


def test_example_ids_differ_for_documents_that_share_a_long_prefix():
    names = ["gutenberg-1342-pride-and-prejudice-part1of3.txt", "gutenberg-1342-pride-and-prejudice-part2of3.txt"]
    assert names[0][:24] == names[1][:24]  # the old 24-character prefix collided here
    chunks = [Chunk(document=n, library="classic-books", index=4, count=9, content="x", normalized="x") for n in names]
    ids = {build_dataset.Builder._id(kind, c, seq) for kind in ("single", "negative") for c in chunks for seq in (0, 1)}
    assert len(ids) == 8
    assert build_dataset.Builder._id("single", chunks[0], 1) == f"single-classic-books-{names[0]}-4-1"


def test_examples_record_the_teacher_that_made_them_and_the_default_is_gpt_6_luna():
    from types import SimpleNamespace

    from ragft.contract import load_contract

    assert build_dataset.DEFAULT_OPENAI_MODEL == "gpt-6-luna"  # the --teacher default
    corpus, contract = _corpus(), load_contract()
    for model in (build_dataset.DEFAULT_OPENAI_MODEL, "some-other-model"):  # --teacher stays overridable
        builder = build_dataset.Builder(corpus, SimpleNamespace(model=model), contract, seed=1, top_k=contract.top_k)
        ex = builder._new("single", corpus.chunk(("big.pdf", 0)), 0, "What is recorded?", [], [], {})
        assert ex.teacher_model == model and ex.contract_sha256 == contract.sha256


def test_split_text_cuts_at_paragraphs_and_loses_nothing():
    paragraphs = [f"Paragraph {i}. " + "word " * 30 for i in range(12)]
    blob = "\r\n\r\n".join(paragraphs).encode("utf-8")  # CRLF input is normalized first
    pieces = fetch_corpus.split_text(blob, 3)
    assert len(pieces) == 3 and all(p.strip() for p in pieces)
    assert b"\n\n".join(pieces).decode("utf-8") == "\n\n".join(paragraphs)
    assert max(len(p) for p in pieces) < 2 * min(len(p) for p in pieces)  # similar sizes
    assert fetch_corpus.split_text(blob, 1) == ["\n\n".join(paragraphs).encode("utf-8")]


def test_split_text_falls_back_to_lines_then_characters():
    lines = "\n".join(f"line {i} of a text without blank lines" for i in range(10))
    by_line = fetch_corpus.split_text(lines.encode("utf-8"), 2)
    assert len(by_line) == 2 and b"\n".join(by_line).decode("utf-8") == lines
    by_char = fetch_corpus.split_text(b"abcdefghij", 3)
    assert by_char == [b"abcd", b"efgh", b"ij"]
    with pytest.raises(RuntimeError, match="could not split"):
        fetch_corpus.split_text(b"ab", 3)


def test_verify_names_what_is_wrong_with_a_download():
    text, pdf = {"kind": "txt"}, {"kind": "pdf"}
    prose = ("Plain readable text about nothing in particular. " * 60).encode("utf-8")
    assert len(prose) >= fetch_corpus.MIN_BYTES
    assert fetch_corpus.verify(text, prose) is None
    assert fetch_corpus.verify({"kind": "wikipedia"}, prose) is None
    assert fetch_corpus.verify(text, b"tiny").startswith("too small")
    assert fetch_corpus.verify(text, b"<!doctype html><html><body>" + prose) == "HTML page instead of text"
    assert fetch_corpus.verify(text, b"\xff\xfe" + prose) == "not clean text"
    assert fetch_corpus.verify(text, b"\x00\x01\x02" * 2000) == "not clean text"
    assert fetch_corpus.verify(pdf, b"%PDF-1.7\n" + prose) is None
    assert fetch_corpus.verify(pdf, prose).startswith("not a PDF")


if __name__ == "__main__":
    tests = [v for k, v in sorted(globals().items()) if k.startswith("test_") and callable(v)]
    for test in tests:
        test()
        print(f"ok  {test.__name__}")
    print(f"{len(tests)} passed")


def test_strip_gutenberg_keeps_only_the_work():
    raw = ("\ufeffThe Project Gutenberg eBook of Example\r\n\r\nTitle: Example\r\n\r\n"
           "*** START OF THE PROJECT GUTENBERG EBOOK EXAMPLE ***\r\n\r\nCHAPTER I.\r\n\r\nIt was a bright day.\r\n\r\n"
           "*** END OF THE PROJECT GUTENBERG EBOOK EXAMPLE ***\r\n\r\nUpdated editions will replace the previous one. "
           "You provide a full refund of any money paid.\r\n")
    out = fetch_corpus.strip_gutenberg(raw.encode("utf-8")).decode("utf-8")
    assert out == "CHAPTER I.\r\n\r\nIt was a bright day.\n"
    assert "Gutenberg" not in out and "refund" not in out


def test_strip_gutenberg_fails_loudly_without_markers():
    import pytest
    with pytest.raises(RuntimeError, match="markers not found"):
        fetch_corpus.strip_gutenberg(b"Just a text file with no wrapper at all.")
    with pytest.raises(RuntimeError):
        fetch_corpus.strip_gutenberg(b"*** END OF THE PROJECT GUTENBERG EBOOK X ***\n*** START OF THE PROJECT GUTENBERG EBOOK X ***")


def test_is_gutenberg_matches_the_host_only():
    assert fetch_corpus.is_gutenberg("https://www.gutenberg.org/cache/epub/11/pg11.txt")
    assert fetch_corpus.is_gutenberg("https://gutenberg.org/files/1/1.txt")
    assert not fetch_corpus.is_gutenberg("https://example.org/gutenberg.org/file.txt")
    assert not fetch_corpus.is_gutenberg("https://notgutenberg.org/x.txt")
