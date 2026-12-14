import { redirect } from "next/navigation";
import { fetchFile } from "~/lib/api";
import { accessToken } from "~/lib/auth";

/** Downloads the proof of an offline gift. Django decides who may have it. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const token = await accessToken();
  if (!token) redirect("/sign-in");
  const file = await fetchFile(`/api/v1/donations/proof/${encodeURIComponent((await params).id)}/`, token);
  if (!file.ok) return new Response("This file could not be found.", { status: file.status });

  const headers = new Headers({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
  for (const name of ["Content-Type", "Content-Disposition", "Content-Length"]) {
    const value = file.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(file.body, { headers });
}
