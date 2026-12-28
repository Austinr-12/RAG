import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  ingest,
  ChunkLimitExceededError,
  DocumentQuotaExceededError,
} from "@/lib/rag/ingest";
import { inferMimeType, isSupportedMimeType } from "@/lib/rag/extract";
import { requireUser, unauthenticated, tooMany } from "@/lib/api/guards";
import {
  BUCKETS,
  UPLOAD_LIMITS,
  checkRateLimit,
} from "@/lib/security/rateLimit";

// Why: pdf-parse pulls in pdfjs + canvas which are Node-only; being explicit
// prevents an accidental edge-runtime regression if a parent segment opts in.
export const runtime = "nodejs";
// Why: a max-size (500-chunk) upload is 5 embedding requests plus one large
// INSERT; allow headroom.
export const maxDuration = 60;

export async function POST(request: Request) {
  // Why: auth, the rate-limit checks and the quota count sit inside the try
  // too — a database or limiter failure there must produce the same logged,
  // JSON-shaped 500 the client expects, as GET/DELETE in ../route.ts do.
  try {
    const user = await requireUser();
    if (!user) return unauthenticated();

    const minuteCheck = await checkRateLimit(
      BUCKETS.uploadMinute,
      user.id,
      UPLOAD_LIMITS.perMinute,
      60_000,
    );
    if (!minuteCheck.ok) {
      return tooMany(minuteCheck.retryAfterSec, "Too many uploads. Slow down.");
    }
    const dayCheck = await checkRateLimit(
      BUCKETS.uploadDay,
      user.id,
      UPLOAD_LIMITS.perDay,
      24 * 60 * 60_000,
    );
    if (!dayCheck.ok) {
      return tooMany(dayCheck.retryAfterSec, "Daily upload limit reached.");
    }

    const docCount = await prisma.document.count({ where: { userId: user.id } });
    if (docCount >= UPLOAD_LIMITS.maxDocumentsPerUser) {
      return NextResponse.json(
        {
          error: `Document quota reached (${UPLOAD_LIMITS.maxDocumentsPerUser}). Delete some before uploading more.`,
        },
        { status: 409 },
      );
    }

    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No file provided" }, { status: 400 });
    }
    if (file.size === 0) {
      return NextResponse.json({ error: "File is empty" }, { status: 400 });
    }
    if (file.size > UPLOAD_LIMITS.maxBytes) {
      return NextResponse.json(
        { error: `File exceeds ${UPLOAD_LIMITS.maxBytes / (1024 * 1024)}MB limit` },
        { status: 413 },
      );
    }
    // Why: browser-reported file.type is sometimes empty (.md on Windows); fall back to extension.
    const mime = file.type || inferMimeType(file.name);
    if (!isSupportedMimeType(mime)) {
      return NextResponse.json(
        { error: "Only PDF, plain text, and markdown are supported" },
        { status: 415 },
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await ingest({
      buffer,
      filename: file.name,
      mimeType: mime,
      userId: user.id,
      // Why: re-checked inside the insert transaction — the count above is a
      // fast-path reject before embedding spend, but parallel uploads could
      // race past it.
      maxDocuments: UPLOAD_LIMITS.maxDocumentsPerUser,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof ChunkLimitExceededError) {
      return NextResponse.json({ error: err.message }, { status: 413 });
    }
    if (err instanceof DocumentQuotaExceededError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    // Why: raw err.message can leak SQL text, filesystem paths, or OpenAI billing
    // errors. Log details server-side, return a generic message to the client.
    console.error("[upload] failed", err);
    return NextResponse.json({ error: "Upload failed" }, { status: 500 });
  }
}
