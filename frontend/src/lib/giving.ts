import type { PortalEvent, Shift } from "~/lib/volunteering";

export type Donation = {
  id: string;
  date: string;
  amount_cents: number;
  refunded_cents: number;
  status: string;
  donate_to: string;
  donation_type: string;
  project: string;
};

export type Total = { total_cents: number; gifts: number };

export type GivingSummary = Total & {
  average_cents: number;
  by_year: (Total & { year: number })[];
  by_organization: (Total & { donate_to: string })[];
};

export type Dashboard = {
  year: number;
  giving_current_year_cents: number;
  giving_prior_year_cents: number;
  causes: string[];
  impact: (Total & { donation_type: string })[];
  recent_donations: Donation[];
  recurring: { active: number; monthly_cents: number };
  events: PortalEvent[];
  next_shift: Shift | null;
};

export type Payment = {
  id: string;
  status: "pending" | "succeeded" | "failed" | "cancelled" | "partially_refunded" | "refunded";
  amount_cents: number;
  donate_to: string;
  donation_type: string;
  project: string;
};

/** A payment service. Those not set up yet are listed with available: false. */
export type PaymentMethod = { id: string; name: string; available: boolean; recurring: boolean };

/** One donation preference list, as Portal administrators edit it. Hidden choices are included. */
export type PreferenceList = {
  field: "donate_to" | "donation_type" | "project";
  label: string;
  options: { id: string; name: string; is_active: boolean }[];
};

export type DesignationOptions = { donate_to: string[]; donation_type: string[]; project: string[] };

/** How many choices the donation form shows as buttons. The rest are under "More options". */
export const QUICK_CHOICES = 3;

/** The most specific thing we know about where a gift went. */
export function giftName(d: { donate_to: string; donation_type: string; project: string }) {
  return d.project || d.donation_type || d.donate_to || "General giving";
}
