"use server";

import { revalidatePath } from "next/cache";
import { ApiError, apiPatch, apiPost } from "~/lib/api";
import { ADMIN, accessToken, requireStaff } from "~/lib/auth";
import type { PreferenceList } from "~/lib/giving";

export type PreferenceChange =
  | { do: "add"; field: PreferenceList["field"]; name: string }
  | { do: "rename"; id: string; name: string }
  | { do: "show"; id: string; show: boolean }
  | { do: "move"; id: string; direction: "up" | "down" };

/** Returns what went wrong, if anything. */
export async function changePreferenceAction(change: PreferenceChange): Promise<{ error?: string }> {
  await requireStaff(ADMIN);
  const token = await accessToken();
  const path = "/api/v1/donations/preferences/";
  try {
    if (change.do === "add") await apiPost(path, { field: change.field, name: change.name }, token);
    else {
      const one = `${path}${encodeURIComponent(change.id)}/`;
      if (change.do === "rename") await apiPatch(one, { name: change.name }, token);
      if (change.do === "show") await apiPatch(one, { is_active: change.show }, token);
      if (change.do === "move") await apiPost(`${one}move/`, { direction: change.direction }, token);
    }
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return { error: error.message };
  }
  revalidatePath("/staff/preferences");
  return {};
}
