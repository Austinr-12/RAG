import { describe, expect, it } from "vitest";
import { carriesFiles, pickDroppedFile, validateFile, MAX_UPLOAD_BYTES } from "./dropFile";

const f = (name: string, size = 100) => ({ name, size }) as File;

describe("carriesFiles", () => {
  it("is true only when the drag lists Files", () => {
    expect(carriesFiles(["Files"])).toBe(true);
    expect(carriesFiles(["text/plain", "Files"])).toBe(true);
    expect(carriesFiles(["text/uri-list", "text/plain"])).toBe(false);
    expect(carriesFiles([])).toBe(false);
    expect(carriesFiles(null)).toBe(false);
  });
});

describe("validateFile", () => {
  it("accepts the supported extensions in any case", () => {
    for (const name of ["a.pdf", "a.txt", "a.md", "a.markdown", "A.PDF", "notes.v2.MD"]) {
      expect(validateFile(f(name))).toBeNull();
    }
  });
  it("refuses other types, empty files and oversized files", () => {
    expect(validateFile(f("a.docx"))).toMatch(/not a PDF/);
    expect(validateFile(f("README"))).toMatch(/not a PDF/);
    expect(validateFile(f("a.md", 0))).toMatch(/empty/);
    expect(validateFile(f("a.pdf", MAX_UPLOAD_BYTES + 1))).toMatch(/10MB/);
    expect(validateFile(f("a.pdf", MAX_UPLOAD_BYTES))).toBeNull();
  });
});

describe("pickDroppedFile", () => {
  it("returns the file for a normal single-file drop", () => {
    const file = f("handbook.md");
    expect(pickDroppedFile({ types: ["Files"], files: [file] })).toEqual({ file });
  });
  it("explains a drag that carries no file (a link, text, or an editor's file list)", () => {
    const out = pickDroppedFile({ types: ["text/uri-list"], files: [] });
    expect(out).toHaveProperty("error");
    expect((out as { error: string }).error).toMatch(/did not contain a file/);
  });
  it("refuses a folder", () => {
    const out = pickDroppedFile({
      types: ["Files"],
      files: [f("docs", 0)],
      items: [{ kind: "file", webkitGetAsEntry: () => ({ isDirectory: true }) }],
    });
    expect(out).toEqual({ error: "That is a folder. Drop a single file instead." });
  });
  it("takes the first of several files and says so", () => {
    const a = f("a.md");
    const out = pickDroppedFile({ types: ["Files"], files: [a, f("b.md")] });
    expect(out).toEqual({ file: a, note: 'Uploading "a.md" only: one file at a time.' });
  });
  it("refuses an unsupported file before any upload", () => {
    expect(pickDroppedFile({ types: ["Files"], files: [f("photo.png")] })).toHaveProperty("error");
  });
  it("works when the browser gives no items list or no entry API", () => {
    const file = f("a.txt");
    expect(pickDroppedFile({ types: ["Files"], files: [file], items: [{ kind: "file" }] })).toEqual({ file });
  });
});
