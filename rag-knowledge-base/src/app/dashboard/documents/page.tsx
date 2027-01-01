import { auth } from "@clerk/nextjs/server";
import { DocumentsPanel } from "@/components/documents/DocumentsPanel";

export default async function DocumentsPage() {
  // Auth is checked here, next to the page, and not by path matching in
  // proxy.ts: a layout is not re-rendered on client-side navigation, and a
  // path pattern can drift from how Next.js routes a request.
  await auth.protect();
  return (
    <div className="mx-auto w-full max-w-3xl px-6 py-12">
      <header className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight">Documents</h1>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
          Upload PDFs, text, or markdown. Each file is chunked and embedded for
          retrieval.
        </p>
      </header>
      <DocumentsPanel />
    </div>
  );
}
