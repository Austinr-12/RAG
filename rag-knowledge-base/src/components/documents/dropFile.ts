// Pure decisions for the upload zone, kept out of the component so they can be
// unit-tested without a browser: what a drag is carrying, which file to take
// from a drop, and whether a file is worth sending to the server.

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const UPLOAD_EXTENSIONS = [".pdf", ".txt", ".md", ".markdown"] as const;
export const UPLOAD_ACCEPT = `${UPLOAD_EXTENSIONS.join(",")},application/pdf,text/plain,text/markdown`;

type EntryLike = { isDirectory: boolean } | null;
type ItemLike = { kind: string; webkitGetAsEntry?: () => EntryLike };

/** The parts of a DataTransfer the drop zone reads. */
export type DropLike = {
  types: ArrayLike<string>;
  files: ArrayLike<File>;
  items?: ArrayLike<ItemLike>;
};

export type Picked = { file: File; note?: string } | { error: string };

/**
 * True when a drag carries at least one real file. Dragging a link, selected
 * text, or a file out of an editor's file tree (VS Code hands the browser a
 * path, not a file) carries none.
 */
export function carriesFiles(types: ArrayLike<string> | null | undefined): boolean {
  return types ? Array.from(types).includes("Files") : false;
}

/** Returns a user-facing reason to refuse the file, or null when it is fine. */
export function validateFile(file: { name: string; size: number }): string | null {
  const lower = file.name.toLowerCase();
  if (!UPLOAD_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    return `"${file.name}" is not a PDF, plain text or markdown file.`;
  }
  if (file.size === 0) return `"${file.name}" is empty.`;
  if (file.size > MAX_UPLOAD_BYTES) return "File exceeds 10MB limit";
  return null;
}

/**
 * Chooses the file to upload from a drop. Every way a drop can fail to yield
 * one returns a message, so the zone never does nothing without saying why.
 */
export function pickDroppedFile(dt: DropLike): Picked {
  const first = dt.items?.[0];
  if (first?.kind === "file" && first.webkitGetAsEntry?.()?.isDirectory) {
    return { error: "That is a folder. Drop a single file instead." };
  }
  const file = dt.files[0];
  if (!file) {
    return {
      error:
        "That drag did not contain a file. Drag it from File Explorer or the desktop (a file dragged out of an editor's file list does not count), or use Choose file.",
    };
  }
  const problem = validateFile(file);
  if (problem) return { error: problem };
  return dt.files.length > 1
    ? { file, note: `Uploading "${file.name}" only: one file at a time.` }
    : { file };
}
