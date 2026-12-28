import { describe, expect, it } from "vitest";
import {
  SUPPORTED_MIME_TYPES,
  extractText,
  inferMimeType,
  isSupportedMimeType,
} from "./extract";

// Why: the upload route and the corpus export script both classify files with
// these helpers, so the extension fallback and the supported list are pinned
// here. The PDF branch needs a real PDF: extract.pdf.test.ts builds one in
// memory and covers it, and scripts/test-extract.ts is the manual smoke check.
describe("inferMimeType", () => {
  it.each([
    ["handbook.pdf", "application/pdf"],
    ["HANDBOOK.PDF", "application/pdf"],
    ["notes.md", "text/markdown"],
    ["notes.markdown", "text/markdown"],
    ["Readme.MD", "text/markdown"],
    ["faq.txt", "text/plain"],
    ["archive.tar.txt", "text/plain"],
  ])("maps %s to %s", (filename, mime) => {
    expect(inferMimeType(filename)).toBe(mime);
  });

  it.each(["report.docx", "image.png", "no-extension", "pdf", ""])(
    "falls back to octet-stream for %j",
    (filename) => {
      expect(inferMimeType(filename)).toBe("application/octet-stream");
    },
  );
});

describe("isSupportedMimeType", () => {
  it("accepts exactly the supported list", () => {
    for (const mime of SUPPORTED_MIME_TYPES) {
      expect(isSupportedMimeType(mime)).toBe(true);
    }
  });

  it.each(["application/octet-stream", "text/html", "image/png", "", "TEXT/PLAIN"])(
    "rejects %j",
    (mime) => {
      expect(isSupportedMimeType(mime)).toBe(false);
    },
  );

  it("agrees with inferMimeType for every supported extension", () => {
    for (const name of ["a.pdf", "a.md", "a.markdown", "a.txt"]) {
      expect(isSupportedMimeType(inferMimeType(name))).toBe(true);
    }
    expect(isSupportedMimeType(inferMimeType("a.docx"))).toBe(false);
  });
});

describe("extractText", () => {
  it.each(["text/plain", "text/markdown"])(
    "returns %s content as UTF-8, unchanged",
    async (mime) => {
      const text = "# Título\n\nPrice: $2,899 — “quoted” ✓\n";
      await expect(extractText(Buffer.from(text, "utf8"), mime)).resolves.toBe(text);
    },
  );

  it("rejects an unsupported mime type", async () => {
    await expect(
      extractText(Buffer.from("x"), "application/octet-stream"),
    ).rejects.toThrow("Unsupported mime type: application/octet-stream");
  });
});
