import { NextResponse } from "next/server";
import {
  deleteDocument,
  getDocumentRow,
  isValidDocumentId,
  toDocumentInfo,
} from "@/lib/documents";
import { deleteFile } from "@/lib/storage";

function errorResponse(status: number, message: string) {
  return NextResponse.json({ error: message }, { status });
}

/** GET /api/documents/:id — metadata of one document. */
export async function GET(
  _request: Request,
  ctx: RouteContext<"/api/documents/[id]">
) {
  const { id } = await ctx.params;
  if (!isValidDocumentId(id)) return errorResponse(400, "Invalid document id");

  const row = getDocumentRow(id);
  if (!row) return errorResponse(404, "Document not found");

  return NextResponse.json({ document: toDocumentInfo(row) });
}

/** DELETE /api/documents/:id — remove a document and its file. */
export async function DELETE(
  _request: Request,
  ctx: RouteContext<"/api/documents/[id]">
) {
  const { id } = await ctx.params;
  if (!isValidDocumentId(id)) return errorResponse(400, "Invalid document id");

  const row = getDocumentRow(id);
  if (!row) return errorResponse(404, "Document not found");

  deleteDocument(id);
  await deleteFile(row.storedName);
  return new NextResponse(null, { status: 204 });
}
