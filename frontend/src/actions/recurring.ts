"use server";

import { redirect } from "next/navigation";
import { ApiError, apiPatch, apiPost } from "~/lib/api";
import { accessToken, requireDonor } from "~/lib/auth";
import { cents, msg, str } from "~/lib/form";

const PAGE = "/portal/recurring";
const DONE: Record<string, string> = {
  change_amount: "Amount updated. It applies from your next gift.",
  pause: "Your recurring gift is paused. No payments will be taken.",
  resume: "Your recurring gift is active again.",
  cancel: "Your recurring gift is cancelled. No more payments will be taken.",
};

const path = (form: FormData) => `/api/v1/payments/subscriptions/${encodeURIComponent(str(form, "id"))}/`;

export async function changeScheduleAction(form: FormData) {
  await requireDonor();
  const action = str(form, "action");
  const body: { action: string; amount?: number } = { action };
  if (action === "change_amount") {
    const amount = cents(form, "amount");
    if (!amount || amount < 100) redirect(`${PAGE}?error=${msg("Enter an amount of at least $1.")}`);
    body.amount = amount;
  }
  try {
    await apiPatch(path(form), body, await accessToken());
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    redirect(`${PAGE}?error=${msg(error.message)}`);
  }
  redirect(`${PAGE}?ok=${msg(DONE[action] ?? "Saved.")}`);
}

export async function changeCardAction(form: FormData) {
  await requireDonor();
  let url: string;
  try {
    url = (await apiPost<{ checkout_url: string }>(`${path(form)}card/`, {}, await accessToken())).checkout_url;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    redirect(`${PAGE}?error=${msg(error.message)}`);
  }
  redirect(url);
}
