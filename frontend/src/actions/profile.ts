"use server";

import { redirect } from "next/navigation";
import type { FormState } from "~/components/keep-form";
import { ApiError, apiPatch } from "~/lib/api";
import { accessToken, requireDonor } from "~/lib/auth";
import { bool, msg, str } from "~/lib/form";
import { EMAIL_PREFERENCES } from "~/lib/profile";

export async function saveProfileAction(_: FormState, form: FormData): Promise<FormState> {
  await requireDonor();
  const fields = ["first_name", "last_name", "street", "city", "province", "postal_code", "country"];
  try {
    await apiPatch("/api/v1/donor/profile/", Object.fromEntries(fields.map((f) => [f, str(form, f)])), await accessToken());
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return { error: error.message };
  }
  redirect(`/portal/profile?ok=${msg("Your details are saved. Receipts already issued do not change.")}`);
}

export async function savePreferencesAction(form: FormData) {
  await requireDonor();
  await apiPatch("/api/v1/donor/notification-preferences/", Object.fromEntries(EMAIL_PREFERENCES.map((p) => [p.name, bool(form, p.name)])), await accessToken());
  redirect(`/portal/profile?ok=${msg("Your email choices are saved.")}`);
}
