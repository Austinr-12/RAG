"""ResponseCache, Teacher and ChatClient without network.

ResponseCache is shared by the builder's worker threads: concurrent puts must
all reach the file and the counters must add up. Teacher is driven by a stub
client and a cache under a temporary folder, never the real cache file.
ChatClient is built for a local endpoint (placeholder key) or for
api.openai.com with a made-up key, and its SDK client is replaced by a fake
stream. The request each endpoint gets is pinned here: vLLM's must not change,
and gpt-6-luna's carries what that model needs.

    python tests/test_teacher_cache.py
"""

from __future__ import annotations

import copy
import inspect
import json
import os
import sys
import tempfile
import threading
from pathlib import Path
from types import SimpleNamespace

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from ragft.contract import Contract, build_messages, load_contract  # noqa: E402
from ragft.teacher import ResponseCache, Teacher  # noqa: E402

CONTRACT = load_contract()
SOURCES = [{"documentName": "handbook.md", "content": "The warranty lasts one year.", "normalized": "The warranty lasts one year."}]


def test_concurrent_puts_all_land_and_counters_add_up():
    with tempfile.TemporaryDirectory() as d:
        path = Path(d) / "cache.jsonl"
        cache = ResponseCache(path)

        def worker(w: int) -> None:
            for i in range(50):
                cache.put(f"k{w}-{i}", f"v{w}-{i}")

        threads = [threading.Thread(target=worker, args=(w,)) for w in range(8)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        assert cache.misses == 400 and cache.hits == 0
        assert cache.get("k3-7") == "v3-7" and cache.hits == 1
        assert cache.get("nope") is None and cache.hits == 1
        assert len(path.read_text(encoding="utf-8").splitlines()) == 400
        reloaded = ResponseCache(path)
        assert reloaded.get("k7-49") == "v7-49" and reloaded.hits == 1


def test_key_ignores_option_order_and_is_a_sha256():
    msgs = [{"role": "user", "content": "x"}]
    a = ResponseCache.key("m", msgs, temperature=0.2, seed=0)
    b = ResponseCache.key("m", msgs, seed=0, temperature=0.2)
    assert a == b and len(a) == 64
    assert ResponseCache.key("m", msgs, seed=1) != a


# -- Teacher --------------------------------------------------------------------

class StubClient:
    """Stands in for ChatClient: hands out the queued replies in order and
    records every call. A plain string becomes a result with only ``text``,
    the shape Teacher must keep accepting. ``defaults`` plays the settings a
    real client adds to every request (contract sampling, reasoning effort)."""

    def __init__(self, *replies, model: str = "stub-model", **defaults):
        self.endpoint = SimpleNamespace(model=model)
        self.replies = list(replies)
        self.defaults = defaults
        self.calls: list[tuple[list, dict]] = []

    def request_kwargs(self, messages, **opts):
        return {"model": self.endpoint.model, "messages": list(messages), **self.defaults, **opts, "stream": True}

    def complete(self, messages, **opts):
        self.calls.append((list(messages), opts))
        reply = self.replies.pop(0)
        return SimpleNamespace(text=reply) if isinstance(reply, str) else reply


def teacher(tmp_path: Path, *replies) -> tuple[Teacher, StubClient]:
    client = StubClient(*replies)
    return Teacher(client, CONTRACT, cache=ResponseCache(tmp_path / "cache.jsonl")), client


def cache_rows(tmp_path: Path) -> list[dict]:
    path = tmp_path / "cache.jsonl"
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()] if path.exists() else []


def test_answer_sends_the_production_prompt_and_a_cache_hit_skips_the_client(tmp_path):
    t, client = teacher(tmp_path, "One year.")
    assert t.model == "stub-model"
    assert t.answer("How long is the warranty?", SOURCES) == "One year."
    assert t.answer("How long is the warranty?", SOURCES) == "One year."
    assert len(client.calls) == 1 and (t.cache.hits, t.cache.misses) == (1, 1)
    messages, opts = client.calls[0]
    assert messages == build_messages(CONTRACT, "How long is the warranty?", SOURCES)
    assert opts == {"seed": 0}  # contract sampling: no temperature or cap override
    # a second process: the cache file alone answers
    again, idle = teacher(tmp_path)
    assert again.answer("How long is the warranty?", SOURCES) == "One year." and idle.calls == []
    assert len(cache_rows(tmp_path)) == 1


def test_cache_key_covers_the_model_and_every_setting_the_client_sends(tmp_path):
    """An answer cached for one model or one sampling is never replayed for
    another: each change below must reach the client again."""
    cache = ResponseCache(tmp_path / "cache.jsonl")
    luna = {"temperature": 0.2, "max_completion_tokens": 1024, "reasoning_effort": "none"}
    variants = [
        ("gpt-4o-mini", {"temperature": 0.2, "max_completion_tokens": 1024}),
        ("gpt-6-luna", luna),
        ("gpt-6-luna", {**luna, "reasoning_effort": "low"}),
        ("gpt-6-luna", {**luna, "temperature": 0.3}),
        ("gpt-6-luna", {**luna, "max_completion_tokens": 512}),
        ("rag-grounded", {"temperature": 0.2, "max_tokens": 1024}),
    ]
    clients = []
    for i, (model, defaults) in enumerate(variants):
        client = StubClient(f"answer {i}", model=model, **defaults)
        clients.append(client)
        assert Teacher(client, CONTRACT, cache=cache).answer("How long?", SOURCES) == f"answer {i}"
    assert all(len(c.calls) == 1 for c in clients) and cache.misses == len(variants)
    assert len({r["key"] for r in cache_rows(tmp_path)}) == len(variants)
    # the same model and settings again: served from the cache
    idle = StubClient(model="gpt-6-luna", **luna)
    assert Teacher(idle, CONTRACT, cache=cache).answer("How long?", SOURCES) == "answer 1" and idle.calls == []
    # stream fields are transport, not sampling: they are not in the key
    messages = build_messages(CONTRACT, "How long?", SOURCES)
    assert ResponseCache.key("gpt-6-luna", messages, **luna, seed=0) in {r["key"] for r in cache_rows(tmp_path)}


def test_history_is_part_of_the_cache_key(tmp_path):
    t, client = teacher(tmp_path, "first", "second")
    history = [{"role": "user", "content": "Hi"}, {"role": "assistant", "content": "Hello."}]
    assert t.answer("And the battery?", SOURCES) == "first"
    assert t.answer("And the battery?", SOURCES, history) == "second"
    assert len(client.calls) == 2


def test_empty_reply_is_not_cached_and_is_asked_again(tmp_path):
    t, client = teacher(tmp_path, "", "   \n", "One year.")
    assert t.answer("How long?", SOURCES) == ""
    assert t.answer("How long?", SOURCES) == ""
    assert cache_rows(tmp_path) == [] and t.cache.misses == 0
    assert t.answer("How long?", SOURCES) == "One year."
    assert len(client.calls) == 3 and len(cache_rows(tmp_path)) == 1


def test_cut_off_production_answer_comes_back_empty_and_uncached(tmp_path):
    for reason in ("length", "content_filter"):
        cut = SimpleNamespace(text="The warranty lasts one", finish_reason=reason)
        t, client = teacher(tmp_path, cut, SimpleNamespace(text="One year.", finish_reason="stop"))
        assert t.answer(f"How long ({reason})?", SOURCES) == ""  # the filter then rejects it as empty_target
        assert t.answer(f"How long ({reason})?", SOURCES) == "One year."
        assert len(client.calls) == 2
    assert [r["text"] for r in cache_rows(tmp_path)] == ["One year.", "One year."]


def test_cut_off_side_call_keeps_its_text_but_is_not_cached(tmp_path):
    cut = SimpleNamespace(text="The sources cover warranty terms and", finish_reason="length")
    t, client = teacher(tmp_path, cut, cut)
    assert t.describe_sources(SOURCES) == "The sources cover warranty terms and"
    assert t.describe_sources(SOURCES) == "The sources cover warranty terms and"
    assert len(client.calls) == 2 and cache_rows(tmp_path) == []


def test_questions_fall_back_to_nothing_and_drop_malformed_items(tmp_path):
    good = {"question": "  How long is the warranty? ", "answer_span": " one year "}
    reply = json.dumps({"questions": [good, {"question": "No span?"}, {"answer_span": "no question"}, "not an object", {"question": "", "answer_span": "x"}]})
    t, client = teacher(tmp_path, "this is not JSON", reply, json.dumps({"other": 1}), json.dumps(["a", "list"]))
    assert t.questions("passage one") == []  # JSON fallback to {}
    assert t.questions("passage two") == [{"question": "How long is the warranty?", "answer_span": "one year"}]
    assert t.questions("passage three") == [] and t.questions("passage four") == []
    messages, opts = client.calls[1]
    assert messages[1]["content"] == "PASSAGE:\npassage two" and "write 3 questions" in messages[0]["content"]
    assert opts == {"temperature": 0.7, "max_tokens": 700, "json_mode": True, "seed": 0}


def test_two_passage_questions_need_both_spans(tmp_path):
    full = {"question": "What is A, and what is B? ", "answer_span_a": "a", "answer_span_b": " b"}
    reply = json.dumps({"questions": [full, {"question": "Only A?", "answer_span_a": "a"}]})
    t, client = teacher(tmp_path, reply)
    assert t.two_passage_questions("alpha", "beta", n=1) == [{"question": "What is A, and what is B?", "answer_span_a": "a", "answer_span_b": "b"}]
    assert client.calls[0][0][1]["content"] == "PASSAGE A:\nalpha\n\nPASSAGE B:\nbeta"


def test_checks_default_to_the_safe_side_on_a_broken_reply(tmp_path):
    t, _ = teacher(tmp_path, "garbage", json.dumps({"answerable": False, "why": "not stated"}), "garbage",
                   json.dumps({"answers_covered_part": True, "acknowledges_uncovered_part": 1}))
    assert t.is_answerable("q one", SOURCES) is True  # unknown counts as answerable: the negative is dropped
    assert t.is_answerable("q two", SOURCES) is False
    assert t.partial_check("q", "reply one") == {"answers_covered_part": False, "acknowledges_uncovered_part": False}
    assert t.partial_check("q", "reply two") == {"answers_covered_part": True, "acknowledges_uncovered_part": True}


def test_describe_sources_keeps_only_a_first_line_that_starts_the_right_way(tmp_path):
    t, client = teacher(tmp_path, "The sources cover warranty terms.\nThey also mention support.", "Warranty terms and support hours.")
    assert t.describe_sources(SOURCES) == "The sources cover warranty terms."
    other = [{"documentName": "faq.txt", "content": "Phone support.", "normalized": "Phone support."}]
    assert t.describe_sources(other) == ""
    assert client.calls[0][1] == {"temperature": 0.3, "max_tokens": 60, "seed": 0}
    assert client.calls[0][0][1]["content"] == "SOURCES:\n[1] handbook.md\nThe warranty lasts one year."


# -- ChatClient -------------------------------------------------------------------

def _chunk(content=None, finish=None, usage=None, choices=True):
    choice = SimpleNamespace(delta=SimpleNamespace(content=content), finish_reason=finish)
    return SimpleNamespace(usage=usage, choices=[choice] if choices else [])


class FakeSDK:
    """The part of the OpenAI SDK client ChatClient uses: chat.completions.create."""

    def __init__(self, chunks):
        self.chunks = chunks
        self.requests: list[dict] = []
        self.chat = SimpleNamespace(completions=SimpleNamespace(create=self._create))

    def _create(self, **kwargs):
        self.requests.append(kwargs)
        return iter(self.chunks)


def chat_client(chunks):
    pytest.importorskip("openai")
    from ragft.client import PLACEHOLDER_API_KEY, ChatClient, Endpoint

    endpoint = Endpoint.vllm()  # no OPENAI_API_KEY, no network at construction
    assert endpoint.api_key == PLACEHOLDER_API_KEY and endpoint.base_url.startswith("http://127.0.0.1")
    client = ChatClient(endpoint, CONTRACT)
    client._client = FakeSDK(chunks)
    return client


def openai_client(chunks=(), model=None, contract=CONTRACT):
    """A ChatClient for api.openai.com (``base_url=None``) with a made-up key
    and a fake stream. Nothing is sent anywhere."""
    pytest.importorskip("openai")
    from ragft.client import DEFAULT_OPENAI_MODEL, ChatClient, Endpoint

    endpoint = Endpoint(model=model or DEFAULT_OPENAI_MODEL, base_url=None, api_key="test-key-not-real")
    client = ChatClient(endpoint, contract)
    client._client = FakeSDK(list(chunks))
    return client


def test_chat_client_joins_the_stream_and_reads_usage_from_the_last_chunk():
    usage = SimpleNamespace(prompt_tokens=11, completion_tokens=3)
    client = chat_client([
        _chunk(""),                      # role-only first delta: not a token yet
        _chunk("One"), _chunk(" year"), _chunk("."),
        _chunk(None, finish="stop"),
        _chunk(usage=usage, choices=False),  # usage-only chunk with empty choices
    ])
    messages = [{"role": "user", "content": "How long?"}]
    result = client.complete(messages)
    assert result.text == "One year." and result.finish_reason == "stop"
    assert (result.prompt_tokens, result.completion_tokens) == (11, 3)
    assert result.ttft_s is not None and 0 <= result.ttft_s <= result.total_s
    assert result.as_dict()["text"] == "One year."
    assert client._client.requests == [{
        "model": "rag-grounded", "messages": messages,
        "temperature": CONTRACT.temperature, "max_tokens": CONTRACT.max_output_tokens,
        "stream": True, "stream_options": {"include_usage": True},
    }]


def test_chat_client_overrides_and_an_empty_stream():
    client = chat_client([_chunk(None, finish="length")])
    result = client.complete([{"role": "user", "content": "x"}], seed=0, temperature=0.7, max_tokens=50,
                             json_mode=True, extra_body={"top_k": 20})
    assert result.text == "" and result.ttft_s is None and result.finish_reason == "length"
    assert result.prompt_tokens is None and result.completion_tokens is None
    sent = client._client.requests[0]
    assert (sent["temperature"], sent["max_tokens"], sent["seed"]) == (0.7, 50, 0)
    assert sent["response_format"] == {"type": "json_object"} and sent["extra_body"] == {"top_k": 20}


def test_openai_default_model_is_gpt_6_luna():
    pytest.importorskip("openai")
    from ragft.client import DEFAULT_OPENAI_MODEL, OPENAI_REASONING_EFFORT, Endpoint

    # Why by hand and not monkeypatch: this file also runs as a plain script.
    saved = os.environ.get("OPENAI_API_KEY")
    try:
        os.environ["OPENAI_API_KEY"] = "test-key-not-real"
        endpoint = Endpoint.openai()
        assert DEFAULT_OPENAI_MODEL == "gpt-6-luna" and endpoint.model == "gpt-6-luna" and endpoint.base_url is None
        assert OPENAI_REASONING_EFFORT == {"gpt-6-luna": "none"}
        assert Endpoint.openai("some-other-model").model == "some-other-model"  # --teacher stays overridable
        del os.environ["OPENAI_API_KEY"]
        with pytest.raises(RuntimeError):
            Endpoint.openai()
    finally:
        os.environ.pop("OPENAI_API_KEY", None)
        if saved is not None:
            os.environ["OPENAI_API_KEY"] = saved


def test_gpt_6_luna_request_keeps_contract_sampling_with_reasoning_off():
    client = openai_client([_chunk("One year."), _chunk(None, finish="stop")])
    messages = [{"role": "user", "content": "How long?"}]
    assert client.complete(messages, seed=0).text == "One year."
    assert client._client.requests == [{
        "model": "gpt-6-luna", "messages": messages,
        "temperature": CONTRACT.temperature, "max_completion_tokens": CONTRACT.max_output_tokens,
        "reasoning_effort": "none",
        "stream": True, "stream_options": {"include_usage": True},
        "seed": 0,
    }]
    assert client.request_kwargs(messages, seed=0) == client._client.requests[0]  # one shaping path
    assert "max_tokens" not in client._client.requests[0]  # gpt-6-luna answers it with HTTP 400


def test_other_openai_models_get_no_reasoning_effort():
    client = openai_client(model="gpt-4o-mini")
    sent = client.request_kwargs([{"role": "user", "content": "x"}])
    assert "reasoning_effort" not in sent and "max_tokens" not in sent
    assert (sent["temperature"], sent["max_completion_tokens"]) == (CONTRACT.temperature, CONTRACT.max_output_tokens)


def test_vllm_request_is_unchanged_whatever_the_model_is_called():
    pytest.importorskip("openai")
    from ragft.client import ChatClient, Endpoint

    messages = [{"role": "user", "content": "How long?"}]
    for model in ("rag-grounded", "gpt-6-luna"):  # the endpoint decides, never the name
        sent = ChatClient(Endpoint.vllm(model), CONTRACT).request_kwargs(messages, seed=0)
        assert sent == {
            "model": model, "messages": messages,
            "temperature": CONTRACT.temperature, "max_tokens": CONTRACT.max_output_tokens,
            "stream": True, "stream_options": {"include_usage": True},
            "seed": 0,
        }
        assert list(sent) == ["model", "messages", "temperature", "max_tokens", "stream", "stream_options", "seed"]
    side = ChatClient(Endpoint.vllm(), CONTRACT).request_kwargs(messages, temperature=0.0, max_tokens=80, json_mode=True)
    assert "reasoning_effort" not in side and "max_completion_tokens" not in side
    assert (side["temperature"], side["max_tokens"], side["response_format"]) == (0.0, 80, {"type": "json_object"})


def test_teacher_side_calls_on_gpt_6_luna_use_json_mode_and_their_own_sampling(tmp_path):
    reply = json.dumps({"questions": [{"question": "How long is the warranty?", "answer_span": "one year"}]})
    client = openai_client([_chunk(reply), _chunk(None, finish="stop")])
    t = Teacher(client, CONTRACT, cache=ResponseCache(tmp_path / "cache.jsonl"))
    assert t.model == "gpt-6-luna"
    assert t.questions("The warranty lasts one year.") == [{"question": "How long is the warranty?", "answer_span": "one year"}]
    assert t.is_answerable("How long?", SOURCES) is True  # the fake stream replays; the reply has no "answerable"
    assert t.describe_sources(SOURCES) == ""
    questions, check, describe = client._client.requests
    common = {"model": "gpt-6-luna", "reasoning_effort": "none", "stream": True, "stream_options": {"include_usage": True}, "seed": 0}
    json_object = {"response_format": {"type": "json_object"}}
    assert {k: v for k, v in questions.items() if k != "messages"} == {**common, **json_object, "temperature": 0.7, "max_completion_tokens": 700}
    assert {k: v for k, v in check.items() if k != "messages"} == {**common, **json_object, "temperature": 0.0, "max_completion_tokens": 120}
    assert {k: v for k, v in describe.items() if k != "messages"} == {**common, "temperature": 0.3, "max_completion_tokens": 60}
    # JSON mode is refused unless the messages say "JSON": every JSON side prompt does
    assert all("JSON" in r["messages"][0]["content"] for r in (questions, check))
    assert len(cache_rows(tmp_path)) == 3


def test_teacher_production_answer_on_gpt_6_luna_and_its_cache_key(tmp_path):
    stream = [_chunk("One year."), _chunk(None, finish="stop")]
    client = openai_client(stream)
    cache = ResponseCache(tmp_path / "cache.jsonl")
    t = Teacher(client, CONTRACT, cache=cache)
    assert t.answer("How long?", SOURCES) == "One year." and t.answer("How long?", SOURCES) == "One year."
    assert len(client._client.requests) == 1
    sent = client._client.requests[0]
    assert sent["messages"] == build_messages(CONTRACT, "How long?", SOURCES)
    assert (sent["temperature"], sent["max_completion_tokens"], sent["reasoning_effort"], sent["seed"]) == (
        CONTRACT.temperature, CONTRACT.max_output_tokens, "none", 0)
    # the key spells out the sampling that was sent, not just the seed
    assert cache_rows(tmp_path)[0]["key"] == ResponseCache.key(
        "gpt-6-luna", sent["messages"], temperature=CONTRACT.temperature,
        max_completion_tokens=CONTRACT.max_output_tokens, reasoning_effort="none", seed=0)
    # the key the old code wrote for gpt-4o-mini (model, messages, seed only) is not it
    assert cache_rows(tmp_path)[0]["key"] != ResponseCache.key("gpt-4o-mini", sent["messages"], seed=0)
    assert cache_rows(tmp_path)[0]["key"] != ResponseCache.key("gpt-6-luna", sent["messages"], seed=0)
    # a contract with other sampling, or another teacher model, asks again
    raw = copy.deepcopy(dict(CONTRACT.raw))
    raw["generation"]["temperature"] = CONTRACT.temperature + 0.1
    warmer = openai_client(stream, contract=Contract(raw))
    assert Teacher(warmer, Contract(raw), cache=cache).answer("How long?", SOURCES) == "One year."
    other = openai_client(stream, model="gpt-4o-mini")
    assert Teacher(other, CONTRACT, cache=cache).answer("How long?", SOURCES) == "One year."
    assert len(warmer._client.requests) == 1 and len(other._client.requests) == 1
    assert len({r["key"] for r in cache_rows(tmp_path)}) == 3


def test_teacher_runs_on_a_real_chat_client_with_a_fake_stream(tmp_path):
    client = chat_client([_chunk("One year."), _chunk(None, finish="length")])
    t = Teacher(client, CONTRACT, cache=ResponseCache(tmp_path / "cache.jsonl"))
    assert t.model == "rag-grounded"
    assert t.answer("How long?", SOURCES) == "" and cache_rows(tmp_path) == []  # cut off at the cap


if __name__ == "__main__":
    tests = [v for k, v in sorted(globals().items()) if k.startswith("test_") and callable(v)]
    for test in tests:
        if "tmp_path" in inspect.signature(test).parameters:  # pytest's fixture, by hand
            with tempfile.TemporaryDirectory() as d:
                test(Path(d))
        else:
            test()
        print(f"ok  {test.__name__}")
    print(f"{len(tests)} passed")
