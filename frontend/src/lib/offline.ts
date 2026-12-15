import type { Tone } from "~/components/ui";

export const KINDS = ["gifts", "pledges"] as const;
export type Kind = (typeof KINDS)[number];
export const isKind = (value: string | undefined): value is Kind => KINDS.some((k) => k === value);

type Shared = {
  id: string;
  amount_cents: number;
  donor_id: string | null;
  donor_name: string;
  donor_email: string;
  donate_to: string;
  donation_type: string;
  project: string;
  message: string;
  review_status: "pending" | "approved" | "returned" | "cancelled";
  review_note: string;
  reviewed_at: string | null;
  submitted_by: "donor" | "staff";
  created_at: string;
  version: string;
};

export type OfflineGift = Shared & {
  kind: "gifts";
  method: string;
  received_date: string;
  notes: string;
  tax_status: "pending" | "eligible" | "not_eligible";
  proof_file_name: string;
};

export type OfflinePledge = Shared & {
  kind: "pledges";
  frequency: string;
  next_expected_date: string | null;
  end_date: string | null;
};

export type OfflineRecord = OfflineGift | OfflinePledge;
export type OfflinePage = { count: number; results: OfflineRecord[] };

export const OFFLINE_PAGE_SIZE = 50; // Matches PAGE_SIZE in Django

export const OFFLINE_METHOD: Record<string, string> = {
  cheque: "Cheque",
  cash: "Cash",
  e_transfer: "E-Transfer",
  bank_deposit: "Bank deposit",
  in_kind: "In-kind",
  other: "Other",
};

/** The offline methods donors can pick on the donation form */
export const GIVE_OFFLINE = ["e_transfer", "bank_deposit"];

/** What the donor already filled in on the donation form */
export type OfflineStart = { method: string; amount: string; donate_to: string; donation_type: string; project: string; message: string };

export const PLEDGE_FREQUENCY: Record<string, string> = {
  once: "Once",
  weekly: "Weekly",
  monthly: "Monthly",
  annually: "Yearly",
};

export const REVIEW_STATUS: Record<OfflineRecord["review_status"], { label: string; tone: Tone }> = {
  pending: { label: "Awaiting finance review", tone: "amber" },
  approved: { label: "Approved", tone: "green" },
  returned: { label: "Returned for changes", tone: "amber" },
  cancelled: { label: "Cancelled", tone: "gray" },
};

/** Until Finance decides, the donor can edit or cancel. */
export const DONOR_CAN_CHANGE: OfflineRecord["review_status"][] = ["pending", "returned"];

export const TAX_STATUS: Record<OfflineGift["tax_status"], string> = {
  pending: "Tax: after finance review",
  eligible: "Tax eligible",
  not_eligible: "Not tax eligible",
};

/** A plain calendar date such as 2025-12-31, without moving it between time zones. */
export function calendarDate(value: string | null) {
  if (!value) return "—";
  return new Date(`${value}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
}

/** Today in Toronto, as 2025-12-31 */
export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
