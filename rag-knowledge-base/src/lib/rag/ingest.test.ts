import { beforeEach, describe, expect, it, vi } from "vitest";

// Why: ingest is where an upload turns into OpenAI spend and database rows.
// These tests pin the ordering guarantees — the chunk cap is enforced BEFORE
// any embedding request, and nothing is written unless embedding succeeded.
// Prisma and the embedding client are mocked; no network, no database.
const mocks = vi.hoisted(() => ({
  embedBatch: vi.fn(),
  transaction: vi.fn(),
  count: vi.fn(),
  create: vi.fn(),
  executeRawUnsafe: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { $transaction: mocks.transaction },
}));

vi.mock("@/lib/rag/embeddings", () => ({
  EMBEDDING_DIMENSIONS: 1536,
  embedBatch: mocks.embedBatch,
}));

import {
  ChunkLimitExceededError,
  DocumentQuotaExceededError,
  ingest,
} from "./ingest";
import { chunkText } from "./chunking";
import { UPLOAD_LIMITS } from "@/lib/security/rateLimit";

const vector = () => new Array<number>(1536).fill(0);

function input(text: string, extra: { maxDocuments?: number; filename?: string } = {}) {
  return {
    buffer: Buffer.from(text, "utf8"),
    filename: extra.filename ?? "notes.txt",
    mimeType: "text/plain",
    userId: "user-1",
    maxDocuments: extra.maxDocuments,
  };
}

describe("ingest", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.embedBatch.mockImplementation(async (texts: string[]) =>
      texts.map(vector),
    );
    mocks.count.mockResolvedValue(0);
    mocks.create.mockResolvedValue({ id: "doc-1" });
    mocks.executeRawUnsafe.mockResolvedValue(1);
    mocks.transaction.mockImplementation(
      async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          document: { count: mocks.count, create: mocks.create },
          $executeRawUnsafe: mocks.executeRawUnsafe,
        }),
    );
  });

  it("rejects a file over the chunk cap before any embedding request", async () => {
    // One paragraph per chunk: each is too long to merge with its neighbour.
    const paragraph = "word ".repeat(120).trim();
    const text = Array.from(
      { length: UPLOAD_LIMITS.maxChunksPerFile + 1 },
      () => paragraph,
    ).join("\n\n");
    expect(chunkText(text).length).toBeGreaterThan(UPLOAD_LIMITS.maxChunksPerFile);

    await expect(ingest(input(text))).rejects.toBeInstanceOf(ChunkLimitExceededError);
    expect(mocks.embedBatch).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("rejects a file with no extractable text before embedding", async () => {
    await expect(ingest(input("  \n\t "))).rejects.toThrow("No extractable text");
    expect(mocks.embedBatch).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("embeds the chunks and inserts them in order with their document", async () => {
    const text = "The warranty lasts one year.";
    const result = await ingest(input(text));

    expect(result).toEqual({ documentId: "doc-1", chunkCount: 1 });
    expect(mocks.embedBatch).toHaveBeenCalledTimes(1);
    expect(mocks.embedBatch).toHaveBeenCalledWith([text]);
    expect(mocks.create).toHaveBeenCalledWith({
      data: { name: "notes.txt", userId: "user-1" },
      select: { id: true },
    });
    const [sql, id, content, embedding, documentId, index] =
      mocks.executeRawUnsafe.mock.calls[0];
    expect(sql).toContain('INSERT INTO "Chunk"');
    expect(sql).toContain("($1, $2, $3::vector, $4, $5)");
    expect(typeof id).toBe("string");
    expect(content).toBe(text);
    expect(JSON.parse(embedding)).toHaveLength(1536);
    expect(documentId).toBe("doc-1");
    expect(index).toBe(0);
  });

  it("writes nothing when an embedding has the wrong dimension", async () => {
    mocks.embedBatch.mockResolvedValue([[0.1, 0.2]]);
    await expect(ingest(input("short text"))).rejects.toThrow(
      "Embedding dimension mismatch",
    );
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("re-checks the document quota inside the transaction", async () => {
    mocks.count.mockResolvedValue(3);
    await expect(
      ingest(input("short text", { maxDocuments: 3 })),
    ).rejects.toBeInstanceOf(DocumentQuotaExceededError);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.executeRawUnsafe).not.toHaveBeenCalled();
  });

  it("skips the quota query when no cap is given", async () => {
    await ingest(input("short text"));
    expect(mocks.count).not.toHaveBeenCalled();
  });

  it("caps the stored filename length", async () => {
    await ingest(input("short text", { filename: "n".repeat(400) + ".txt" }));
    expect(mocks.create.mock.calls[0][0].data.name).toHaveLength(
      UPLOAD_LIMITS.maxFilenameChars,
    );
  });
});
