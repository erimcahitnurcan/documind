import { NextResponse } from "next/server";
import { z } from "zod";
import { deleteDocument, getDocumentRow } from "@/lib/documents";
import { deleteFile } from "@/lib/storage";

const idSchema = z.uuid();

/** DELETE /api/documents/:id — remove a document and its file. */
export async function DELETE(
  _request: Request,
  ctx: RouteContext<"/api/documents/[id]">
) {
  const { id } = await ctx.params;
  if (!idSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid document id" }, { status: 400 });
  }

  const row = getDocumentRow(id);
  if (!row) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }

  deleteDocument(id);
  await deleteFile(row.storedName);
  return new NextResponse(null, { status: 204 });
}
