"use server";

import { redirect } from "next/navigation";
import { ApiError, apiPost, apiPut } from "~/lib/api";
import { FINANCE, accessToken, requireDonor, requireStaff } from "~/lib/auth";
import { cents, msg, str } from "~/lib/form";
import { isKind, type Kind } from "~/lib/offline";

export type OfflineState = { error?: string };

const FIELDS: Record<Kind, string[]> = {
  gifts: ["method", "received_date", "notes"],
  pledges: ["frequency", "next_expected_date", "end_date"],
};

function readKind(form: FormData): Kind {
  const kind = str(form, "kind");
  if (!isKind(kind)) throw new Error("Unknown kind of offline giving");
  return kind;
}

function recordPath(scope: "offline" | "review", form: FormData) {
  return `/api/v1/donations/${scope}/${readKind(form)}/${encodeURIComponent(str(form, "id"))}/`;
}

/** Creates or updates a record. Donors and Finance use the same form; Django checks who may do what. */
async function save(scope: "offline" | "review", form: FormData): Promise<OfflineState> {
  const kind = readKind(form);
  const amount = cents(form, "amount");
  if (!amount) return { error: "Enter an amount, such as 25 or 25.50." };

  const body = new FormData();
  body.set("amount_cents", String(amount));
  for (const name of ["donate_to", "donation_type", "project", "message", ...FIELDS[kind], "donor_id", "approve_now"]) {
    const value = str(form, name, 1000);
    if (value) body.set(name, value);
  }
  const proof = form.get("proof");
  if (kind === "gifts" && proof instanceof File && proof.size > 0) body.set("proof", proof, proof.name);

  const token = await accessToken();
  try {
    if (str(form, "id")) await apiPut(recordPath(scope, form), body, token);
    else await apiPost(`/api/v1/donations/${scope}/${kind}/`, body, token);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status >= 500) throw error;
    return { error: error.message };
  }
  return {};
}

export async function saveMyOfflineAction(_: OfflineState, form: FormData): Promise<OfflineState> {
  await requireDonor();
  const result = await save("offline", form);
  if (result.error) return result;
  redirect(`/portal/offline?ok=${msg(str(form, "id") ? "Your changes are saved." : "Thank you. Finance will review your record.")}`);
}

export async function saveReviewAction(_: OfflineState, form: FormData): Promise<OfflineState> {
  await requireStaff(FINANCE);
  const result = await save("review", form);
  if (result.error) return result;
  const done = str(form, "id") ? "Changes saved." : str(form, "approve_now") ? "Recorded and approved." : "Recorded. It is now in the review queue.";
  redirect(`/staff/review?kind=${readKind(form)}&ok=${msg(done)}`);
}

async function act(path: string, body: unknown, back: string, done: string) {
  try {
    await apiPost(path, body, await accessToken());
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    redirect(`${back}error=${msg(error.message)}`);
  }
  redirect(`${back}ok=${msg(done)}`);
}

export async function cancelMyOfflineAction(form: FormData) {
  await requireDonor();
  await act(`${recordPath("offline", form)}cancel/`, {}, "/portal/offline?", "The record is cancelled.");
}

export async function approveAction(form: FormData) {
  await requireStaff(FINANCE);
  await act(`${recordPath("review", form)}approve/`, { version: str(form, "version") }, `/staff/review?kind=${readKind(form)}&`, "Approved.");
}

export async function returnReviewAction(form: FormData) {
  await requireStaff(FINANCE);
  await act(`${recordPath("review", form)}return/`, { note: str(form, "note") }, `/staff/review?kind=${readKind(form)}&`, "Returned to the donor for changes.");
}

export async function cancelReviewAction(form: FormData) {
  await requireStaff(FINANCE);
  await act(`${recordPath("review", form)}cancel/`, { note: str(form, "note") }, `/staff/review?kind=${readKind(form)}&`, "Cancelled.");
}
