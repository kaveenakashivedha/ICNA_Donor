"use server";

import { redirect } from "next/navigation";
import type { FormState } from "~/components/keep-form";
import { ApiError, apiPost, apiPut } from "~/lib/api";
import { FINANCE, accessToken, requireStaff } from "~/lib/auth";
import { bool, int, msg, str } from "~/lib/form";
import type { StaffReceipt } from "~/lib/receipts";

const API = "/api/v1/receipts";
const id = (form: FormData) => encodeURIComponent(str(form, "id"));

const details = (form: FormData) => ({
  amount_cents: Number(str(form, "amount_cents")),
  name: str(form, "name"),
  address: str(form, "address"),
  description: str(form, "description", 1000),
});

function refused(error: unknown): FormState {
  if (!(error instanceof ApiError)) throw error;
  return { error: error.message };
}

function issued(receipt: StaffReceipt): never {
  const text = receipt.status === "issued"
    ? `Receipt ${receipt.number} is issued. The donor is told by email.`
    : `Receipt ${receipt.number} has its number, but the PDF could not be stored yet. The portal keeps trying by itself.`;
  redirect(`/staff/receipts/${receipt.id}?ok=${msg(text)}`);
}

export async function issueAction(_: FormState, form: FormData): Promise<FormState> {
  await requireStaff(FINANCE);
  let receipt: StaffReceipt;
  try {
    receipt = await apiPost<StaffReceipt>(`${API}/gifts/${id(form)}/`, details(form), await accessToken());
  } catch (error) {
    return refused(error);
  }
  issued(receipt);
}

export async function replaceAction(_: FormState, form: FormData): Promise<FormState> {
  await requireStaff(FINANCE);
  let receipt: StaffReceipt;
  try {
    receipt = await apiPost<StaffReceipt>(`${API}/ledger/${id(form)}/replace/`, { ...details(form), reason: str(form, "reason") }, await accessToken());
  } catch (error) {
    return refused(error);
  }
  issued(receipt);
}

export async function voidAction(_: FormState, form: FormData): Promise<FormState> {
  await requireStaff(FINANCE);
  try {
    await apiPost(`${API}/ledger/${id(form)}/void/`, { reason: str(form, "reason") }, await accessToken());
  } catch (error) {
    return refused(error);
  }
  redirect(`/staff/receipts/${id(form)}?ok=${msg("The receipt is cancelled. The donor is told by email.")}`);
}

export async function batchAction(_: FormState, form: FormData): Promise<FormState> {
  await requireStaff(FINANCE);
  const year = int(form, "year");
  try {
    await apiPost(`${API}/batches/`, { year }, await accessToken());
  } catch (error) {
    return refused(error);
  }
  redirect(`/staff/receipts?year=${year}`);
}

export async function issuerAction(_: FormState, form: FormData): Promise<FormState> {
  await requireStaff(FINANCE);
  const body = {
    ...Object.fromEntries(
      ["legal_name", "registration_number", "address", "place_of_issue", "signatory_name", "signatory_title", "receipt_prefix"].map((name) => [name, str(form, name)]),
    ),
    covers: form.getAll("covers").map(String),
    is_active: bool(form, "is_active"),
  };
  try {
    if (str(form, "id")) await apiPut(`${API}/issuers/${id(form)}/`, body, await accessToken());
    else await apiPost(`${API}/issuers/`, body, await accessToken());
  } catch (error) {
    return refused(error);
  }
  redirect(`/staff/receipts/issuers?ok=${msg("Saved. Receipts already issued do not change.")}`);
}
