import { notFound } from "next/navigation";
import { ApiError, apiGet } from "~/lib/api";
import { accessToken } from "~/lib/auth";
import type { DesignationOptions } from "~/lib/giving";
import { isKind, type OfflineRecord } from "~/lib/offline";

/** Everything the edit pages for donors and Finance need. */
export async function loadForEdit(scope: "offline" | "review", kind: string, id: string) {
  if (!isKind(kind)) notFound();
  const token = await accessToken();
  try {
    const [record, options] = await Promise.all([
      apiGet<OfflineRecord>(`/api/v1/donations/${scope}/${kind}/${encodeURIComponent(id)}/`, token),
      apiGet<DesignationOptions>("/api/v1/donations/options/", token),
    ]);
    return { record, options };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
}
