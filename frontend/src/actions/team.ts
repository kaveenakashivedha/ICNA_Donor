"use server";

import { redirect } from "next/navigation";
import { ApiError, apiPatch } from "~/lib/api";
import { ADMIN, accessToken, requireStaff } from "~/lib/auth";
import { msg, str } from "~/lib/form";

export async function updateUserAction(form: FormData) {
  await requireStaff(ADMIN);
  const intent = str(form, "intent");
  const body =
    intent === "deactivate" || intent === "reactivate"
      ? { is_active: intent === "reactivate" }
      : { roles: form.getAll("roles").map(String) };
  try {
    await apiPatch(`/api/v1/donor/management/${encodeURIComponent(str(form, "userId"))}/`, body, await accessToken());
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    redirect(`/staff/team?error=${msg(error.message)}`);
  }
  redirect(`/staff/team?ok=${msg("Access updated.")}`);
}
