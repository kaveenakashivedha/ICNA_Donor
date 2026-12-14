export function money(cents: number, opts: { cents?: boolean; currency?: string } = {}) {
  const showCents = opts.cents ?? cents % 100 !== 0;
  return new Intl.NumberFormat("en-CA", {
    style: "currency",
    currency: (opts.currency ?? "CAD").toUpperCase(),
    minimumFractionDigits: showCents ? 2 : 0,
    maximumFractionDigits: showCents ? 2 : 0,
  }).format(cents / 100);
}

// The same time zone Django uses to decide which year a gift belongs to
const timeZone = "America/Toronto";

export function date(d: Date | string | null | undefined, style: "short" | "long" | "day" = "short") {
  if (!d) return "—";
  const value = typeof d === "string" ? new Date(d) : d;
  if (style === "day") return value.toLocaleDateString("en-US", { timeZone, month: "short", day: "numeric" });
  if (style === "long") return value.toLocaleDateString("en-US", { timeZone, weekday: "long", month: "long", day: "numeric", year: "numeric" });
  return value.toLocaleDateString("en-US", { timeZone, month: "short", day: "numeric", year: "numeric" });
}

export function time(d: Date | string) {
  const value = typeof d === "string" ? new Date(d) : d;
  return value.toLocaleTimeString("en-US", { timeZone, hour: "numeric", minute: "2-digit" });
}

export function dateTime(d: Date | string | null | undefined) {
  if (!d) return "—";
  return `${date(d)} · ${time(d)}`;
}

export function percent(part: number, whole: number) {
  if (!whole) return 0;
  return Math.min(100, Math.round((part / whole) * 100));
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

export function plural(n: number, word: string, many = `${word}s`) {
  return `${n.toLocaleString("en-US")} ${n === 1 ? word : many}`;
}

export const FREQUENCY_LABEL: Record<string, string> = {
  MONTHLY: "Monthly",
  QUARTERLY: "Quarterly",
  ANNUALLY: "Yearly",
};

export const FREQUENCY_UNIT: Record<string, string> = {
  MONTHLY: "/ month",
  QUARTERLY: "/ quarter",
  ANNUALLY: "/ year",
};

export const METHOD_LABEL: Record<string, string> = {
  CARD: "Card",
  BANK_TRANSFER: "Bank transfer",
  CHECK: "Check",
  CASH: "Cash",
  WIRE: "Wire",
};

export const ROLE_LABEL: Record<string, string> = {
  donor: "Donor",
  staff: "Staff",
  volunteer_coordinator: "Volunteer coordinator",
  finance: "Finance administrator",
  portal_admin: "Portal administrator",
};

export const CATEGORY_LABEL: Record<string, string> = {
  FOOD: "Food assistance",
  EDUCATION: "Education",
  HEALTH: "Health",
  EMERGENCY: "Emergency relief",
  SHELTER: "Shelter",
  WATER: "Clean water",
  COMMUNITY: "Community",
};

export function hoursBetween(a: Date, b: Date) {
  return Math.max(0, (b.getTime() - a.getTime()) / 3_600_000);
}

export function addPeriod(from: Date, frequency: string) {
  const next = new Date(from);
  if (frequency === "QUARTERLY") next.setMonth(next.getMonth() + 3);
  else if (frequency === "ANNUALLY") next.setFullYear(next.getFullYear() + 1);
  else next.setMonth(next.getMonth() + 1);
  return next;
}

export function greeting(now = new Date()) {
  const h = now.getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}
