import type { Metadata } from "next";
import Link from "next/link";
import { Empty, Icon, MoreLink, StatusBadge, type IconName } from "~/components/ui";
import { apiGet } from "~/lib/api";
import { accessToken, requireDonor } from "~/lib/auth";
import { date, money, percent, plural, time } from "~/lib/format";
import { giftName, type Dashboard, type Donation } from "~/lib/giving";
import { period } from "~/lib/volunteering";

export const metadata: Metadata = { title: "Dashboard" };

// "Give now" is the hero's own button, so it is not repeated here.
const SHORTCUTS: { href: string; label: string; hint: string; icon: IconName }[] = [
  { href: "/portal/donations", label: "My donations", hint: "Every gift, by year", icon: "card" },
  { href: "/portal/recurring", label: "Recurring giving", hint: "Change or pause", icon: "repeat" },
  { href: "/portal/receipts", label: "Tax receipts", hint: "For your tax return", icon: "file" },
  { href: "/portal/offline", label: "Offline giving", hint: "Cheque or cash", icon: "inbox" },
  { href: "/portal/volunteer", label: "Volunteer", hint: "Find a shift", icon: "hand" },
];

// Shades for the contribution bar, darkest for the largest area. "Not specified" is always grey.
const SHADES = ["#0b5e36", "#22914f", "#45ad73", "#7cc99b", "#addfc0", "#d6efdf"];
const UNSPECIFIED = "#d1d5db";

const timeZone = "America/Toronto";
const monthOf = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone, month: "short" });
const dayOf = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone, day: "numeric" });

export default async function DashboardPage() {
  const donor = await requireDonor();
  const d = await apiGet<Dashboard>("/api/v1/dashboard/", await accessToken());
  const name = donor.firstName || "friend";

  return (
    <div className="space-y-5 sm:space-y-6">
      <Hero d={d} name={name} />

      <nav aria-label="Shortcuts" className="-mx-4 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden px-4 pb-1 sm:-mx-6 sm:px-6 xl:mx-0 xl:overflow-visible xl:px-0 xl:pb-0">
        <ul className="flex gap-3 xl:grid xl:grid-cols-5">
          {SHORTCUTS.map((s) => (
            <li key={s.href} className="w-[13.5rem] shrink-0 xl:w-auto">
              <Link
                href={s.href}
                className="group flex h-full items-center gap-3 rounded-xl border border-line bg-white px-4 py-3.5 shadow-card transition-colors hover:border-brand-300 hover:bg-brand-50/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50 focus-visible:ring-offset-2"
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700 group-hover:bg-brand-100">
                  <Icon name={s.icon} size={18} />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-semibold">{s.label}</span>
                  <span className="block truncate text-[12px] text-ink-muted">{s.hint}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <div className="grid gap-5 sm:gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <RecentActivity donations={d.recent_donations} />
        <ContributionAreas impact={d.impact} />
      </div>

      <div className="grid gap-5 sm:gap-6 md:grid-cols-2 xl:grid-cols-3">
        <section className="card card-pad">
          <SectionHead title="Upcoming events" action={<MoreLink href="/portal/events">Calendar</MoreLink>} />
          {d.events.length ? (
            <ul className="space-y-4">
              {d.events.map((e) => (
                <li key={e.id}>
                  <Link href={`/portal/events?month=${e.starts_at.slice(0, 7)}#event-${e.id}`} className="group flex gap-3.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50">
                    <DateTile iso={e.starts_at} />
                    <span className="min-w-0 pt-0.5">
                      <span className="block font-semibold group-hover:text-brand-700">{e.name}</span>
                      <span className="block text-[13px] text-ink-muted">{period(e.starts_at, e.ends_at)}</span>
                      {e.location && <span className="mt-0.5 flex items-center gap-1 text-[13px] text-ink-muted"><Icon name="pin" size={13} />{e.location}</span>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Quiet>No events are scheduled right now.</Quiet>
          )}
        </section>

        <section className="card card-pad">
          <SectionHead title="Your next shift" action={<MoreLink href="/portal/volunteer">Volunteer</MoreLink>} />
          {d.next_shift ? (
            <div className="flex gap-3.5">
              <DateTile iso={d.next_shift.starts_at} />
              <div className="min-w-0 pt-0.5">
                <p className="font-semibold">{d.next_shift.job}</p>
                <p className="text-[13px] text-ink-muted">{d.next_shift.event}</p>
                <p className="text-[13px] text-ink-muted">{time(d.next_shift.starts_at)} – {time(d.next_shift.ends_at)}</p>
              </div>
            </div>
          ) : (
            <div>
              <Quiet>You haven't signed up for a shift yet.</Quiet>
              <Link href="/portal/volunteer" className="btn-secondary btn-sm mt-4">
                <Icon name="hand" size={15} /> Find a shift
              </Link>
            </div>
          )}
        </section>

        <section className="card card-pad md:col-span-2 xl:col-span-1">
          <SectionHead title="Causes you support" action={<MoreLink href="/portal/organizations">Organizations</MoreLink>} />
          {d.causes.length ? (
            <ul className="flex flex-wrap gap-2">
              {d.causes.map((c) => (
                <li key={c} className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-[13px] font-medium text-brand-900">
                  <Icon name="heart" size={13} className="text-brand-700" />
                  {c}
                </li>
              ))}
            </ul>
          ) : (
            <Quiet>The organizations you give to will show here.</Quiet>
          )}
        </section>
      </div>
    </div>
  );
}

function Hero({ d, name }: { d: Dashboard; name: string }) {
  const given = d.giving_current_year_cents;
  const last = d.giving_prior_year_cents;
  const monthly = d.recurring.active > 0;
  return (
    <section className="relative overflow-hidden rounded-2xl bg-brand-900 text-white shadow-lift">
      {/* A quiet echo of the logo's heart, cropped by the panel edge */}
      <svg aria-hidden="true" viewBox="0 0 24 24" className="pointer-events-none absolute -right-16 -top-10 h-80 w-80 text-white/[0.05] sm:-right-10 sm:h-96 sm:w-96" fill="currentColor">
        <path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z" />
      </svg>

      <div className="relative grid gap-8 p-6 sm:p-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end lg:p-10">
        <div className="min-w-0">
          <p className="text-[15px] text-brand-100">Welcome back, {name}.</p>
          <h1 className="mt-3 max-w-[18ch] text-[30px] font-bold leading-[1.1] tracking-[-0.025em] text-white sm:text-[40px] lg:text-[46px]">
            {given > 0 ? (
              <>
                You've given <span className="num whitespace-nowrap">{money(given)}</span> so far in {d.year}.
              </>
            ) : (
              <>Your {d.year} giving starts with one gift.</>
            )}
          </h1>
          <dl className="mt-6 flex flex-wrap gap-x-8 gap-y-3 text-[14px]">
            <div>
              <dt className="text-brand-200">In {d.year - 1}</dt>
              <dd className="num mt-0.5 text-[17px] font-semibold">
                <Link href={`/portal/donations?year=${d.year - 1}`} className="rounded hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60">{money(last)}</Link>
              </dd>
            </div>
            <div>
              <dt className="text-brand-200">Monthly giving</dt>
              <dd className="mt-0.5 text-[17px] font-semibold">
                {monthly ? (
                  <Link href="/portal/recurring" className="rounded hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60">
                    <span className="num">{money(d.recurring.monthly_cents)}</span>
                    <span className="text-[14px] font-normal text-brand-100"> from {plural(d.recurring.active, "plan")}</span>
                  </Link>
                ) : (
                  <span className="text-[14px] font-normal text-brand-100">None set up</span>
                )}
              </dd>
            </div>
          </dl>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row lg:flex-col lg:items-stretch">
          <Link href="/portal/give" className="btn h-11 bg-white px-6 text-[15px] font-semibold text-brand-900 hover:bg-brand-50 focus-visible:ring-white/70 focus-visible:ring-offset-brand-900">
            <Icon name="heart" size={17} strokeWidth={2} /> {given > 0 ? "Give now" : "Make your first gift"}
          </Link>
          {!monthly && (
            <Link href="/portal/give?frequency=monthly" className="btn h-11 border border-white/25 px-6 text-white hover:bg-white/10 focus-visible:ring-white/70 focus-visible:ring-offset-brand-900">
              <Icon name="repeat" size={16} /> Give monthly
            </Link>
          )}
          {monthly && (
            <Link href={`/portal/donations?year=${d.year}`} className="btn h-11 border border-white/25 px-6 text-white hover:bg-white/10 focus-visible:ring-white/70 focus-visible:ring-offset-brand-900">
              <Icon name="card" size={16} /> See {d.year} gifts
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}

function RecentActivity({ donations }: { donations: Donation[] }) {
  return (
    <section className="card min-w-0 overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-5 sm:px-6">
        <h2 className="text-[16px] font-semibold">Recent gifts</h2>
        <MoreLink href="/portal/donations">All donations</MoreLink>
      </div>
      {donations.length ? (
        <ul className="divide-y divide-line/80 border-t border-line/80">
          {donations.map((g) => {
            const detail = [g.donate_to, g.donation_type].filter((v) => v && v !== giftName(g)).join(", ");
            return (
              <li key={g.id} className="flex items-center gap-3 px-5 py-3.5 sm:gap-4 sm:px-6">
                <span className="hidden h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700 sm:grid">
                  <Icon name="heart" size={16} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{giftName(g)}</p>
                  <p className="truncate text-[12.5px] text-ink-muted">
                    {date(g.date)}
                    {detail && <span className="hidden sm:inline">, {detail}</span>}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-4">
                  <span className="num text-right font-semibold">
                    {money(g.amount_cents, { cents: true })}
                    {g.refunded_cents > 0 && <span className="block text-[12px] font-normal text-ink-muted">{money(g.refunded_cents, { cents: true })} refunded</span>}
                  </span>
                  <span className="sm:w-[7.5rem] sm:text-right">
                    <StatusBadge status={g.status} />
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty icon="heart" title="No gifts yet" action={<Link href="/portal/give" className="btn-primary">Make your first gift</Link>}>
          Your gifts and their receipts will be listed here.
        </Empty>
      )}
    </section>
  );
}

function ContributionAreas({ impact }: { impact: Dashboard["impact"] }) {
  const total = impact.reduce((sum, i) => sum + i.total_cents, 0);
  let shade = 0;
  const rows = [...impact]
    .sort((a, b) => b.total_cents - a.total_cents)
    .map((i) => ({ label: i.donation_type || "Not specified", cents: i.total_cents, color: i.donation_type ? SHADES[Math.min(shade++, SHADES.length - 1)]! : UNSPECIFIED }));
  return (
    <section className="card card-pad min-w-0">
      <SectionHead title="Where your gifts went" />
      {rows.length ? (
        <>
          <p className="-mt-2 text-[13px] text-ink-muted">
            <span className="num font-semibold text-ink">{money(total)}</span> over the last five years
          </p>
          <div className="mt-4 flex h-3 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={rows.map((r) => `${r.label} ${percent(r.cents, total)}%`).join(", ")}>
            {rows.map((r) => (
              <span key={r.label} style={{ flexGrow: r.cents, backgroundColor: r.color }} className="min-w-[4px]" />
            ))}
          </div>
          <ul className="mt-5 grid gap-3 text-[13.5px] md:grid-cols-2 md:gap-x-10 xl:grid-cols-1">
            {rows.map((r) => (
              <li key={r.label} className="flex items-center gap-2.5">
                <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: r.color }} />
                <span className="min-w-0 flex-1 truncate">{r.label}</span>
                <span className="num text-ink-muted">{percent(r.cents, total)}%</span>
                <span className="num w-16 text-right font-semibold">{money(r.cents)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-5 border-t border-line pt-4">
            <MoreLink href="/portal/impact">See your impact</MoreLink>
          </div>
        </>
      ) : (
        <Quiet>After your first gift, you'll see how your giving is split across Zakat, Sadaqah and other areas.</Quiet>
      )}
    </section>
  );
}

function DateTile({ iso }: { iso: string }) {
  return (
    <span className="flex h-14 w-12 shrink-0 flex-col items-center justify-center rounded-lg border border-line bg-canvas leading-none">
      <span className="text-[11px] font-semibold text-sun-700">{monthOf(iso)}</span>
      <span className="num mt-1 text-[19px] font-bold">{dayOf(iso)}</span>
    </span>
  );
}

function SectionHead({ title, action }: { title: string; action?: React.ReactNode }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <h2 className="text-[16px] font-semibold">{title}</h2>
      {action}
    </div>
  );
}

function Quiet({ children }: { children: React.ReactNode }) {
  return <p className="text-[13.5px] leading-relaxed text-ink-muted">{children}</p>;
}
