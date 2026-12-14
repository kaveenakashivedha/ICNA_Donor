import { redirect } from "next/navigation";
import { fetchFile } from "~/lib/api";
import { accessToken } from "~/lib/auth";

/** Passes a private file on to the browser. Django decides who may have it. */
export async function download(path: string) {
  const token = await accessToken();
  if (!token) redirect("/sign-in");
  const file = await fetchFile(path, token);
  if (!file.ok) return new Response("This file could not be found.", { status: file.status });

  const headers = new Headers({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
  for (const name of ["Content-Type", "Content-Disposition", "Content-Length"]) {
    const value = file.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(file.body, { headers });
}
