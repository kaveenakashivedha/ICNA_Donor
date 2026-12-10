"use server";

import { redirect } from "next/navigation";
import type { Dedication, Frequency } from "@prisma/client";
import { getDonor } from "~/server/auth";
import { createGift } from "~/server/giving";
import { bool, cents, int, isEmail, optional, str } from "~/lib/form";

export type GiveState = { error?: string };

const FREQUENCIES = ["ONCE", "MONTHLY", "QUARTERLY", "ANNUALLY"] as const;
const DEDICATIONS = ["NONE", "HONOR", "MEMORY"] as const;

export async function giveAction(_: GiveState, form: FormData): Promise<GiveState> {
  const donor = await getDonor();
  const email = donor?.email ?? str(form, "email", 255).toLowerCase();
  const firstName = str(form, "firstName", 120) || donor?.firstName || "";
  const lastName = str(form, "lastName", 120) || donor?.lastName || "";
  if (!isEmail(email)) return { error: "Enter a valid email address so we can send your receipt." };
  if (!firstName || !lastName) return { error: "Enter your first and last name for the receipt." };

  const amountMode = str(form, "amount");
  const amountCents = amountMode === "other" ? cents(form, "otherAmount") : cents(form, "amount");
  if (!amountCents) return { error: "Choose or enter an amount." };

  const frequency = str(form, "frequency") as (typeof FREQUENCIES)[number];
  const dedication = str(form, "dedication") as Dedication;
  const savedCard = str(form, "savedCard");
  const organizationId = int(form, "organizationId");
  const designationId = int(form, "designationId");
  if (!organizationId || !designationId) return { error: "Choose an organization and where your gift should go." };

  const result = await createGift({
    email,
    firstName,
    lastName,
    organizationId,
    designationId,
    campaignId: int(form, "campaignId"),
    amountCents,
    frequency: FREQUENCIES.includes(frequency) ? (frequency as Frequency | "ONCE") : "ONCE",
    coverFee: bool(form, "coverFee"),
    dedication: DEDICATIONS.includes(dedication as (typeof DEDICATIONS)[number]) ? dedication : "NONE",
    dedicationName: optional(form, "dedicationName", 200),
    isAnonymous: bool(form, "anonymous"),
    comment: optional(form, "comment", 500),
    savedCardId: donor && savedCard && savedCard !== "new" ? Number(savedCard) : null,
    card:
      !donor || savedCard === "new" || !savedCard
        ? { number: str(form, "cardNumber", 32), expiry: str(form, "cardExpiry", 8), cvc: str(form, "cardCvc", 4), name: str(form, "cardName", 120) }
        : null,
    saveCard: Boolean(donor) && bool(form, "saveCard"),
  });
  if (!result.ok) return { error: result.error };
  redirect(`${donor ? "/portal/give" : "/give"}/thank-you?ref=${result.reference}`);
}
