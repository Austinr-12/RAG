// scripts/test-extract.ts
// Smoke test for src/lib/rag/extract.ts — validates PDF + .txt text extraction
// end to end, the same parser ingest.ts uses for uploads.
//
// Run with (no network needed; requires npm install for pdf-parse):
//   node --experimental-strip-types scripts/test-extract.ts
//
// Optional — point it at your own files instead of the generated fixtures:
//   node --experimental-strip-types scripts/test-extract.ts path/to/a.pdf path/to/b.txt
//
// Imported via relative path on purpose: src/lib/rag/extract.ts has no `@/`
// aliases and no DB/OpenAI imports, so node's native TS stripping can load it.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { extractText } from "../src/lib/rag/extract.ts";

const here = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(here, "fixtures");
const generatedPdfPath = join(fixturesDir, "sample.pdf");

const SAMPLE_TXT = `Sample plain-text document.

This file exercises the text/plain branch of extractText(). It contains
multiple paragraphs and a short list so the chunker has something real to
split later:

- alpha — the first item
- beta  — the second item
- gamma — the third item

Retrieval-augmented generation depends on clean text extraction; if this
round-trips intact, the .txt path is sound.

End of sample.
`;

// Two pages, so the check below can prove that pdf-parse's page marker lines
// ("-- 1 of 2 --") are not left in the extracted text.
const SAMPLE_PDF_PAGES = [
  "Hello from the sample PDF. If you can read this line, pdf-parse extracted text correctly.",
  "Second page of the sample PDF. Page markers must not appear between pages.",
];

// Why: pdf-parse separates pages with a "-- N of M --" line unless told not
// to. That line is not document text and must never reach the chunker.
const PAGE_MARKER = /-- \d+ of \d+ --/;

// Build a minimal but spec-valid PDF with one page per message. xref byte
// offsets are computed (never hand-typed) so pdfjs — which is strict about the
// xref table — accepts it. latin1 throughout keeps string length == byte length.
function buildMinimalPdf(messages: string[]): Buffer {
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
      `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\n` +
        `stream\n${stream}endstream`,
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
    `trailer\n<< /Size ${size} /Root 1 0 R >>\n` +
    `startxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(body + xref + trailer, "latin1");
}

function mimeFor(path: string): string {
  const ext = extname(path).toLowerCase();
  if (ext === ".pdf") return "application/pdf";
  if (ext === ".md" || ext === ".markdown") return "text/markdown";
  return "text/plain";
}

async function ensureFixtures(): Promise<string[]> {
  if (!existsSync(fixturesDir)) await mkdir(fixturesDir, { recursive: true });
  const txtPath = join(fixturesDir, "sample.txt");
  const pdfPath = generatedPdfPath;
  if (!existsSync(txtPath)) await writeFile(txtPath, SAMPLE_TXT, "utf8");
  // Always rewritten: the folder is gitignored, and a one-page PDF left over
  // from an older version of this script could not show a page marker.
  await writeFile(pdfPath, buildMinimalPdf(SAMPLE_PDF_PAGES));
  return [pdfPath, txtPath];
}

let failures = 0;

async function runOne(path: string): Promise<void> {
  const buf = await readFile(path);
  const mime = mimeFor(path);
  console.log(`\n=== ${path}`);
  console.log(`    ${mime} · ${buf.length} bytes on disk`);
  let text: string;
  try {
    text = await extractText(buf, mime);
  } catch (err) {
    console.error(`❌ extractText threw: ${(err as Error).message}`);
    failures++;
    return;
  }
  const preview = text.trim().slice(0, 300).replace(/\s+/g, " ");
  console.log(`    extracted ${text.length} chars`);
  console.log(`    preview: "${preview}${text.length > 300 ? "…" : ""}"`);
  if (!text.trim()) {
    console.error("❌ extraction is empty");
    failures++;
    return;
  }
  // For the generated PDF we know exactly what the text should contain.
  if (mime === "application/pdf" && !text.includes("pdf-parse extracted")) {
    console.error("❌ PDF text missing expected marker phrase");
    failures++;
    return;
  }
  if (PAGE_MARKER.test(text)) {
    console.error('❌ extraction contains a pdf-parse page marker ("-- N of M --")');
    failures++;
    return;
  }
  // The generated PDF has two pages: both must be there, on separate lines.
  if (path === generatedPdfPath) {
    const [first, second] = SAMPLE_PDF_PAGES;
    const a = text.indexOf(first);
    const b = text.indexOf(second);
    if (a < 0 || b < a || !text.slice(a + first.length, b).includes("\n")) {
      console.error("❌ generated PDF: pages missing or not separated by a newline");
      failures++;
      return;
    }
  }
  console.log("✓ non-empty extraction, no page markers");
}

const args = process.argv.slice(2);
const targets = args.length > 0 ? args : await ensureFixtures();
for (const t of targets) await runOne(t);

console.log(
  `\n${failures === 0 ? "✓ all" : `❌ ${failures}`} extraction check(s) ` +
    `over ${targets.length} file(s)`,
);
if (failures > 0) process.exit(1);
