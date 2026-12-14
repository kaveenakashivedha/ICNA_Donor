import type { Tone } from "~/components/ui";

export type Receipt = {
  id: string;
  number: string;
  tax_year: number;
  amount_cents: number;
  status: "pending" | "issued" | "void";
  is_sample: boolean;
  issuer: string;
  donated_at: string;
  donate_to: string;
  donation_type: string;
  issued_at: string;
  voided_at: string | null;
  void_reason: string;
};

export type StaffReceipt = Receipt & {
  donation_id: string;
  donor_name: string;
  donor_email: string;
  donor_address: string;
  property_description: string;
  eligible_cents: number;
  gift_status: string;
  needs_correction: boolean;
};

type Other = { id: string; number: string } | null;
export type ReceiptDetail = StaffReceipt & { replaces: Other; replaced_by: Other; in_kind: boolean; own: boolean; sharepoint_url: string };

export type WaitingGift = {
  id: string;
  date: string;
  donate_to: string;
  donation_type: string;
  donor_name: string;
  donor_email: string;
  eligible_cents: number;
  problem: string;
};

export type ReceiptGift = WaitingGift & {
  amount_cents: number;
  refunded_cents: number;
  donor_address: string;
  issuer: string;
  in_kind: boolean;
  receipt_id: string | null;
  live: boolean;
};

export type Batch = { id: string; tax_year: number; status: string; total: number; issued: number; skipped: number; started_at: string; completed_at: string | null };

export type Issuer = {
  id: string;
  legal_name: string;
  registration_number: string;
  address: string;
  place_of_issue: string;
  signatory_name: string;
  signatory_title: string;
  receipt_prefix: string;
  covers: string[];
  is_active: boolean;
  receipt_count: number;
};

export const RECEIPT_STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: "Being prepared", tone: "amber" },
  issued: { label: "Issued", tone: "green" },
  void: { label: "Cancelled", tone: "gray" },
};
