"use server";

import { redirect } from "next/navigation";
import type { FormState } from "~/components/keep-form";
import { ApiError, apiDelete, apiPost, apiPut } from "~/lib/api";
import { ADMIN, accessToken, requireStaff } from "~/lib/auth";
import { msg, str } from "~/lib/form";

type Preview = { error?: string; subject?: string; html?: string };

const path = (form: FormData) => `/api/v1/communications/templates/${encodeURIComponent(str(form, "key"))}/`;
const wording = (form: FormData) => ({ subject: str(form, "subject"), body: str(form, "body", 5000) });

export async function saveTemplateAction(_: FormState, form: FormData): Promise<FormState> {
  await requireStaff(ADMIN);
  try {
    await apiPut(path(form), wording(form), await accessToken());
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return { error: error.message };
  }
  redirect(`/staff/templates?key=${encodeURIComponent(str(form, "key"))}&ok=${msg("Saved. New emails use this wording.")}`);
}

export async function previewTemplateAction(_: Preview, form: FormData): Promise<Preview> {
  await requireStaff(ADMIN);
  try {
    return await apiPost<Preview>(`${path(form)}preview/`, wording(form), await accessToken());
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return { error: error.message };
  }
}

export async function resetTemplateAction(form: FormData) {
  await requireStaff(ADMIN);
  await apiDelete(path(form), await accessToken());
  redirect(`/staff/templates?key=${encodeURIComponent(str(form, "key"))}&ok=${msg("The standard wording is back.")}`);
}

export async function retryMessageAction(form: FormData) {
  await requireStaff(ADMIN);
  const page = `/staff/messages/${encodeURIComponent(str(form, "id"))}`;
  try {
    await apiPost(`/api/v1/communications/messages/${encodeURIComponent(str(form, "id"))}/retry/`, {}, await accessToken());
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    redirect(`${page}?error=${msg(error.message)}`);
  }
  redirect(`${page}?ok=${msg("The email is on its way.")}`);
}
