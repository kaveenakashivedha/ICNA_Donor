import { download } from "~/lib/download";

/** The proof of an offline gift. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  return download(`/api/v1/donations/proof/${encodeURIComponent((await params).id)}/`);
}
