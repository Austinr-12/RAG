import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkRateLimit } from "./rateLimit";

// Why: no UPSTASH_* env vars in the test environment, so checkRateLimit
// resolves to the in-memory backend. Buckets are module-level state — every
// test uses a unique bucket name to stay isolated.
let n = 0;
const bucket = () => `test:${++n}`;

describe("in-memory rate limiter", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-10T12:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("allows up to the limit and then rejects", async () => {
    const b = bucket();
    expect((await checkRateLimit(b, "u1", 2, 60_000)).ok).toBe(true);
    expect((await checkRateLimit(b, "u1", 2, 60_000)).ok).toBe(true);
    const third = await checkRateLimit(b, "u1", 2, 60_000);
    expect(third.ok).toBe(false);
    if (!third.ok) {
      expect(third.retryAfterSec).toBeGreaterThan(0);
      expect(third.retryAfterSec).toBeLessThanOrEqual(60);
    }
  });

  it("tracks users independently", async () => {
    const b = bucket();
    expect((await checkRateLimit(b, "u1", 1, 60_000)).ok).toBe(true);
    expect((await checkRateLimit(b, "u1", 1, 60_000)).ok).toBe(false);
    expect((await checkRateLimit(b, "u2", 1, 60_000)).ok).toBe(true);
  });

  it("resets after the window elapses", async () => {
    const b = bucket();
    expect((await checkRateLimit(b, "u1", 1, 60_000)).ok).toBe(true);
    expect((await checkRateLimit(b, "u1", 1, 60_000)).ok).toBe(false);
    vi.advanceTimersByTime(60_001);
    expect((await checkRateLimit(b, "u1", 1, 60_000)).ok).toBe(true);
  });

  it("reports remaining capacity", async () => {
    const b = bucket();
    const first = await checkRateLimit(b, "u1", 5, 60_000);
    expect(first).toEqual({ ok: true, remaining: 4 });
    const second = await checkRateLimit(b, "u1", 5, 60_000);
    expect(second).toEqual({ ok: true, remaining: 3 });
  });

  it("sweeps expired windows without touching live ones", async () => {
    const short = bucket();
    const long = bucket();
    expect((await checkRateLimit(short, "u1", 1, 1_000)).ok).toBe(true);
    expect((await checkRateLimit(long, "u1", 2, 10 * 60_000)).ok).toBe(true);
    // Past the sweep interval: the 1s window is expired, the 10min one is not.
    vi.advanceTimersByTime(61_000);
    expect(await checkRateLimit(short, "u1", 1, 1_000)).toEqual({
      ok: true,
      remaining: 0,
    });
    expect(await checkRateLimit(long, "u1", 2, 10 * 60_000)).toEqual({
      ok: true,
      remaining: 0,
    });
    expect((await checkRateLimit(long, "u1", 2, 10 * 60_000)).ok).toBe(false);
  });
});

// Why: the backend is cached in a module-level variable on the first call, so
// each Upstash test stubs the env, resets the module registry and imports a
// fresh copy. afterEach restores env + globals so the statically imported
// module above keeps resolving to the in-memory backend.
describe("Upstash rate limiter", () => {
  const URL = "https://unit-test.upstash.invalid";
  const TOKEN = "unit-test-token";

  async function loadWithUpstash() {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", URL);
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", TOKEN);
    vi.resetModules();
    return (await import("./rateLimit")).checkRateLimit;
  }

  /** Stub fetch with a pipeline reply of [INCR count, EXPIRE result, PTTL ms]. */
  function stubPipeline(count: number, pttlMs: number) {
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify([{ result: count }, { result: 1 }, { result: pttlMs }]),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("sends one authenticated INCR + EXPIRE NX + PTTL pipeline", async () => {
    const fetchMock = stubPipeline(1, 60_000);
    const check = await loadWithUpstash();

    expect(await check("chat:min", "u1", 10, 60_000)).toEqual({
      ok: true,
      remaining: 9,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${URL}/pipeline`);
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(String(init?.body))).toEqual([
      ["INCR", "rl:chat:min:u1"],
      ["EXPIRE", "rl:chat:min:u1", "60", "NX"],
      ["PTTL", "rl:chat:min:u1"],
    ]);
  });

  it("allows the request that reaches the limit exactly", async () => {
    stubPipeline(10, 30_000);
    const check = await loadWithUpstash();
    expect(await check("b", "u1", 10, 60_000)).toEqual({ ok: true, remaining: 0 });
  });

  it("rejects past the limit with a PTTL-based retryAfter", async () => {
    stubPipeline(11, 12_300);
    const check = await loadWithUpstash();
    expect(await check("b", "u1", 10, 60_000)).toEqual({
      ok: false,
      retryAfterSec: 13,
    });
  });

  it("falls back to the window length when PTTL is not positive", async () => {
    // PTTL returns -1 (no expiry) or -2 (no key) — never a usable wait.
    stubPipeline(11, -1);
    const check = await loadWithUpstash();
    expect(await check("b", "u1", 10, 90_000)).toEqual({
      ok: false,
      retryAfterSec: 90,
    });
  });

  it("fails open and logs when Upstash answers with an error status", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("unavailable", { status: 503 })),
    );
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const check = await loadWithUpstash();
    expect(await check("b", "u1", 10, 60_000)).toEqual({ ok: true, remaining: 10 });
    expect(log).toHaveBeenCalledTimes(1);
  });

  it("fails open when the request times out or the network fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new DOMException("The operation timed out.", "TimeoutError");
      }),
    );
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const check = await loadWithUpstash();
    expect(await check("b", "u1", 10, 60_000)).toEqual({ ok: true, remaining: 10 });
    expect(log).toHaveBeenCalledTimes(1);
  });

  it("stays on the in-memory backend unless BOTH env vars are set", async () => {
    const fetchMock = stubPipeline(1, 60_000);
    vi.stubEnv("UPSTASH_REDIS_REST_URL", URL);
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    vi.resetModules();
    const { checkRateLimit: check } = await import("./rateLimit");
    expect(await check("partial-env", "u1", 1, 60_000)).toEqual({
      ok: true,
      remaining: 0,
    });
    expect((await check("partial-env", "u1", 1, 60_000)).ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
