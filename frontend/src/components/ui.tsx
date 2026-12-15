import type { ReactNode } from "react";
import Link from "next/link";
import { initials, percent } from "~/lib/format";

const PATHS = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  heart: "M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z",
  card: "M2 7a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2zM2 10h20M6 15h4",
  repeat: "M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3",
  file: "M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5",
  leaf: "M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10ZM2 21c0-3 1.9-5.4 5.2-6",
  building: "M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16M16 9h2a2 2 0 0 1 2 2v10M2 21h20M8 7h4M8 11h4M8 15h4",
  megaphone: "M3 11v2a1 1 0 0 0 1 1h3l5 4V6L7 10H4a1 1 0 0 0-1 1zM16 8a5 5 0 0 1 0 8M19 5a9 9 0 0 1 0 14",
  calendar: "M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2",
  hand: "M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8a8 8 0 0 0 16 0v-2a2 2 0 0 0-4 0",
  user: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
  users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1",
  help: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01",
  bell: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16M21 21l-4.3-4.3",
  arrowRight: "M5 12h14M12 5l7 7-7 7",
  chevronRight: "m9 18 6-6-6-6",
  check: "M20 6 9 17l-5-5",
  checkCircle: "M22 11.1V12a10 10 0 1 1-5.9-9.1M22 4 12 14l-3-3",
  alert: "M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0",
  x: "M18 6 6 18M6 6l12 12",
  plus: "M12 5v14M5 12h14",
  logout: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",
  chart: "M3 3v18h18M7 16v-5M12 16V8M17 16v-8",
  trend: "M22 7 13.5 15.5 8.5 10.5 2 17M16 7h6v6",
  clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M12 6v6l4 2",
  pin: "M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6",
  mail: "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2M22 6l-10 7L2 6",
  shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10",
  inbox: "M22 12h-6l-2 3h-4l-2-3H2M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.8 1.1",
  scale: "M16 16l3-8 3 8c-.9.7-1.9 1-3 1s-2.1-.3-3-1zM2 16l3-8 3 8c-.9.7-1.9 1-3 1s-2.1-.3-3-1zM7 21h10M12 3v18M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2",
  link: "M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7",
  merge: "M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6M18 9a9 9 0 0 1-9 9",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  download: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3",
  printer: "M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z",
  refresh: "M21 12a9 9 0 1 1-2.6-6.4L21 8M21 3v5h-5",
  menu: "M4 6h16M4 12h16M4 18h16",
  external: "M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6",
  food: "M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3zm0 0v7",
  book: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5",
  medical: "M8 2v4M16 2v4M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 11v6M9 14h6",
  lifebuoy: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4.9 4.9l4.3 4.3M14.8 14.8l4.3 4.3M14.8 9.2l4.3-4.3M4.9 19.1l4.3-4.3",
  tree: "M12 22v-7M8 15h8l-4-6 3 .5L12 3 9 9.5l3-.5-4 6z",
  droplet: "M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5S12.5 5 12 2.5C11.5 5 10 7.9 8 9.5S5 13 5 15a7 7 0 0 0 7 7",
  bank: "M3 22h18M6 18v-7M10 18v-7M14 18v-7M18 18v-7M12 2l8 5H4z",
  wallet: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M3 9a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2M3 11h3c.8 0 1.6.3 2.1.9l1.1.9c1.6 1.6 4.1 1.6 5.7 0l1.1-.9c.5-.5 1.3-.9 2.1-.9h3",
  roof: "M3 10.5 12 3l9 7.5M5 9v12h14V9M10 21v-6h4v6",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18, className = "", strokeWidth = 1.8 }: { name: IconName; size?: number; className?: string; strokeWidth?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 ${className}`}>
      <path d={PATHS[name]} />
    </svg>
  );
}

export const CATEGORY_ICON: Record<string, IconName> = {
  FOOD: "food",
  EDUCATION: "book",
  HEALTH: "medical",
  EMERGENCY: "lifebuoy",
  SHELTER: "roof",
  WATER: "droplet",
  COMMUNITY: "users",
};

export function Logo({ compact = false, light = false, label = "Donor portal" }: { compact?: boolean; light?: boolean; label?: string }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className={`grid h-9 w-9 place-items-center rounded-xl ${light ? "bg-white/15 text-white" : "bg-brand-700 text-white"}`}>
        <Icon name="heart" size={18} strokeWidth={2} />
      </span>
      {!compact && (
        <span className="leading-tight">
          <span className={`block text-[17px] font-bold tracking-tight ${light ? "text-white" : "text-ink"}`}>ICNA</span>
          <span className={`block text-[11px] ${light ? "text-white/70" : "text-ink-muted"}`}>{label}</span>
        </span>
      )}
    </span>
  );
}

export function OrgMark({ org, size = 40 }: { org: { name: string; color: string; icon: string }; size?: number }) {
  const icon = (org.icon in PATHS ? org.icon : "heart") as IconName;
  return (
    <span
      className="grid shrink-0 place-items-center rounded-xl text-white"
      style={{ width: size, height: size, backgroundColor: org.color }}
      title={org.name}
    >
      <Icon name={icon} size={Math.round(size * 0.46)} strokeWidth={2} />
    </span>
  );
}

export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  return (
    <span className="grid shrink-0 place-items-center rounded-full bg-brand-100 font-semibold text-brand-800" style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {initials(name) || "?"}
    </span>
  );
}

const BADGE_TONES = {
  green: "bg-brand-50 text-brand-800 ring-brand-200",
  amber: "bg-sun-50 text-sun-700 ring-sun-100",
  red: "bg-red-50 text-red-700 ring-red-100",
  gray: "bg-mist text-ink-soft ring-line",
  blue: "bg-sky-50 text-sky-700 ring-sky-100",
} as const;

export type Tone = keyof typeof BADGE_TONES;

export function Badge({ tone = "gray", children, icon }: { tone?: Tone; children: ReactNode; icon?: IconName }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-medium ring-1 ring-inset whitespace-nowrap ${BADGE_TONES[tone]}`}>
      {icon && <Icon name={icon} size={12} strokeWidth={2.2} />}
      {children}
    </span>
  );
}

export const STATUS_TONE: Record<string, Tone> = {
  confirmed: "green",
  pending: "amber",
  failed: "red",
  cancelled: "gray",
  partially_refunded: "gray",
  refunded: "gray",
  disputed: "red",
  SUCCEEDED: "green",
  PENDING_REVIEW: "amber",
  FAILED: "red",
  REFUNDED: "gray",
  REJECTED: "red",
  ACTIVE: "green",
  PAUSED: "amber",
  CANCELLED: "gray",
  DRAFT: "gray",
  CLOSED: "gray",
  PUBLISHED: "green",
  ISSUED: "green",
  VOIDED: "red",
  PENDING: "amber",
  DELIVERED: "green",
  RECONCILED: "green",
  DISCREPANCY: "red",
};

export const STATUS_LABEL: Record<string, string> = {
  confirmed: "Confirmed",
  pending: "Pending",
  failed: "Failed",
  cancelled: "Cancelled",
  partially_refunded: "Partly refunded",
  refunded: "Refunded",
  disputed: "Disputed",
  SUCCEEDED: "Completed",
  PENDING_REVIEW: "Awaiting review",
  FAILED: "Failed",
  REFUNDED: "Refunded",
  REJECTED: "Rejected",
  ACTIVE: "Active",
  PAUSED: "Paused",
  CANCELLED: "Cancelled",
  DRAFT: "Draft",
  CLOSED: "Closed",
  PUBLISHED: "Published",
  ISSUED: "Issued",
  VOIDED: "Voided",
  PENDING: "Pending",
  DELIVERED: "Delivered",
  RECONCILED: "Reconciled",
  DISCREPANCY: "Discrepancy",
};

/** A badge from a list of labels, such as SCHEDULE_STATUS. */
export function LabelBadge({ labels, value }: { labels: Record<string, { label: string; tone: Tone }>; value: string }) {
  const known = labels[value];
  return <Badge tone={known?.tone}>{known?.label ?? value.replace(/_/g, " ")}</Badge>;
}

export function StatusBadge({ status }: { status: string }) {
  return (
    <Badge tone={STATUS_TONE[status] ?? "gray"} icon={status === "SUCCEEDED" || status === "DELIVERED" ? "checkCircle" : undefined}>
      {STATUS_LABEL[status] ?? status}
    </Badge>
  );
}

export function Progress({ value, goal, color = "#137a43" }: { value: number; goal: number; color?: string }) {
  const pct = percent(value, goal);
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-mist" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full transition-[width]" style={{ width: `${pct}%`, backgroundColor: color }} />
    </div>
  );
}

export function PageHeader({ title, description, actions, back }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {back && (
          <Link href={back.href} className="mb-2 inline-flex items-center gap-1 text-[13px] font-medium text-ink-muted hover:text-ink">
            <Icon name="chevronRight" size={14} className="rotate-180" />
            {back.label}
          </Link>
        )}
        <h1 className="text-[22px] font-bold sm:text-[26px]">{title}</h1>
        {description && <p className="mt-1 text-ink-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function CardHeader({ title, icon, action }: { title: string; icon?: IconName; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-[15px] font-semibold">
        {icon && <Icon name={icon} size={17} className="text-brand-700" />}
        {title}
      </h2>
      {action}
    </div>
  );
}

export function MoreLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-700 hover:text-brand-800">
      {children}
      <Icon name="chevronRight" size={14} />
    </Link>
  );
}

export function Stat({ label, value, sub, icon, href, linkLabel, tone = "white" }: { label: string; value: ReactNode; sub?: ReactNode; icon: IconName; href?: string; linkLabel?: string; tone?: "white" | "green" | "amber" }) {
  const bg = tone === "green" ? "bg-brand-50/70" : tone === "amber" ? "bg-sun-50" : "bg-white";
  return (
    <div className={`card card-pad flex flex-col ${bg}`}>
      <p className="flex items-center gap-2 text-[13px] font-medium text-ink-soft">
        <Icon name={icon} size={16} className="text-brand-700" />
        {label}
      </p>
      <p className="num mt-3 text-[28px] font-bold leading-none tracking-tight sm:text-[32px]">{value}</p>
      {sub && <p className="mt-2 text-[13px] text-ink-muted">{sub}</p>}
      {href && linkLabel && (
        <div className="mt-auto flex justify-end pt-4">
          <MoreLink href={href}>{linkLabel}</MoreLink>
        </div>
      )}
    </div>
  );
}

export function Empty({ icon = "inbox", title, children, action }: { icon?: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <span className="grid h-12 w-12 place-items-center rounded-full bg-brand-50 text-brand-700">
        <Icon name={icon} size={22} />
      </span>
      <h3 className="mt-4 text-[15px] font-semibold">{title}</h3>
      {children && <p className="mt-1 max-w-sm text-ink-muted">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Flash({ ok, error }: { ok?: string; error?: string }) {
  if (!ok && !error) return null;
  return (
    <div
      role={error ? "alert" : "status"}
      className={`mb-5 flex items-start gap-2.5 rounded-lg border px-4 py-3 text-[13px] ${
        error ? "border-red-200 bg-red-50 text-red-800" : "border-brand-200 bg-brand-50 text-brand-900"
      }`}
    >
      <Icon name={error ? "alert" : "checkCircle"} size={16} className="mt-0.5" />
      <span>{error ?? ok}</span>
    </div>
  );
}

export function Field({ label, name, hint, className = "", ...rest }: { label: string; name: string; hint?: string; className?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className={className}>
      <label htmlFor={name} className="label">
        {label}
      </label>
      <input id={name} name={name} className="input" {...rest} />
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

export function Select({ label, name, children, className = "", hint, ...rest }: { label: string; name: string; children: ReactNode; className?: string; hint?: string } & React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className={className}>
      <label htmlFor={name} className="label">
        {label}
      </label>
      <select id={name} name={name} className="input" {...rest}>
        {children}
      </select>
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

export function Toggle({ name, label, description, defaultChecked }: { name: string; label: string; description?: string; defaultChecked?: boolean }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 py-3">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="peer sr-only" />
      <span className="relative mt-0.5 h-5 w-9 shrink-0 rounded-full bg-line transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:bg-brand-700 peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500/50" />
      <span>
        <span className="block font-medium">{label}</span>
        {description && <span className="block text-[13px] text-ink-muted">{description}</span>}
      </span>
    </label>
  );
}

export function Pager({ page, pages, hrefFor }: { page: number; pages: number; hrefFor: (p: number) => string }) {
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-between border-t border-line px-4 py-3 text-[13px] text-ink-muted">
      <span>
        Page {page} of {pages}
      </span>
      <div className="flex gap-2">
        {page > 1 && (
          <Link className="btn-secondary btn-sm" href={hrefFor(page - 1)}>
            Previous
          </Link>
        )}
        {page < pages && (
          <Link className="btn-secondary btn-sm" href={hrefFor(page + 1)}>
            Next
          </Link>
        )}
      </div>
    </div>
  );
}
