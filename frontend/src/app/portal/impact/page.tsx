import Link from "next/link";
import type { Metadata } from "next";
import { db } from "~/server/db";
import { requireDonor } from "~/server/auth";
import { donorImpact, donorTotals } from "~/server/queries";
import { CATEGORY_ICON, Empty, Icon, OrgMark, PageHeader, Stat } from "~/components/ui";
import { CATEGORY_LABEL, hoursBetween, money, percent } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Impact" };

export default async function ImpactPage({ searchParams }: { searchParams: SearchParams }) {
  const donor = await requireDonor();
  const sp = await searchParams;
  const thisYear = new Date().getFullYear();
  const yearParam = param(sp, "year");
  const year = yearParam === "all" ? undefined : Number(yearParam) || thisYear;
  const [impact, totals, shifts, campaigns] = await Promise.all([
    donorImpact(donor.id, year),
    donorTotals(donor.id, thisYear),
    db.shiftSignup.findMany({ where: { donorId: donor.id, status: "ATTENDED" }, include: { shift: true } }),
    db.donation.findMany({ where: { donorId: donor.id, status: "SUCCEEDED", campaignId: { not: null } }, distinct: ["campaignId"], select: { campaignId: true } }),
  ]);
  const hours = Math.round(shifts.reduce((s, x) => s + hoursBetween(x.shift.startsAt, x.shift.endsAt), 0));
  const total = impact.categories.reduce((s, c) => s + c.total, 0);
  const max = impact.categories[0]?.total ?? 0;
  const tabs = [thisYear, thisYear - 1, "all"] as const;

  return (
    <>
      <PageHeader title="Your impact" description="Where your giving goes, by cause and by organization." />
      <div className="grid gap-4 md:grid-cols-3">
        <Stat label="Lifetime giving" icon="heart" value={money(totals.lifetime)} sub={`${totals.lifetimeCount} gifts`} />
        <Stat label="Campaigns supported" icon="megaphone" value={campaigns.length} sub="Across every organization" />
        <Stat label="Volunteer hours" icon="hand" value={hours} sub={`${shifts.length} shifts attended`} href="/portal/volunteer" linkLabel="Find a shift" />
      </div>

      <nav className="mt-8 flex gap-1" aria-label="Period">
        {tabs.map((t) => {
          const active = t === "all" ? year === undefined : year === t;
          return (
            <Link key={t} href={`/portal/impact?year=${t}`} aria-current={active ? "page" : undefined} className={`btn btn-sm ${active ? "bg-brand-700 text-white" : "btn-secondary"}`}>
              {t === "all" ? "All time" : t}
            </Link>
          );
        })}
      </nav>

      {total ? (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <section className="card card-pad">
            <h2 className="text-[15px] font-semibold">By cause</h2>
            <ul className="mt-5 space-y-4">
              {impact.categories.map((c) => (
                <li key={c.category}>
                  <div className="flex items-center gap-3 text-[13px]">
                    <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-50 text-brand-700">
                      <Icon name={CATEGORY_ICON[c.category] ?? "heart"} size={16} />
                    </span>
                    <span className="flex-1 font-medium">{CATEGORY_LABEL[c.category] ?? c.category}</span>
                    <span className="num font-semibold">{money(c.total)}</span>
                    <span className="num w-10 text-right text-ink-muted">{percent(c.total, total)}%</span>
                  </div>
                  <div className="ml-11 mt-2 h-2 overflow-hidden rounded-full bg-mist">
                    <div className="h-full rounded-full bg-brand-600" style={{ width: `${percent(c.total, max)}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
          <section className="card card-pad">
            <h2 className="text-[15px] font-semibold">By organization</h2>
            <ul className="mt-5 divide-y divide-line">
              {impact.organizations.map((o) => (
                <li key={o.org.id} className="flex items-center gap-3 py-3 text-[13px]">
                  <OrgMark org={o.org} size={36} />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{o.org.name}</p>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-mist">
                      <div className="h-full rounded-full" style={{ width: `${percent(o.total, total)}%`, backgroundColor: o.org.color }} />
                    </div>
                  </div>
                  <div className="num text-right">
                    <p className="font-semibold">{money(o.total)}</p>
                    <p className="text-[12px] text-ink-muted">{o.count} gifts</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : (
        <div className="card mt-4">
          <Empty icon="leaf" title="Nothing for this period" action={<Link href="/portal/give" className="btn-primary">Make a gift</Link>}>
            Gifts you make will be grouped by cause and organization here.
          </Empty>
        </div>
      )}
    </>
  );
}
