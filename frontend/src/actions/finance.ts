"use server";

import { redirect } from "next/navigation";
import { ApiError, apiPost } from "~/lib/api";
import { FINANCE, accessToken, requireStaff } from "~/lib/auth";
import type { Refund } from "~/lib/finance";
import { cents, msg, str } from "~/lib/form";

/** Sends a finance request, then returns to the page with the outcome. */
async function act<T>(path: string, body: unknown, back: string, done: (result: T) => { ok?: string; error?: string }) {
  let outcome: { ok?: string; error?: string };
  try {
    outcome = done(await apiPost<T>(path, body, await accessToken()));
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    outcome = { error: error.message };
  }
  redirect(`${back}?${outcome.error ? `error=${msg(outcome.error)}` : `ok=${msg(outcome.ok ?? "Done.")}`}`);
}

export async function refundAction(form: FormData) {
  await requireStaff(FINANCE);
  const id = str(form, "paymentId");
  const back = `/staff/refunds/${encodeURIComponent(id)}`;
  const amount = cents(form, "amount");
  if (!amount) redirect(`${back}?error=${msg("Enter an amount, such as 25 or 25.50.")}`);
  await act<Refund>(
    "/api/v1/payments/refunds/",
    { payment_id: id, amount, reason: str(form, "reason"), note: str(form, "note"), idempotency_key: str(form, "key") },
    back,
    (refund) => {
      if (refund.status === "failed") return { error: `The refund was refused: ${refund.error || "no reason given"}` };
      if (refund.status === "pending") return { ok: "The refund is in progress. It finishes by itself, so do not send it again." };
      return { ok: "Refunded. The donor's bank usually shows it within 5 to 10 days." };
    },
  );
}

export async function cancelScheduleAction(form: FormData) {
  await requireStaff(FINANCE);
  await act(`/api/v1/payments/recurring/${encodeURIComponent(str(form, "id"))}/cancel/`, {}, "/staff/recurring", () => ({ ok: "The recurring gift is cancelled." }));
}

export async function compareAction(form: FormData) {
  await requireStaff(FINANCE);
  const back = str(form, "back") === "/staff/disputes" ? "/staff/disputes" : "/staff/reconciliation";
  await act("/api/v1/payments/reconciliation/", {}, back, () => ({ ok: "Checking with the payment service. This can take a minute." }));
}

export async function resolveAction(form: FormData) {
  await requireStaff(FINANCE);
  await act(`/api/v1/payments/reconciliation/${encodeURIComponent(str(form, "id"))}/resolve/`, { note: str(form, "note") }, "/staff/reconciliation", () => ({ ok: "Marked as explained." }));
}
