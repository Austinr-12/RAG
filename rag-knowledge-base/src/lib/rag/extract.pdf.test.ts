import { describe, expect, it } from "vitest";
import { extractText } from "./extract";

// Why: the PDF branch needs a real PDF. Building one here (the same way
// scripts/test-extract.ts does) keeps the test self-contained: scripts/fixtures/
// is gitignored, so a file on disk would not exist on a fresh clone or in CI.

// A minimal but spec-valid PDF with one page per message. xref byte offsets
// are computed, never hand-typed, because pdfjs is strict about the xref
// table. latin1 throughout keeps string length equal to byte length.
function buildPdf(messages: string[]): Buffer {
  // Object numbers: 1 catalog, 2 page tree, 3 font, then a page object and
  // its content stream for every message.
  const pageObj = (i: number) => 4 + 2 * i;
  const objects = [
    `<< /Type /Catalog /Pages 2 0 R >>`,
    `<< /Type /Pages /Kids [${messages.map((_, i) => `${pageObj(i)} 0 R`).join(" ")}] ` +
      `/Count ${messages.length} >>`,
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>`,
  ];
  messages.forEach((message, i) => {
    const text = message
      .replace(/\\/g, "\\\\")
      .replace(/\(/g, "\\(")
      .replace(/\)/g, "\\)");
    const stream = `BT /F1 12 Tf 72 700 Td (${text}) Tj ET\n`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ` +
        `/Contents ${pageObj(i) + 1} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
      `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}endstream`,
    );
  });

  let body = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const offsets: number[] = [];
  objects.forEach((obj, i) => {
    offsets.push(Buffer.byteLength(body, "latin1"));
    body += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });

  const xrefOffset = Buffer.byteLength(body, "latin1");
  const size = objects.length + 1;
  let xref = `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (const off of offsets) xref += `${String(off).padStart(10, "0")} 00000 n \n`;

  const trailer =
    `trailer\n<< /Size ${size} /Root 1 0 R >>\n` + `startxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(body + xref + trailer, "latin1");
}

const PAGE_ONE = "First page of the handbook (warranty terms).";
const PAGE_TWO = "Second page of the handbook, about returns.";

describe("extractText (PDF)", () => {
  it("returns the text of every page, in order", async () => {
    const text = await extractText(buildPdf([PAGE_ONE, PAGE_TWO]), "application/pdf");
    const first = text.indexOf(PAGE_ONE);
    const second = text.indexOf(PAGE_TWO);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(second).toBeGreaterThan(first);
  });

  it("leaves no pdf-parse page marker lines in the text", async () => {
    // pdf-parse's default joiner appends "-- 1 of 2 --" after each page. It is
    // not document text and must not be embedded, indexed or quoted.
    const text = await extractText(buildPdf([PAGE_ONE, PAGE_TWO]), "application/pdf");
    expect(text).not.toMatch(/-- \d+ of \d+ --/);
    expect(text).not.toMatch(/\bof 2\b/);
  });

  it("still separates pages with a line break", async () => {
    const text = await extractText(buildPdf([PAGE_ONE, PAGE_TWO]), "application/pdf");
    const between = text.slice(
      text.indexOf(PAGE_ONE) + PAGE_ONE.length,
      text.indexOf(PAGE_TWO),
    );
    expect(between).toMatch(/^\s*\n\s*$/);
  });
});
