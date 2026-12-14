import { download } from "~/lib/download";

/** A tax receipt PDF. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  return download(`/api/v1/receipts/${encodeURIComponent((await params).id)}/file/`);
}
