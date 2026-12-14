import type { Tone } from "~/components/ui";
import { date, time } from "~/lib/format";
import { today } from "~/lib/offline";

/** Times arrive in Toronto time, such as 2026-10-17T14:00:00-04:00. */
export type PortalEvent = { id: string; name: string; description: string; location: string; starts_at: string; ends_at: string; is_published: boolean };
export type StaffEvent = PortalEvent & { jobs: number };

export type Job = {
  id: string;
  name: string;
  description: string;
  location: string;
  is_published: boolean;
  event_id: string;
  event: string;
  event_published: boolean;
  shifts: number;
  open: number;
  filled: number;
};

export type Shift = {
  id: string;
  job_id: string;
  job: string;
  description: string;
  event: string;
  location: string;
  starts_at: string;
  ends_at: string;
  hours: number;
  places: number;
  cancelled: boolean;
};
export type CountedShift = Shift & { filled: number; open: number };

export type SignupStatus = "confirmed" | "completed" | "no_show";
export type MyShift = Shift & { status: SignupStatus; logged_hours: string | null; can_leave: boolean };
export type Roster = CountedShift & {
  started: boolean;
  ever_joined: boolean;
  cancel_reason: string;
  roster: { id: string; volunteer_id: string; name: string; email: string; status: SignupStatus; hours: string | null }[];
};

export const SIGNUP_STATUS: Record<SignupStatus, { label: string; tone: Tone }> = {
  confirmed: { label: "Confirmed", tone: "blue" },
  completed: { label: "Completed", tone: "green" },
  no_show: { label: "No-show", tone: "red" },
};

/** For a datetime-local input, which has no time zone. */
export const inputTime = (value?: string) => value?.slice(0, 16) ?? "";

/** "Oct 17, 2026 · 2:00 PM – 5:00 PM", naming the last day too when it differs. */
export function period(start: string, end: string) {
  const sameDay = start.slice(0, 10) === end.slice(0, 10);
  return `${date(start)} · ${time(start)} – ${sameDay ? "" : `${date(end)} · `}${time(end)}`;
}

export const thisMonth = () => today().slice(0, 7);
export const validMonth = (value?: string) => (value && /^20\d\d-(0[1-9]|1[0-2])$/.test(value) ? value : thisMonth());

/** Counted in UTC, so the server's own time zone cannot shift the month. */
export function addMonths(month: string, count: number) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + count, 1)).toISOString().slice(0, 7);
}

export const lastDay = (month: string) => new Date(Date.parse(`${addMonths(month, 1)}-01`) - 86_400_000).toISOString().slice(0, 10);

export const monthName = (month: string) => new Date(`${month}-01`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" });
