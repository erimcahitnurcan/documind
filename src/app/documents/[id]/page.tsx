import Link from "next/link";
import { Suspense } from "react";
import { DocumentSummary } from "@/components/DocumentSummary";
import { PdfViewer } from "@/components/PdfViewer";

export default function DocumentPage({ params }: PageProps<"/documents/[id]">) {
  return (
    <main className="mx-auto max-w-4xl space-y-6 p-8">
      <Link href="/" className="text-sm text-blue-600 hover:underline">
        ← Back to library
      </Link>
      {/* params are only known at request time, so they are read inside Suspense. */}
      <Suspense fallback={<p className="text-sm text-gray-500">Loading…</p>}>
        {params.then(({ id }) => (
          <div className="space-y-6">
            <DocumentSummary id={id} />
            <PdfViewer id={id} />
          </div>
        ))}
      </Suspense>
    </main>
  );
}
