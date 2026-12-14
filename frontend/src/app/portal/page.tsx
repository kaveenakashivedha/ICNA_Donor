import type { Metadata } from "next";
import Link from "next/link";
import { DonationTable } from "~/components/donation-table";
import { CardHeader, Empty, Icon, MoreLink, PageHeader, Stat, type IconName } from "~/components/ui";
import { apiGet } from "~/lib/api";
import { accessToken, requireDonor } from "~/lib/auth";
import { money, plural } from "~/lib/format";
import type { Dashboard } from "~/lib/giving";
import { period } from "~/lib/volunteering";

export const metadata: Metadata = { title: "Dashboard" };

const QUICK: { href: string; label: string; icon: IconName }[] = [
  { href: "/portal/give", label: "Give now", icon: "heart" },
  { href: "/portal/donations", label: "My donations", icon: "card" },
  { href: "/portal/recurring", label: "Recurring giving", icon: "repeat" },
  { href: "/portal/offline", label: "Offline giving", icon: "inbox" },
  { href: "/portal/receipts", label: "Tax receipts", icon: "file" },
  { href: "/portal/volunteer", label: "Volunteer", icon: "hand" },
];

export default async function DashboardPage() {
  const donor = await requireDonor();
  const d = await apiGet<Dashboard>("/api/v1/dashboard/", await accessToken());
  const none = <p className="text-[13px] text-ink-muted">This fills in after your first gift.</p>;
  return (
    <>
      <PageHeader title={`Welcome, ${donor.firstName || "friend"}!`} description="Thank you for making a difference in the lives of so many." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Stat label="Giving this year" icon="trend" value={money(d.giving_current_year_cents)} sub={`${d.year} total`} href={`/portal/donations?year=${d.year}`} linkLabel="View details" />
        <Stat label="Giving last year" icon="calendar" value={money(d.giving_prior_year_cents)} sub={`${d.year - 1} total`} href={`/portal/donations?year=${d.year - 1}`} linkLabel="View details" />
        <Stat label="Recurring giving" icon="repeat" value={<>{money(d.recurring.monthly_cents)} <span className="text-[14px] font-medium text-ink-muted">a month</span></>} sub={plural(d.recurring.active, "active gift")} href={d.recurring.active ? "/portal/recurring" : "/portal/give?frequency=monthly"} linkLabel={d.recurring.active ? "Manage" : "Set up"} />
      </div>
      <section className="card card-pad mt-4">
        <h2 className="text-[15px] font-semibold">Quick actions</h2>
        <div className="mt-4 flex flex-wrap gap-3">
          {QUICK.map((q, i) => (
            <Link key={q.href} href={q.href} className={i ? "btn-secondary" : "btn-primary"}><Icon name={q.icon} size={16} /> {q.label}</Link>
          ))}
        </div>
      </section>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <section className="card card-pad">
          <CardHeader title="My causes" icon="heart" />
          {d.causes.length ? <ul className="space-y-2">{d.causes.map((c) => <li key={c} className="rounded-lg bg-canvas px-3 py-2 text-[13px] font-medium">{c}</li>)}</ul> : none}
        </section>
        <section className="card card-pad">
          <CardHeader title="Contribution areas, last 5 years" icon="leaf" />
          {d.impact.length ? (
            <ul className="space-y-3 text-[13px]">
              {d.impact.map((i) => <li key={i.donation_type} className="flex justify-between"><span>{i.donation_type || "Not specified"}</span><span className="num font-semibold text-brand-800">{money(i.total_cents)}</span></li>)}
            </ul>
          ) : none}
        </section>
        <section className="card card-pad">
          <CardHeader title="Upcoming events" icon="calendar" action={<MoreLink href="/portal/events">Calendar</MoreLink>} />
          {d.events.length ? (
            <ul className="space-y-3 text-[13px]">
              {d.events.map((e) => <li key={e.id}><Link href={`/portal/events?month=${e.starts_at.slice(0, 7)}#event-${e.id}`} className="font-medium hover:text-brand-700">{e.name}</Link><p className="text-ink-muted">{period(e.starts_at, e.ends_at)}</p></li>)}
            </ul>
          ) : <p className="text-[13px] text-ink-muted">No events are scheduled.</p>}
        </section>
        <section className="card card-pad">
          <CardHeader title="Your next volunteer shift" icon="hand" action={<MoreLink href="/portal/volunteer">Volunteer</MoreLink>} />
          {d.next_shift ? (
            <div className="text-[13px]"><p className="font-medium">{d.next_shift.job}</p><p className="text-ink-muted">{d.next_shift.event}</p><p className="text-ink-muted">{period(d.next_shift.starts_at, d.next_shift.ends_at)}</p></div>
          ) : <p className="text-[13px] text-ink-muted">You have not joined a shift yet.</p>}
        </section>
      </div>
      <section className="table-wrap mt-4">
        <div className="flex items-center justify-between px-5 py-4">
          <h2 className="text-[15px] font-semibold">Recent activity</h2>
          <MoreLink href="/portal/donations">My donations</MoreLink>
        </div>
        {d.recent_donations.length ? <DonationTable donations={d.recent_donations} /> : <Empty icon="heart" title="No gifts yet" action={<Link href="/portal/give" className="btn-primary">Make your first gift</Link>} />}
      </section>
    </>
  );
}
