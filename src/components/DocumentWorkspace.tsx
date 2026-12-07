"use client";

import { useCallback, useRef, useState } from "react";
import { DocumentChat } from "@/components/DocumentChat";
import { DocumentSummary } from "@/components/DocumentSummary";
import { PdfViewer } from "@/components/PdfViewer";

/**
 * Document page layout: the PDF on one side, summary and chat on the other.
 * Owns the current page so a citation click in the chat can open that page.
 */
export function DocumentWorkspace({ id }: { id: string }) {
  const [pageNumber, setPageNumber] = useState(1);
  const viewerRef = useRef<HTMLDivElement>(null);

  const showPage = useCallback((page: number) => {
    setPageNumber(page);
    // On narrow screens the viewer is above the chat: bring it into view.
    viewerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  return (
    <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
      <div ref={viewerRef} className="min-w-0 lg:sticky lg:top-4">
        <PdfViewer id={id} pageNumber={pageNumber} onPageChange={setPageNumber} />
      </div>
      <div className="min-w-0 space-y-6">
        <DocumentSummary id={id} />
        <DocumentChat id={id} onCitationClick={showPage} />
      </div>
    </div>
  );
}
