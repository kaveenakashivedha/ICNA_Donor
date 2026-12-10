import Link from "next/link";
import type { Metadata } from "next";
import { db } from "~/server/db";
import { ADMIN, FINANCE, VOLUNTEER, orgScope, requireStaff } from "~/server/auth";
import { Flash, Icon, MoreLink, PageHeader, Stat, StatusBadge } from "~/components/ui";
import { ROLE_LABEL, date, money, percent } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Staff overview" };

export default async function StaffOverview({ searchParams }: { searchParams: SearchParams }) {
  const staff = await requireStaff();
  const sp = await searchParams;
  const scope = orgScope(staff);
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);
  const finance = FINANCE.includes(staff.role);
  const volunteer = VOLUNTEER.includes(staff.role);
  const admin = ADMIN.includes(staff.role);

  const [month, pending, plans, recent, series, events, shifts, failed] = await Promise.all([
    db.donation.aggregate({ where: { ...scope, status: "SUCCEEDED", receivedAt: { gte: monthStart } }, _sum: { amountCents: true, feeCoveredCents: true }, _count: { _all: true } }),
    db.donation.count({ where: { ...scope, status: "PENDING_REVIEW" } }),
    db.recurringPlan.findMany({ where: { ...scope, status: "ACTIVE" }, select: { amountCents: true, frequency: true } }),
    finance ? db.donation.findMany({ where: scope, orderBy: { receivedAt: "desc" }, take: 6, include: { donor: true, organization: true } }) : [],
    db.donation.findMany({ where: { ...scope, status: "SUCCEEDED", receivedAt: { gte: sixMonthsAgo } }, select: { amountCents: true, feeCoveredCents: true, receivedAt: true } }),
    db.event.findMany({ where: { ...scope, status: "PUBLISHED", startsAt: { gte: now } }, orderBy: { startsAt: "asc" }, take: 4, include: { _count: { select: { rsvps: true } } } }),
    db.volunteerShift.findMany({ where: { ...scope, status: "PUBLISHED", startsAt: { gte: now } }, include: { _count: { select: { signups: { where: { status: "SIGNED_UP" } } } } } }),
    db.outboxEvent.count({ where: { status: "FAILED" } }),
  ]);

  const monthly = Math.round(plans.reduce((s, p) => s + p.amountCents * (p.frequency === "MONTHLY" ? 1 : p.frequency === "QUARTERLY" ? 1 / 3 : 1 / 12), 0));
  const months = Array.from({ length: 6 }, (_, i) => new Date(now.getFullYear(), now.getMonth() - 5 + i, 1));
  const byMonth = months.map((m) => ({
    label: m.toLocaleDateString("en-US", { month: "short" }),
    total: series.filter((d) => d.receivedAt.getFullYear() === m.getFullYear() && d.receivedAt.getMonth() === m.getMonth()).reduce((s, d) => s + d.amountCents + d.feeCoveredCents, 0),
  }));
  const peak = Math.max(...byMonth.map((m) => m.total), 1);
  const openSlots = shifts.reduce((s, x) => s + Math.max(0, x.slots - x._count.signups), 0);

  return (
    <>
      <PageHeader title={`Welcome back, ${staff.name.split(" ")[0]}`} description={`${ROLE_LABEL[staff.role]} · ${staff.organization?.name ?? "all organizations"}`} />
      <Flash error={param(sp, "error")} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {finance && (
          <>
            <Stat label="Raised this month" icon="trend" value={money((month._sum.amountCents ?? 0) + (month._sum.feeCoveredCents ?? 0))} sub={`${month._count._all} completed gifts`} href="/staff/reports" linkLabel="Reports" />
            <Stat label="Awaiting review" icon="inbox" tone={pending ? "amber" : "white"} value={pending} sub="Offline gifts to approve" href="/staff/review" linkLabel="Review" />
            <Stat label="Recurring revenue" icon="repeat" value={money(monthly)} sub={`${plans.length} active plans · per month`} href="/staff/recurring" linkLabel="Plans" />
          </>
        )}
        {volunteer && (
          <>
            <Stat label="Upcoming events" icon="calendar" value={events.length} sub={events[0] ? `Next: ${date(events[0].startsAt)}` : "None scheduled"} href="/staff/events" linkLabel="Events" />
            <Stat label="Open volunteer spots" icon="hand" value={openSlots} sub={`Across ${shifts.length} upcoming shifts`} href="/staff/shifts" linkLabel="Rosters" />
          </>
        )}
        {admin && (
          <Stat label="Integration failures" icon="link" tone={failed ? "amber" : "green"} value={failed} sub={failed ? "Events that need a retry" : "All deliveries are healthy"} href="/staff/integrations" linkLabel="Integrations" />
        )}
      </div>

      {finance && (
        <div className="mt-4 grid gap-4 xl:grid-cols-[1fr_1.3fr]">
          <section className="card card-pad">
            <h2 className="text-[15px] font-semibold">Giving, last six months</h2>
            <div className="mt-6 flex h-48 items-end gap-3" role="img" aria-label="Monthly giving bar chart">
              {byMonth.map((m) => (
                <div key={m.label} className="flex h-full flex-1 flex-col items-center justify-end gap-2">
                  <span className="num text-[11px] text-ink-muted">{money(m.total)}</span>
                  <div className="w-full rounded-t-md bg-brand-600" style={{ height: `${Math.max(2, percent(m.total, peak))}%` }} />
                  <span className="text-[12px] text-ink-muted">{m.label}</span>
                </div>
              ))}
            </div>
          </section>
          <section className="table-wrap">
            <div className="flex items-center justify-between px-5 pt-5">
              <h2 className="text-[15px] font-semibold">Latest gifts</h2>
              <MoreLink href="/staff/donations">All donations</MoreLink>
            </div>
            <div className="table-scroll mt-3">
              <table className="table">
                <tbody>
                  {recent.map((d) => (
                    <tr key={d.id}>
                      <td>
                        <Link href={`/staff/donations/${d.reference}`} className="font-medium hover:text-brand-700">{d.donor.firstName} {d.donor.lastName}</Link>
                        <p className="text-[12px] text-ink-muted">{d.organization.name}</p>
                      </td>
                      <td className="whitespace-nowrap text-ink-muted">{date(d.receivedAt)}</td>
                      <td className="num text-right font-medium">{money(d.amountCents + d.feeCoveredCents, { cents: true })}</td>
                      <td><StatusBadge status={d.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {volunteer && events.length > 0 && (
        <section className="card card-pad mt-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-semibold">Coming up</h2>
            <MoreLink href="/staff/events">Manage events</MoreLink>
          </div>
          <ul className="mt-4 grid gap-3 md:grid-cols-2">
            {events.map((e) => (
              <li key={e.id}>
                <Link href={`/staff/events/${e.id}`} className="flex items-center gap-3 rounded-lg border border-line p-3 hover:bg-canvas">
                  <Icon name="calendar" size={18} className="text-brand-700" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{e.title}</span>
                    <span className="block text-[12px] text-ink-muted">{date(e.startsAt, "long")}</span>
                  </span>
                  <span className="num text-[13px] text-ink-muted">{e._count.rsvps} RSVPs</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
