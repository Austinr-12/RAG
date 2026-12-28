// One-off debug: run both strategies for a single question and dump the top
// chunks so we can see WHY a miss happened.
//
// Usage:
//   npx tsx --env-file=.env scripts/debug-retrieve.ts "What is AuroraCare+"
//
// Searches the only user in the DB (same fallback as the eval scripts — see
// scripts/lib/resolveUser.ts); refuses to guess when there are several.

import { prisma } from "@/lib/prisma";
import { retrieve } from "@/lib/rag/retrieve";
import { hybridRetrieve } from "@/lib/rag/hybrid";
import { RETRIEVE_DEFAULT_K } from "@/lib/rag/retrievalConfig";
import { resolveUserId } from "./lib/resolveUser";

async function main() {
  const query = process.argv.slice(2).join(" ");
  if (!query) {
    console.error("Usage: tsx scripts/debug-retrieve.ts <question>");
    process.exitCode = 1;
    return;
  }

  // resolveUserId prints which user it picked, or why it could not pick one.
  const userId = await resolveUserId({});
  if (!userId) {
    console.error("Expected exactly one user in DB for this debug script");
    process.exitCode = 1;
    return;
  }

  console.log(`Query: "${query}"\n`);

  const k = RETRIEVE_DEFAULT_K;
  const [dense, hybrid] = await Promise.all([
    retrieve(userId, query, { k }),
    hybridRetrieve(userId, query, { k }),
  ]);

  for (const [name, results] of [
    ["dense-only", dense],
    ["hybrid-rrf", hybrid],
  ] as const) {
    console.log(`=== ${name} ===`);
    results.forEach((r, i) => {
      const preview = r.content.replace(/\s+/g, " ").slice(0, 160);
      console.log(
        `  #${i + 1} sim=${r.similarity.toFixed(3)} idx=${r.index} — ${preview}`,
      );
    });
    console.log();
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  // Why: the pg pool keeps the event loop alive; release it so the script
  // exits as soon as the work is done.
  .finally(() => prisma.$disconnect());
