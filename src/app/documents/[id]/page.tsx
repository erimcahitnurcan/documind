import Link from "next/link";
import { Suspense } from "react";
import { DocumentWorkspace } from "@/components/DocumentWorkspace";

export default function DocumentPage({ params }: PageProps<"/documents/[id]">) {
  return (
    <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-8">
      <Link href="/" className="text-sm text-blue-600 hover:underline">
        ← Back to library
      </Link>
      {/* params are only known at request time, so they are read inside Suspense. */}
      <Suspense fallback={<p className="text-sm text-gray-500">Loading…</p>}>
        {params.then(({ id }) => (
          <DocumentWorkspace id={id} />
        ))}
      </Suspense>
    </main>
  );
}
