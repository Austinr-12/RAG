import { describe, expect, it } from "vitest";
import { chunkText, CHUNK_OVERLAP, CHUNK_SIZE } from "./chunking";

describe("chunkText", () => {
  it("returns [] for empty input", () => {
    expect(chunkText("")).toEqual([]);
  });

  it("returns a single chunk for short input", () => {
    expect(chunkText("hello world")).toEqual(["hello world"]);
  });

  it("never produces a chunk longer than chunkSize", () => {
    const paragraphs = Array.from(
      { length: 30 },
      (_, i) => `Paragraph ${i} with some sentences. More words follow here to pad it out.`,
    ).join("\n\n");
    for (const chunk of chunkText(paragraphs, { chunkSize: 80, chunkOverlap: 20 })) {
      expect(chunk.length).toBeLessThanOrEqual(80);
    }
  });

  it("splits unbroken text (no separators) by hard slicing", () => {
    const solid = "x".repeat(2500);
    const chunks = chunkText(solid, { chunkSize: 1000, chunkOverlap: 0 });
    expect(chunks.length).toBeGreaterThanOrEqual(3);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(1000);
  });

  it("preserves every word of the input across chunks", () => {
    const words = Array.from({ length: 200 }, (_, i) => `word${i}`);
    const text = words.join(" ");
    const joined = chunkText(text, { chunkSize: 120, chunkOverlap: 30 }).join(" ");
    for (const w of words) expect(joined).toContain(w);
  });

  it("carries overlap from the previous chunk into the next", () => {
    const text = Array.from({ length: 40 }, (_, i) => `tok${i}`).join(" ");
    const chunks = chunkText(text, { chunkSize: 60, chunkOverlap: 20 });
    expect(chunks.length).toBeGreaterThan(1);
    // The second chunk starts with the tail of the first (the overlap window).
    const tail = chunks[0].slice(-10);
    expect(chunks[1]).toContain(tail.trim().split(" ").pop() ?? "");
  });

  // The tests below pin "every chunk is a verbatim slice of the input". They
  // all fail on the earlier chunker, which rejoined split pieces with a single
  // space and so dropped the separator it had split on.
  const sentences = (n: number) =>
    Array.from(
      { length: n },
      (_, i) => `Sentence number ${i} explains one small fact about the device.`,
    );

  it("keeps sentence-ending periods in a single paragraph over the cap", () => {
    const text = sentences(60).join(" ");
    expect(text.length).toBeGreaterThan(CHUNK_SIZE);
    const chunks = chunkText(text);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(text).toContain(chunk);
      expect(chunk.endsWith(".")).toBe(true);
      // No sentence runs into the next one without its period.
      expect(chunk).not.toMatch(/device Sentence/);
    }
  });

  it("keeps newlines and markdown structure", () => {
    const section = (i: number) =>
      [
        `## Section ${i}`,
        "",
        `Intro line for section ${i}.`,
        "",
        `- first item of ${i}`,
        `- second item of ${i}`,
        "",
        "| name | value |",
        "|---|---|",
        `| row${i} | ${i * 10} |`,
        "",
        "```",
        "if (ok) {",
        "    indented();",
        "}",
        "```",
      ].join("\n");
    const text = Array.from({ length: 30 }, (_, i) => section(i)).join("\n\n");
    const chunks = chunkText(text);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(text).toContain(chunk);
    const all = chunks.join("\n");
    expect(all).toContain("## Section 7\n\nIntro line for section 7.\n\n- first item of 7\n- second item of 7");
    expect(all).toContain("| name | value |\n|---|---|\n| row7 | 70 |");
    expect(all).toContain("if (ok) {\n    indented();\n}");
  });

  it("starts the overlap on a word boundary", () => {
    const text = sentences(80).join(" ");
    const chunks = chunkText(text);
    expect(chunks.length).toBeGreaterThan(2);
    let cursor = 0;
    let overlapped = 0;
    for (const [i, chunk] of chunks.entries()) {
      const at = text.indexOf(chunk, cursor);
      expect(at).toBeGreaterThanOrEqual(0);
      // The character before a chunk is whitespace: it never opens mid-word.
      if (at > 0) expect(text[at - 1]).toMatch(/\s/);
      expect(chunk).toMatch(/^\S/);
      if (i > 0) {
        const prevEnd = cursor - 1 + chunks[i - 1].length;
        if (at < prevEnd) {
          overlapped++;
          expect(prevEnd - at).toBeLessThanOrEqual(CHUNK_OVERLAP);
        }
      }
      cursor = at + 1;
    }
    expect(overlapped).toBe(chunks.length - 1);
  });

  it("never exceeds the default cap on mixed real-world shapes", () => {
    const text = [
      sentences(40).join(" "),
      sentences(25).join("\n"),
      "y".repeat(2300),
      Array.from({ length: 400 }, (_, i) => `w${i}`).join(" "),
      sentences(30).join("\n\n"),
    ].join("\n\n");
    const chunks = chunkText(text);
    expect(chunks.length).toBeGreaterThan(5);
    for (const chunk of chunks) {
      expect(chunk.length).toBeGreaterThan(0);
      expect(chunk.length).toBeLessThanOrEqual(CHUNK_SIZE);
    }
  });

  it("loses no content: chunks minus their overlap rebuild the input", () => {
    const text = [
      "# Handbook",
      sentences(45).join(" "),
      sentences(20).map((s) => `- ${s}`).join("\n"),
      sentences(35).join(" "),
    ].join("\n\n");
    for (const opts of [{}, { chunkSize: 300, chunkOverlap: 60 }, { chunkSize: 150, chunkOverlap: 0 }]) {
      const chunks = chunkText(text, opts);
      let covered = 0;
      let cursor = 0;
      for (const chunk of chunks) {
        const at = text.indexOf(chunk, cursor);
        expect(at).toBeGreaterThanOrEqual(0);
        // Anything skipped between two chunks is whitespace only.
        if (at > covered) expect(text.slice(covered, at).trim()).toBe("");
        covered = Math.max(covered, at + chunk.length);
        cursor = at + 1;
      }
      expect(text.slice(covered).trim()).toBe("");
    }
  });

  it("hard-slices text with no whitespace and keeps a plain character overlap", () => {
    const solid = Array.from({ length: 250 }, (_, i) => String(i).padStart(10, "0")).join("");
    const chunks = chunkText(solid);
    expect(chunks).toHaveLength(3);
    for (const chunk of chunks) {
      expect(solid).toContain(chunk);
      expect(chunk.length).toBeLessThanOrEqual(CHUNK_SIZE);
    }
    // Full-size slices leave no room for overlap; the shorter last one has
    // room, and with no word boundary to snap to it repeats raw characters.
    expect(chunks[0] + chunks[1]).toBe(solid.slice(0, 2000));
    expect(chunks[2]).toBe(solid.slice(2000 - CHUNK_OVERLAP));
  });

  it("throws when overlap >= chunkSize", () => {
    expect(() => chunkText("abc", { chunkSize: 10, chunkOverlap: 10 })).toThrow();
  });

  it("default constants are sane", () => {
    expect(CHUNK_OVERLAP).toBeLessThan(CHUNK_SIZE);
  });
  it("handles a huge file of short lines without overflowing the stack", () => {
    const chunks = chunkText("7\n".repeat(200_000));
    expect(chunks.length).toBeGreaterThan(300);
    expect(Math.max(...chunks.slice(0, 50).map((c) => c.length))).toBeLessThanOrEqual(CHUNK_SIZE);
  });

  it("stays fast on a large single-line document", () => {
    const sentence = "word ".repeat(180).trim() + ". ";
    const text = sentence.repeat(3000); // about 2.7 MB, no newline at all
    const t0 = performance.now();
    const chunks = chunkText(text);
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(chunks.length).toBeGreaterThan(2000);
  });

  it("does not emit a chunk that is only a prefix of the next one", () => {
    const text = "\n\n\n" + "alpha ".repeat(25).trim() + "\n\n" + "beta ".repeat(180).trim();
    const chunks = chunkText(text);
    for (let i = 0; i + 1 < chunks.length; i++) {
      expect(chunks[i + 1].startsWith(chunks[i])).toBe(false);
    }
    expect(chunks.join(" ")).toContain("alpha");
  });
});
