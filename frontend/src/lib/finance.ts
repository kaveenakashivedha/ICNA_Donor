import type { Tone } from "~/components/ui";

type Designation = { donate_to: string; donation_type: string; project: string };
type Donor = { donor_name: string; donor_email: string };
export type Page<T> = { count: number; results: T[] };
export const PAGE_SIZE = 50; // Matches PAGE_SIZE in Django

export type Schedule = Designation & {
  id: string;
  amount_cents: number;
  frequency: "weekly" | "monthly" | "annually";
  status: "pending" | "active" | "past_due" | "paused" | "cancelled";
  next_payment_date: string | null;
  given_cents: number;
  created_at: string;
  cancelled_at: string | null;
};
export type StaffSchedule = Schedule & Donor;

export type ReceivedPayment = Designation & Donor & {
  id: string;
  amount_cents: number;
  refundable_cents: number;
  status: string;
  paid_at: string;
  gateway: string;
  reference: string;
  recurring: boolean;
};

export type Refund = Donor & {
  id: string;
  payment_id: string;
  amount_cents: number;
  status: "pending" | "succeeded" | "failed";
  reason: string;
  note: string;
  error: string;
  created_at: string;
};

export type Dispute = Donor & {
  id: string;
  payment_id: string;
  amount_cents: number;
  reason: string;
  status: string;
  evidence_due_by: string | null;
  overdue: boolean;
  gateway: string;
  gateway_url: string;
};

export type PayoutRow = {
  id: string;
  gateway: string;
  reference: string;
  arrival_date: string;
  amount_cents: number;
  currency: string;
  gross_cents: number;
  fee_cents: number;
  net_cents: number;
  entries: number;
  result: keyof typeof PAYOUT_RESULT;
};

export type LedgerException = {
  id: string;
  gateway: string;
  reference: string;
  type: string;
  description: string;
  occurred_at: string;
  amount_cents: number;
  currency: string;
  match: "unknown" | "different";
  payment_id: string | null;
  expected_cents: number | null;
};

export type Reconciliation = Page<PayoutRow> & {
  last_checked: string | null;
  latest_run: { status: "running" | "completed" | "failed" } | null;
  exception_count: number;
  exceptions: LedgerException[];
  missing_count: number;
  missing: ReceivedPayment[];
  waiting_count: number;
};

type Labels = Record<string, { label: string; tone: Tone }>;

export const SCHEDULE_STATUS: Labels = {
  pending: { label: "Waiting for the first payment", tone: "amber" },
  active: { label: "Active", tone: "green" },
  past_due: { label: "Payment failed", tone: "red" },
  paused: { label: "Paused", tone: "amber" },
  cancelled: { label: "Cancelled", tone: "gray" },
};

export const REFUND_STATUS: Labels = {
  pending: { label: "In progress", tone: "amber" },
  succeeded: { label: "Refunded", tone: "green" },
  failed: { label: "Failed", tone: "red" },
};

// Stripe's dispute states, in plain words
export const DISPUTE_STATUS: Labels = {
  needs_response: { label: "Needs a response", tone: "red" },
  warning_needs_response: { label: "Early warning", tone: "amber" },
  under_review: { label: "With the bank", tone: "blue" },
  warning_under_review: { label: "Early warning, with the bank", tone: "blue" },
  won: { label: "Won", tone: "green" },
  warning_closed: { label: "Closed", tone: "gray" },
  lost: { label: "Lost", tone: "gray" },
};

export const PAYOUT_RESULT = {
  reconciled: { label: "Reconciled", tone: "green" },
  waiting: { label: "On its way", tone: "blue" },
  exceptions: { label: "Has differences", tone: "red" },
  difference: { label: "Total does not match", tone: "red" },
  failed: { label: "Payout failed", tone: "red" },
  manual: { label: "Manual payout, check by hand", tone: "amber" },
} satisfies Labels;

export const FREQUENCY: Record<string, { label: string; unit: string }> = {
  weekly: { label: "Weekly", unit: "/ week" },
  monthly: { label: "Monthly", unit: "/ month" },
  annually: { label: "Yearly", unit: "/ year" },
};

export const words = (value: string) => value.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
