import { describe, expect, it, vi } from "vitest";
import { comparisonMarkdown, runEval, type RetrieverFn } from "./runner";
import type { EvalQuestion } from "./questions";
import type { RetrievedChunk } from "@/lib/rag/retrieve";

// Why: this is the code that writes the checked-in eval-results.md. A stub
// retriever keeps it DB-free: the answer to q-price sits at rank 2, and
// q-warranty is never retrieved.
function chunk(content: string, similarity: number): RetrievedChunk {
  return {
    chunkId: content,
    content,
    index: 0,
    documentId: "d",
    documentName: "Doc",
    similarity,
  };
}

const QUESTIONS: EvalQuestion[] = [
  { id: "q-price", question: "What is the price?", expectedSubstrings: ["$2,899"] },
  { id: "q-warranty", question: "How long is the warranty?", expectedSubstrings: ["one-year"] },
];

const stubRetriever: RetrieverFn = async () => [
  chunk("specifications table", 0.6),
  chunk("The Pro costs $2,899.", 0.4),
];

describe("runEval", () => {
  it("scores every question with the given retriever and K", async () => {
    const retriever = vi.fn(stubRetriever);
    const run = await runEval("stub", retriever, "user-1", QUESTIONS, 5);

    expect(retriever.mock.calls).toEqual([
      ["user-1", "What is the price?", 5],
      ["user-1", "How long is the warranty?", 5],
    ]);
    expect(run.strategyName).toBe("stub");
    expect(run.k).toBe(5);
    expect(run.perQuestion.map((r) => [r.questionId, r.hit, r.rank])).toEqual([
      ["q-price", true, 2],
      ["q-warranty", false, null],
    ]);
    expect(run.metrics.n).toBe(2);
    expect(run.metrics.hitAtK).toBeCloseTo(0.5);
    expect(run.metrics.mrr).toBeCloseTo(0.25);
    expect(run.metrics.meanTopSimilarity).toBeCloseTo(0.6);
  });
});

describe("comparisonMarkdown", () => {
  it("returns an empty string when there are no runs", () => {
    expect(comparisonMarkdown([])).toBe("");
  });

  it("renders the summary and the per-question ranks", async () => {
    const a = await runEval("stub-a", stubRetriever, "user-1", QUESTIONS, 5);
    const b = await runEval("stub-b", async () => [], "user-1", QUESTIONS, 5);
    const md = comparisonMarkdown([a, b]);
    const lines = md.split("\n");

    expect(lines[0]).toBe("# Retrieval eval (K=5)");
    expect(lines).toContain("| Strategy | n | hit@K | MRR | mean top-1 sim |");
    expect(lines).toContain("| stub-a | 2 | 0.500 | 0.250 | 0.600 |");
    expect(lines).toContain("| stub-b | 2 | 0.000 | 0.000 | 0.000 |");
    expect(lines).toContain("| Question ID | Question | stub-a: rank | stub-b: rank |");
    expect(lines).toContain("| q-price | What is the price? | #2 | miss |");
    expect(lines).toContain("| q-warranty | How long is the warranty? | miss | miss |");
  });
});
