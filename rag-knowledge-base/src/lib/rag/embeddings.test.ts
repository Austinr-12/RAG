import { beforeEach, describe, expect, it, vi } from "vitest";

// Why: embedBatch fans a large upload out over a small worker pool, and the
// chunk INSERT pairs embeddings[i] with chunks[i] by position. If a slow batch
// could land in the wrong slot, chunks would be stored with another chunk's
// vector and retrieval would silently degrade. The OpenAI client is mocked —
// no network, no key.
const mocks = vi.hoisted(() => ({ create: vi.fn() }));

vi.mock("@/lib/openai", () => ({
  getOpenAIClient: () => ({ embeddings: { create: mocks.create } }),
}));

import { EMBEDDING_MODEL, embed, embedBatch } from "./embeddings";

/** Fake vector that encodes which text it came from: "t17" -> [17]. */
const vectorFor = (text: string) => [Number(text.slice(1))];

describe("embedBatch", () => {
  beforeEach(() => {
    mocks.create.mockReset();
  });

  it("makes no request for an empty input", async () => {
    await expect(embedBatch([])).resolves.toEqual([]);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("keeps input order across concurrent batches that finish out of order", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    mocks.create.mockImplementation(async ({ input }: { input: string[] }) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      // Earlier batches resolve LATER, and items come back reversed with an
      // explicit `index`, as the API is allowed to do.
      const first = Number(input[0].slice(1));
      await new Promise((r) => setTimeout(r, 30 - first / 20));
      inFlight--;
      return {
        data: input
          .map((text, index) => ({ index, embedding: vectorFor(text) }))
          .reverse(),
      };
    });

    const texts = Array.from({ length: 450 }, (_, i) => `t${i}`);
    const out = await embedBatch(texts);

    expect(out).toHaveLength(450);
    expect(out).toEqual(texts.map(vectorFor));
    // 450 texts = 5 batches of at most 100, never more than 4 in flight.
    expect(mocks.create).toHaveBeenCalledTimes(5);
    expect(mocks.create.mock.calls.map(([arg]) => arg.input.length).sort()).toEqual(
      [100, 100, 100, 100, 50].sort(),
    );
    expect(maxInFlight).toBeGreaterThan(1);
    expect(maxInFlight).toBeLessThanOrEqual(4);
    for (const [arg] of mocks.create.mock.calls) {
      expect(arg.model).toBe(EMBEDDING_MODEL);
    }
  });

  it("embed() returns the single vector", async () => {
    mocks.create.mockResolvedValue({ data: [{ index: 0, embedding: [0.25, 0.5] }] });
    await expect(embed("hello")).resolves.toEqual([0.25, 0.5]);
    expect(mocks.create).toHaveBeenCalledWith({
      model: EMBEDDING_MODEL,
      input: ["hello"],
    });
  });
});
