"use server";

import { redirect } from "next/navigation";
import { ApiError, apiPost } from "~/lib/api";
import { accessToken, requireDonor } from "~/lib/auth";
import { cents, qs, str } from "~/lib/form";
import { GIVE_OFFLINE } from "~/lib/offline";

export type GiveState = { error?: string };

export async function giveAction(_: GiveState, form: FormData): Promise<GiveState> {
  await requireDonor();
  const amount = cents(form, "amount");
  if (!amount || amount < 100) return { error: "Enter an amount of at least $1." };

  const frequency = str(form, "frequency"); // Empty for a one-time gift
  const gateway = str(form, "gateway"); // Empty for a card
  if (GIVE_OFFLINE.includes(gateway)) {
    // Paid outside the portal: the donor records it, and Finance confirms it
    redirect(`/portal/offline${qs({
      method: gateway,
      amount: (amount / 100).toFixed(2),
      donate_to: str(form, "donate_to"),
      donation_type: str(form, "donation_type"),
      project: str(form, "project"),
      message: str(form, "message", 1000),
    })}`);
  }
  let url: string;
  try {
    const checkout = await apiPost<{ checkout_url: string }>(
      frequency ? "/api/v1/payments/subscriptions/" : "/api/v1/payments/checkout-session/",
      {
        ...(frequency ? { frequency } : {}),
        ...(gateway ? { gateway } : {}),
        amount,
        donate_to: str(form, "donate_to"),
        donation_type: str(form, "donation_type"),
        project: str(form, "project"),
        message: str(form, "message", 1000),
      },
      await accessToken(),
    );
    url = checkout.checkout_url;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return { error: error.status === 503 ? error.message : "Please check your donation details and try again." };
  }
  redirect(url);
}
