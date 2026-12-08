import { NextResponse, after, connection } from "next/server";
import { randomUUID } from "node:crypto";
import { getEnv } from "@/lib/env";
import { createDocument, listDocuments } from "@/lib/documents";
import { deleteFile, saveFile } from "@/lib/storage";
import { parsePdf, type ParsedPdf } from "@/lib/pdf";
import { indexDocument } from "@/lib/semantic-index";
import { isPdf, sanitizeFileName } from "@/lib/upload";

// Extra room for multipart boundaries and headers around the file itself.
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;

function errorResponse(status: number, message: string) {
  return NextResponse.json({ error: message }, { status });
}

/** GET /api/documents — list uploaded documents (newest first). */
export async function GET() {
  await connection();
  return NextResponse.json({ documents: listDocuments() });
}

/** POST /api/documents — upload one PDF as multipart/form-data (field "file"). */
export async function POST(request: Request) {
  const maxMb = getEnv().MAX_UPLOAD_MB;
  const maxBytes = maxMb * 1024 * 1024;

  // Reject obviously oversized requests before reading the body.
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > maxBytes + MULTIPART_OVERHEAD_BYTES) {
    return errorResponse(413, `File is too large (max ${maxMb} MB)`);
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return errorResponse(400, "Expected multipart/form-data");
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return errorResponse(400, 'Missing "file" field');
  }
  if (file.size === 0) {
    return errorResponse(400, "File is empty");
  }
  if (file.size > maxBytes) {
    return errorResponse(413, `File is too large (max ${maxMb} MB)`);
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isPdf(bytes)) {
    return errorResponse(415, "Only PDF files are allowed");
  }

  // The signature check is cheap; parsing proves the file is a readable PDF
  // and extracts the page text once, at upload time.
  let parsed: ParsedPdf;
  try {
    parsed = await parsePdf(bytes);
  } catch {
    return errorResponse(422, "The PDF could not be read (corrupt or encrypted?)");
  }

  const id = randomUUID();
  const storedName = await saveFile(id, bytes);

  try {
    const document = createDocument({
      id,
      originalName: sanitizeFileName(file.name),
      storedName,
      sizeBytes: file.size,
      pageCount: parsed.pageCount,
      pages: parsed.pages,
    });
    // Build the semantic search index after the response is sent, so the
    // upload stays fast. Questions fall back to keyword search until it is done.
    after(() =>
      indexDocument(id, parsed.pages.map((text, i) => ({ pageNumber: i + 1, text }))).catch(
        (error: unknown) => console.error(`Indexing failed for document ${id}:`, error),
      ),
    );
    return NextResponse.json({ document }, { status: 201 });
  } catch (error) {
    // Keep disk and database consistent: remove the file if the insert failed.
    await deleteFile(storedName);
    throw error;
  }
}
