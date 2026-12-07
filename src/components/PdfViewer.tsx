"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";

type DocumentInfo = {
  id: string;
  originalName: string;
  pageCount: number | null;
};

/**
 * Renders one page of a stored PDF at a time with pdf.js.
 * Only a canvas is drawn (no annotation/link layer), so links or scripts
 * inside the PDF cannot be triggered from the preview.
 *
 * The current page is controlled by the parent, so other components (like
 * chat citations) can jump to a page.
 */
export function PdfViewer({
  id,
  pageNumber,
  onPageChange,
}: {
  id: string;
  pageNumber: number;
  onPageChange: (page: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [info, setInfo] = useState<DocumentInfo | null>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Load metadata and the PDF itself.
  useEffect(() => {
    let cancelled = false;
    let loadingTask: PDFDocumentLoadingTask | null = null;

    async function load() {
      const response = await fetch(`/api/documents/${id}`);
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error ?? `Request failed (${response.status})`);
      }
      const { document } = (await response.json()) as { document: DocumentInfo };
      if (cancelled) return;
      setInfo(document);

      // Imported here so pdf.js only ever runs in the browser.
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        "pdfjs-dist/build/pdf.worker.min.mjs",
        import.meta.url
      ).toString();

      loadingTask = pdfjs.getDocument({ url: `/api/documents/${id}/file` });
      const loaded = await loadingTask.promise;
      if (!cancelled) setPdf(loaded);
    }

    load().catch((e: Error) => {
      if (!cancelled) setError(e.message);
    });

    return () => {
      cancelled = true;
      // Frees the worker and memory used by this document.
      void loadingTask?.destroy();
    };
  }, [id]);

  // Draw the current page whenever the document or page number changes.
  useEffect(() => {
    if (!pdf || !canvasRef.current || pageNumber < 1 || pageNumber > pdf.numPages) return;
    const canvas = canvasRef.current;
    let renderTask: ReturnType<Awaited<ReturnType<PDFDocumentProxy["getPage"]>>["render"]> | null = null;
    let cancelled = false;

    pdf.getPage(pageNumber).then((page) => {
      if (cancelled) return;
      // Render at device resolution so text stays sharp on HiDPI screens.
      const outputScale = window.devicePixelRatio || 1;
      const viewport = page.getViewport({ scale: 1.5 });
      canvas.width = Math.floor(viewport.width * outputScale);
      canvas.height = Math.floor(viewport.height * outputScale);
      canvas.style.width = `${Math.floor(viewport.width)}px`;

      renderTask = page.render({
        canvas,
        viewport,
        transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined,
      });
      renderTask.promise.catch((e: Error) => {
        // Cancelling an outdated render is expected when paging quickly.
        if (e.name !== "RenderingCancelledException") setError(e.message);
      });
    });

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdf, pageNumber]);

  const pageCount = pdf?.numPages ?? info?.pageCount ?? 0;

  // Keep the requested page inside the document.
  useEffect(() => {
    if (pdf && (pageNumber < 1 || pageNumber > pdf.numPages)) {
      onPageChange(Math.min(Math.max(1, pageNumber), pdf.numPages));
    }
  }, [pdf, pageNumber, onPageChange]);

  if (error) {
    return (
      <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-700">
        {error}
      </p>
    );
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="truncate text-xl font-semibold">{info?.originalName ?? "Loading…"}</h2>
        <div className="flex items-center gap-3 text-sm">
          <button
            onClick={() => onPageChange(pageNumber - 1)}
            disabled={!pdf || pageNumber <= 1}
            className="rounded-md border px-3 py-1 disabled:opacity-40"
          >
            ‹ Previous
          </button>
          <span aria-live="polite">
            Page {pageNumber} / {pageCount || "…"}
          </span>
          <button
            onClick={() => onPageChange(pageNumber + 1)}
            disabled={!pdf || pageNumber >= pageCount}
            className="rounded-md border px-3 py-1 disabled:opacity-40"
          >
            Next ›
          </button>
        </div>
      </div>

      <div className="overflow-auto rounded-lg border bg-gray-100 p-4">
        {!pdf && <p className="text-sm text-gray-500">Loading PDF…</p>}
        <canvas
          ref={canvasRef}
          className={`mx-auto max-w-full bg-white shadow ${pdf ? "" : "hidden"}`}
        />
      </div>
    </section>
  );
}
