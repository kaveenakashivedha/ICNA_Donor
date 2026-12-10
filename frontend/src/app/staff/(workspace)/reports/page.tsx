import Link from "next/link";
import type { Metadata } from "next";
import { db } from "~/server/db";
import { FINANCE, orgScope, requireStaff } from "~/server/auth";
import { yearRange } from "~/server/queries";
import { Icon, PageHeader, Stat } from "~/components/ui";
import { CATEGORY_LABEL, METHOD_LABEL, money, percent } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Reports" };

function Bars({ rows }: { rows: { label: string; value: number; sub?: string }[] }) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  const total = rows.reduce((s, r) => s + r.value, 0);
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="flex items-baseline justify-between gap-3 text-[13px]">
            <span className="truncate font-medium">{r.label}{r.sub && <span className="ml-1 font-normal text-ink-muted">{r.sub}</span>}</span>
            <span className="num shrink-0"><span className="font-semibold">{money(r.value)}</span> <span className="text-ink-muted">· {percent(r.value, total)}%</span></span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-mist">
            <div className="h-full rounded-full bg-brand-600" style={{ width: `${percent(r.value, max)}%` }} />
          </div>
        </li>
      ))}
      {!rows.length && <li className="text-[13px] text-ink-muted">No gifts in this period.</li>}
    </ul>
  );
}

export default async function ReportsPage({ searchParams }: { searchParams: SearchParams }) {
  const staff = await requireStaff(FINANCE);
  const sp = await searchParams;
  const thisYear = new Date().getFullYear();
  const year = Number(param(sp, "year")) || thisYear;
  const where = { ...orgScope(staff), status: "SUCCEEDED" as const, receivedAt: yearRange(year) };
  const [gifts, donors, newDonors, retained, orgs, campaigns, designations] = await Promise.all([
    db.donation.findMany({ where, select: { amountCents: true, feeCoveredCents: true, processingFeeCents: true, method: true, source: true, receivedAt: true, organizationId: true, campaignId: true, designationId: true } }),
    db.donation.findMany({ where, distinct: ["donorId"], select: { donorId: true } }),
    db.donor.count({ where: { donations: { some: where }, NOT: { donations: { some: { ...orgScope(staff), status: "SUCCEEDED", receivedAt: { lt: new Date(year, 0, 1) } } } } } }),
    db.donor.count({ where: { AND: [{ donations: { some: where } }, { donations: { some: { ...orgScope(staff), status: "SUCCEEDED", receivedAt: yearRange(year - 1) } } }] } }),
    db.organization.findMany({ select: { id: true, name: true } }),
    db.campaign.findMany({ select: { id: true, title: true, category: true } }),
    db.designation.findMany({ select: { id: true, name: true, organizationId: true } }),
  ]);
  const lastYearDonors = await db.donation.findMany({ where: { ...orgScope(staff), status: "SUCCEEDED", receivedAt: yearRange(year - 1) }, distinct: ["donorId"], select: { donorId: true } });

  const amount = (g: (typeof gifts)[number]) => g.amountCents + g.feeCoveredCents;
  const total = gifts.reduce((s, g) => s + amount(g), 0);
  const fees = gifts.reduce((s, g) => s + g.processingFeeCents, 0);
  const group = <K,>(key: (g: (typeof gifts)[number]) => K, label: (k: K) => string) => {
    const map = new Map<K, number>();
    for (const g of gifts) map.set(key(g), (map.get(key(g)) ?? 0) + amount(g));
    return [...map.entries()].map(([k, value]) => ({ label: label(k), value })).sort((a, b) => b.value - a.value);
  };
  const orgName = new Map(orgs.map((o) => [o.id, o.name]));
  const campaignOf = new Map(campaigns.map((c) => [c.id, c]));
  const designationName = new Map(designations.map((d) => [d.id, `${d.name} · ${orgName.get(d.organizationId)}`]));
  const byMonth = Array.from({ length: 12 }, (_, m) => ({
    label: new Date(year, m, 1).toLocaleDateString("en-US", { month: "short" }),
    value: gifts.filter((g) => g.receivedAt.getMonth() === m).reduce((s, g) => s + amount(g), 0),
  }));
  const peak = Math.max(...byMonth.map((m) => m.value), 1);

  return (
    <>
      <PageHeader
        title="Reports"
        description={`Completed gifts in ${year}${staff.organization ? ` for ${staff.organization.name}` : " across all organizations"}.`}
        actions={
          <>
            <div className="flex gap-1">
              {[thisYear, thisYear - 1, thisYear - 2].map((y) => (
                <Link key={y} href={`/staff/reports?year=${y}`} aria-current={y === year ? "page" : undefined} className={`btn btn-sm ${y === year ? "bg-brand-700 text-white" : "btn-secondary"}`}>{y}</Link>
              ))}
            </div>
            <Link href={`/staff/reports/export?type=donations&year=${year}`} className="btn-secondary btn-sm"><Icon name="download" size={14} /> Gifts CSV</Link>
            <Link href="/staff/reports/export?type=donors" className="btn-secondary btn-sm"><Icon name="download" size={14} /> Donors CSV</Link>
          </>
        }
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Total raised" icon="trend" value={money(total)} sub={`${gifts.length} gifts`} />
        <Stat label="Average gift" icon="heart" value={money(gifts.length ? Math.round(total / gifts.length) : 0)} sub={`${money(fees)} in processing fees`} />
        <Stat label="Donors" icon="users" value={donors.length} sub={`${newDonors} first-time donors`} />
        <Stat label="Donor retention" icon="repeat" value={`${percent(retained, lastYearDonors.length)}%`} sub={`${retained} of ${lastYearDonors.length} gave again`} />
      </div>

      <section className="card card-pad mt-4">
        <h2 className="text-[15px] font-semibold">By month</h2>
        <div className="mt-6 flex h-44 items-end gap-2" role="img" aria-label={`Monthly totals for ${year}`}>
          {byMonth.map((m) => (
            <div key={m.label} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5" title={`${m.label}: ${money(m.value)}`}>
              <div className="w-full rounded-t bg-brand-600" style={{ height: `${Math.max(1, percent(m.value, peak))}%` }} />
              <span className="text-[11px] text-ink-muted">{m.label}</span>
            </div>
          ))}
        </div>
      </section>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {!staff.organizationId && (
          <section className="card card-pad"><h2 className="mb-4 text-[15px] font-semibold">By organization</h2><Bars rows={group((g) => g.organizationId, (k) => orgName.get(k) ?? "—")} /></section>
        )}
        <section className="card card-pad"><h2 className="mb-4 text-[15px] font-semibold">By campaign</h2><Bars rows={group((g) => g.campaignId, (k) => (k ? campaignOf.get(k)?.title ?? "—" : "General support")).slice(0, 8)} /></section>
        <section className="card card-pad"><h2 className="mb-4 text-[15px] font-semibold">By cause</h2><Bars rows={group((g) => (g.campaignId ? campaignOf.get(g.campaignId)?.category ?? "COMMUNITY" : "COMMUNITY"), (k) => CATEGORY_LABEL[k] ?? k)} /></section>
        <section className="card card-pad"><h2 className="mb-4 text-[15px] font-semibold">By designation</h2><Bars rows={group((g) => g.designationId, (k) => designationName.get(k) ?? "—").slice(0, 8)} /></section>
        <section className="card card-pad"><h2 className="mb-4 text-[15px] font-semibold">By channel & method</h2><Bars rows={group((g) => `${g.source}:${g.method}`, (k) => `${k.split(":")[0]!.toLowerCase()} · ${METHOD_LABEL[k.split(":")[1]!]}`)} /></section>
      </div>
    </>
  );
}
