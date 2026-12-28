export const CHUNK_SIZE = 1000;
export const CHUNK_OVERLAP = 200;

const SEPARATORS = ["\n\n", "\n", ". ", " ", ""] as const;

export interface ChunkOptions {
  chunkSize?: number;
  chunkOverlap?: number;
}

// A half-open [start, end) range of the ORIGINAL text.
type Span = readonly [start: number, end: number];

// Why: every chunk is a verbatim slice of the input. An earlier version split
// on a separator, threw the separator away and rejoined the pieces with one
// space, which deleted sentence-ending periods, flattened paragraphs, lists
// and table rows into one line, and let the overlap start mid-word. Those
// chunks are what gets embedded, full-text indexed and quoted in citations,
// so the text has to survive intact. Working in offsets instead of strings
// makes that structural: nothing can be lost because nothing is rebuilt.
export function chunkText(text: string, opts: ChunkOptions = {}): string[] {
  const chunkSize = opts.chunkSize ?? CHUNK_SIZE;
  const chunkOverlap = opts.chunkOverlap ?? CHUNK_OVERLAP;
  if (chunkOverlap >= chunkSize) {
    throw new Error(
      `chunkOverlap (${chunkOverlap}) must be less than chunkSize (${chunkSize})`,
    );
  }
  if (text.length === 0) return [];
  if (text.length <= chunkSize) return [text];

  const atoms: Span[] = [];
  splitRecursively(text, 0, text.length, 0, chunkSize, atoms);
  return mergeWithOverlap(text, atoms, chunkSize, chunkOverlap);
}

// Cuts [start, end) into consecutive spans of at most chunkSize characters,
// preferring the coarsest separator that works. Each separator stays attached
// to the end of the piece before it, so the spans tile the range exactly.
function splitRecursively(
  text: string,
  start: number,
  end: number,
  level: number,
  chunkSize: number,
  out: Span[],
): void {
  if (end <= start) return;
  if (end - start <= chunkSize) {
    out.push([start, end]);
    return;
  }

  const separator = SEPARATORS[level];

  if (separator === "") {
    for (let i = start; i < end; i += chunkSize) {
      out.push([i, Math.min(i + chunkSize, end)]);
    }
    return;
  }

  // Why: search inside this range only. Searching the whole text from
  // pieceStart rescans to the end of the document for every piece that lacks
  // the separator, which is quadratic on a large file with few newlines.
  // Spans are appended to one shared array (never spread as call arguments),
  // so a file with hundreds of thousands of short lines cannot overflow the
  // call stack.
  const range = text.slice(start, end);
  let pieceStart = start;
  while (pieceStart < end) {
    const hit = range.indexOf(separator, pieceStart - start);
    const pieceEnd = hit === -1 ? end : start + hit + separator.length;
    if (pieceEnd - pieceStart <= chunkSize) {
      out.push([pieceStart, pieceEnd]);
    } else {
      splitRecursively(text, pieceStart, pieceEnd, level + 1, chunkSize, out);
    }
    pieceStart = pieceEnd;
  }
}

function isSpace(text: string, i: number): boolean {
  return /\s/.test(text[i]);
}

// Where the next chunk starts so that it repeats the tail of the previous one.
// `lo` is the earliest allowed start: at most chunkOverlap characters back,
// and late enough that the next piece still fits under the cap.
function overlapStart(text: string, lo: number, end: number): number {
  // Why: snap forward to the start of a word, so the repeated tail never
  // opens with the back half of a word ("ation of the ...").
  for (let p = Math.max(lo, 1); p < end; p++) {
    if (isSpace(text, p - 1) && !isSpace(text, p)) return p;
  }
  // No word start in the window. If the window has no whitespace at all the
  // text is unbroken (a long token, or a script written without spaces) and
  // there is no boundary to respect, so keep the plain character overlap.
  // Otherwise the window only ends in whitespace: no overlap.
  for (let p = Math.max(lo - 1, 0); p < end; p++) {
    if (isSpace(text, p)) return end;
  }
  return lo;
}

// The stored chunk for [start, end): the slice without surrounding blank
// space. Leading indentation is kept when the chunk begins on a line start
// (code blocks, nested lists); a chunk that begins mid-line starts at its
// first word.
function sliceChunk(text: string, start: number, end: number): string {
  let first = start;
  while (first < end && isSpace(text, first)) first++;
  if (first === end) return "";
  // Everything in [start, first) is whitespace, so the walk back is short.
  let from = first;
  for (let p = first - 1; p >= start; p--) {
    if (text[p] === "\n") {
      from = p + 1;
      break;
    }
  }
  return text.slice(from, end).trimEnd();
}

function mergeWithOverlap(
  text: string,
  atoms: Span[],
  chunkSize: number,
  chunkOverlap: number,
): string[] {
  const chunks: string[] = [];
  let start = atoms[0][0];
  let end = start;
  // End of the text already covered by an emitted chunk.
  let covered = start;

  // First non-blank offset of the last emitted chunk, or -1 if none pending.
  let lastFirst = -1;
  let coveredBefore = start;

  const emit = () => {
    lastFirst = -1;
    // Why: a chunk made only of the overlap tail plus whitespace would be a
    // pure duplicate of the previous chunk's ending.
    if (text.slice(Math.max(start, covered), end).trim().length === 0) return;
    chunks.push(sliceChunk(text, start, end));
    let first = start;
    while (first < end && isSpace(text, first)) first++;
    lastFirst = first;
    coveredBefore = covered;
    covered = end;
  };

  for (const [, atomEnd] of atoms) {
    if (atomEnd - start <= chunkSize) {
      end = atomEnd;
      continue;
    }
    emit();
    // Atoms are at most chunkSize long, so `lo` never passes `end`, and it is
    // always past the old `start` (the atom did not fit), so chunks advance.
    const lo = Math.max(end - chunkOverlap, atomEnd - chunkSize);
    start = lo >= end ? end : overlapStart(text, lo, end);
    // Why: a short chunk that sat after leading blank space can fall entirely
    // inside the next chunk's overlap. It would then be a prefix of that
    // chunk, so drop it and let the next one carry the text.
    if (lastFirst !== -1 && start <= lastFirst) {
      chunks.pop();
      covered = coveredBefore;
    }
    end = atomEnd;
  }
  emit();
  return chunks;
}
