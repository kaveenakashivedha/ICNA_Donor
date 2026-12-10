import Link from "next/link";
import type { Metadata } from "next";
import { db } from "~/server/db";
import { requireDonor } from "~/server/auth";
import { activeCampaigns, donorImpact, donorTotals } from "~/server/queries";
import { Badge, CardHeader, CATEGORY_ICON, Empty, Icon, MoreLink, OrgMark, Stat, StatusBadge, type IconName } from "~/components/ui";
import { CATEGORY_LABEL, FREQUENCY_UNIT, date, greeting, money, percent } from "~/lib/format";

export const metadata: Metadata = { title: "Dashboard" };

const MONTHLY_FACTOR = { MONTHLY: 1, QUARTERLY: 1 / 3, ANNUALLY: 1 / 12 } as const;

const QUICK: { href: string; label: string; icon: IconName; primary?: boolean }[] = [
  { href: "/portal/give", label: "Give now", icon: "heart", primary: true },
  { href: "/portal/donations", label: "My donations", icon: "card" },
  { href: "/portal/receipts", label: "Tax receipts", icon: "file" },
  { href: "/portal/recurring", label: "Recurring giving", icon: "repeat" },
  { href: "/portal/profile#payment-methods", label: "Payment methods", icon: "card" },
];

export default async function DashboardPage() {
  const donor = await requireDonor();
  const year = new Date().getFullYear();
  const [totals, plans, impact, recent, campaigns, events, orgs] = await Promise.all([
    donorTotals(donor.id, year),
    db.recurringPlan.findMany({
      where: { donorId: donor.id, status: "ACTIVE" },
      include: { organization: true, campaign: true, designation: true, card: true },
      orderBy: { nextChargeAt: "asc" },
    }),
    donorImpact(donor.id, year),
    db.donation.findMany({
      where: { donorId: donor.id, status: { in: ["SUCCEEDED", "REFUNDED", "PENDING_REVIEW"] } },
      orderBy: { receivedAt: "desc" },
      take: 5,
      include: { organization: true, campaign: true, designation: true, receipt: true },
    }),
    activeCampaigns({ take: 3 }),
    db.event.findMany({
      where: { status: "PUBLISHED", startsAt: { gte: new Date() } },
      orderBy: { startsAt: "asc" },
      take: 2,
      include: { organization: true, rsvps: { where: { donorId: donor.id } } },
    }),
    db.organization.findMany({
      where: { OR: [{ donations: { some: { donorId: donor.id, status: "SUCCEEDED" } } }, { followers: { some: { donorId: donor.id } } }] },
      orderBy: { name: "asc" },
    }),
  ]);

  const monthly = Math.round(plans.reduce((sum, p) => sum + p.amountCents * MONTHLY_FACTOR[p.frequency], 0));
  const next = plans.find((p) => p.nextChargeAt);
  const impactTotal = impact.categories.reduce((s, c) => s + c.total, 0);

  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-bold sm:text-[28px]">
            {greeting()}, {donor.firstName || "friend"}!
          </h1>
          <p className="mt-1 text-ink-muted">Thank you for making a difference in the lives of so many.</p>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Stat label="Giving this year" icon="trend" value={money(totals.thisYear)} sub={`${year} year to date · ${totals.thisYearCount} gifts`} href={`/portal/donations?year=${year}`} linkLabel="View details" />
        <Stat label="Giving last year" icon="calendar" value={money(totals.lastYear)} sub={`${year - 1} total`} href={`/portal/donations?year=${year - 1}`} linkLabel="View details" />
        <Stat
          tone="amber"
          label="Monthly giving"
          icon="repeat"
          value={
            <>
              {money(monthly)} <span className="text-[15px] font-medium text-ink-muted">/ month</span>
            </>
          }
          sub={next?.nextChargeAt ? `Next: ${date(next.nextChargeAt)}` : "No recurring gifts yet"}
          href="/portal/recurring"
          linkLabel="Manage"
        />
      </div>

      <section className="card card-pad mt-4">
        <h2 className="text-[15px] font-semibold">Quick actions</h2>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:gap-3">
          {QUICK.map((q) => (
            <Link key={q.label} href={q.href} className={q.primary ? "btn-primary" : "btn-secondary"}>
              <Icon name={q.icon} size={16} />
              {q.label}
            </Link>
          ))}
        </div>
      </section>

      <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <section className="card card-pad flex flex-col">
          <CardHeader title="Upcoming donation" icon="calendar" />
          {next?.nextChargeAt ? (
            <>
              <p className="num text-[26px] font-bold leading-none">{money(next.amountCents)}</p>
              <p className="mt-2 text-[13px]">{date(next.nextChargeAt, "long")}</p>
              <p className="text-[13px] text-ink-muted">{next.campaign?.title ?? next.organization.name}</p>
              {next.card && <p className="num mt-2 text-[13px] text-ink-muted">{next.card.brand} •••• {next.card.last4}</p>}
              <div className="mt-3"><Badge tone="green">Scheduled</Badge></div>
              <div className="mt-auto pt-4">
                <Link href="/portal/recurring" className="btn-outline w-full">Manage donation</Link>
              </div>
            </>
          ) : (
            <Empty icon="repeat" title="No scheduled gifts" action={<Link href="/portal/give?frequency=MONTHLY" className="btn-outline btn-sm">Start monthly giving</Link>} />
          )}
        </section>

        <section className="card card-pad flex flex-col">
          <CardHeader title="Your impact" icon="leaf" action={<Badge tone="green">{year}</Badge>} />
          {impact.categories.length ? (
            <ul className="space-y-3">
              {impact.categories.slice(0, 4).map((c) => (
                <li key={c.category} className="flex items-center gap-3 text-[13px]">
                  <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-50 text-brand-700">
                    <Icon name={CATEGORY_ICON[c.category] ?? "heart"} size={16} />
                  </span>
                  <span className="flex-1">{CATEGORY_LABEL[c.category] ?? c.category}</span>
                  <span className="num font-semibold text-brand-800">{money(c.total)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-ink-muted">Your {year} impact will show here after your first gift this year.</p>
          )}
          <div className="mt-auto flex justify-end pt-4">
            <MoreLink href="/portal/impact">View full impact</MoreLink>
          </div>
        </section>

        <section className="card card-pad flex flex-col">
          <CardHeader title="Current campaigns" icon="megaphone" />
          <ul className="space-y-4">
            {campaigns.map((c) => (
              <li key={c.id}>
                <Link href={`/campaigns/${c.slug}`} className="block hover:text-brand-800">
                  <div className="flex items-baseline justify-between gap-2 text-[13px]">
                    <span className="truncate font-medium">{c.title}</span>
                    {c.goalCents && <span className="num text-ink-muted">{percent(c.raised, c.goalCents)}%</span>}
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-mist">
                    <div className="h-full rounded-full" style={{ width: `${c.goalCents ? percent(c.raised, c.goalCents) : 100}%`, backgroundColor: c.organization.color }} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-auto flex justify-end pt-4">
            <MoreLink href="/portal/campaigns">Explore campaigns</MoreLink>
          </div>
        </section>

        <section className="card card-pad flex flex-col">
          <CardHeader title="Upcoming events" icon="calendar" />
          {events.length ? (
            <ul className="space-y-4">
              {events.map((e) => (
                <li key={e.id} className="flex gap-3">
                  <span className="num grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-brand-50 text-center leading-none text-brand-800">
                    <span>
                      <span className="block text-[10px] font-semibold uppercase">{e.startsAt.toLocaleDateString("en-US", { month: "short" })}</span>
                      <span className="block text-[16px] font-bold">{e.startsAt.getDate()}</span>
                    </span>
                  </span>
                  <div className="min-w-0 text-[13px]">
                    <p className="font-medium leading-snug">{e.title}</p>
                    <p className="text-ink-muted">{date(e.startsAt, "long")}</p>
                    {e.rsvps.length ? <Badge tone="green" icon="check">Going</Badge> : <Link href={`/portal/events#event-${e.id}`} className="link text-[12px]">View event</Link>}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-ink-muted">No upcoming events right now.</p>
          )}
          <div className="mt-auto flex justify-end pt-4">
            <MoreLink href="/portal/events">View all events</MoreLink>
          </div>
        </section>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <section className="table-wrap">
          <div className="flex items-center justify-between px-5 pt-5">
            <h2 className="text-[15px] font-semibold">Recent activity</h2>
            <MoreLink href="/portal/donations">View all</MoreLink>
          </div>
          {recent.length ? (
            <div className="table-scroll mt-4">
              <table className="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Program</th>
                    <th className="text-right">Amount</th>
                    <th>Status</th>
                    <th className="text-center">Receipt</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((d) => (
                    <tr key={d.id}>
                      <td className="whitespace-nowrap text-ink-muted">{date(d.receivedAt)}</td>
                      <td>
                        <p className="font-medium">{d.campaign?.title ?? d.designation.name}</p>
                        <p className="text-[12px] text-ink-muted">{d.organization.name}</p>
                      </td>
                      <td className="num whitespace-nowrap text-right font-medium">{money(d.amountCents + d.feeCoveredCents, { cents: true })}</td>
                      <td><StatusBadge status={d.status} /></td>
                      <td className="text-center">
                        {d.receipt?.status === "ISSUED" ? (
                          <Link href={`/portal/receipts/${d.receipt.number}`} className="inline-grid h-8 w-8 place-items-center rounded-lg text-ink-muted hover:bg-mist hover:text-brand-700" aria-label={`Receipt ${d.receipt.number}`}>
                            <Icon name="file" size={16} />
                          </Link>
                        ) : (
                          <span className="text-ink-faint">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty icon="heart" title="No gifts yet" action={<Link href="/portal/give" className="btn-primary">Make your first gift</Link>}>
              Your gifts to every organization will show up here.
            </Empty>
          )}
        </section>

        <section className="card card-pad">
          <CardHeader title="Donated for" icon="building" action={<MoreLink href="/portal/organizations">View all</MoreLink>} />
          {orgs.length ? (
            <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 xl:grid-cols-3">
              {orgs.slice(0, 6).map((o) => (
                <li key={o.id}>
                  <Link href={`/portal/organizations#org-${o.id}`} className="flex flex-col items-center gap-2 rounded-xl p-2 text-center hover:bg-mist">
                    <OrgMark org={o} size={48} />
                    <span className="line-clamp-2 text-[12px] font-medium leading-tight">{o.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-ink-muted">Organizations you give to will appear here.</p>
          )}
          {impactTotal > 0 && (
            <p className="num mt-4 border-t border-line pt-4 text-[13px] text-ink-muted">
              {money(totals.lifetime)} given across {totals.lifetimeCount} gifts since you joined.
            </p>
          )}
        </section>
      </div>
    </>
  );
}
