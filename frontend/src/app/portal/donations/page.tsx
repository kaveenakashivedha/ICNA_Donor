import Link from "next/link";
import type { Metadata } from "next";
import type { Prisma } from "@prisma/client";
import { db } from "~/server/db";
import { requireDonor } from "~/server/auth";
import { yearRange } from "~/server/queries";
import { Empty, Icon, OrgMark, PageHeader, Pager, StatusBadge } from "~/components/ui";
import { METHOD_LABEL, date, money } from "~/lib/format";
import { param, qs, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "My donations" };

const PAGE_SIZE = 15;

export default async function DonationsPage({ searchParams }: { searchParams: SearchParams }) {
  const donor = await requireDonor();
  const sp = await searchParams;
  const year = Number(param(sp, "year")) || undefined;
  const org = Number(param(sp, "org")) || undefined;
  const ref = param(sp, "ref");
  const page = Math.max(1, Number(param(sp, "page")) || 1);

  const where: Prisma.DonationWhereInput = {
    donorId: donor.id,
    status: { in: ["SUCCEEDED", "REFUNDED", "PENDING_REVIEW"] },
    ...(year ? { receivedAt: yearRange(year) } : {}),
    ...(org ? { organizationId: org } : {}),
  };
  const [donations, count, sum, orgs, first] = await Promise.all([
    db.donation.findMany({
      where,
      orderBy: { receivedAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { organization: true, campaign: true, designation: true, receipt: true, plan: true },
    }),
    db.donation.count({ where }),
    db.donation.aggregate({ where: { ...where, status: "SUCCEEDED" }, _sum: { amountCents: true, feeCoveredCents: true } }),
    db.organization.findMany({ where: { donations: { some: { donorId: donor.id } } }, orderBy: { name: "asc" } }),
    db.donation.findFirst({ where: { donorId: donor.id }, orderBy: { receivedAt: "asc" }, select: { receivedAt: true } }),
  ]);
  const thisYear = new Date().getFullYear();
  const years = Array.from({ length: thisYear - (first?.receivedAt.getFullYear() ?? thisYear) + 1 }, (_, i) => thisYear - i);
  const total = (sum._sum.amountCents ?? 0) + (sum._sum.feeCoveredCents ?? 0);

  return (
    <>
      <PageHeader
        title="My donations"
        description="Every gift you've made through Kindred, across all organizations. Records are kept by each organization and can't be edited here."
        actions={
          <Link href="/portal/give" className="btn-primary">
            <Icon name="heart" size={16} /> Give now
          </Link>
        }
      />

      <form className="card mb-4 flex flex-wrap items-end gap-3 p-4" action="/portal/donations">
        <div className="w-40">
          <label htmlFor="year" className="label">Year</label>
          <select id="year" name="year" defaultValue={year ?? ""} className="input">
            <option value="">All years</option>
            {years.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>
        <div className="w-60">
          <label htmlFor="org" className="label">Organization</label>
          <select id="org" name="org" defaultValue={org ?? ""} className="input">
            <option value="">All organizations</option>
            {orgs.map((o) => (
              <option key={o.id} value={o.id}>{o.name}</option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn-secondary">Apply</button>
        {(year || org) && <Link href="/portal/donations" className="btn-ghost">Clear</Link>}
        <p className="num ml-auto text-[13px] text-ink-muted">
          <span className="font-semibold text-ink">{money(total, { cents: true })}</span> completed · {count} records
        </p>
      </form>

      <div className="table-wrap">
        {donations.length ? (
          <>
            <div className="table-scroll">
              <table className="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Organization & program</th>
                    <th>Designation</th>
                    <th>Payment</th>
                    <th className="text-right">Amount</th>
                    <th>Status</th>
                    <th>Receipt</th>
                  </tr>
                </thead>
                <tbody>
                  {donations.map((d) => (
                    <tr key={d.id} className={d.reference === ref ? "bg-brand-50/60" : undefined}>
                      <td className="whitespace-nowrap">
                        <p>{date(d.receivedAt)}</p>
                        <p className="font-mono text-[11px] text-ink-faint">{d.reference}</p>
                      </td>
                      <td>
                        <div className="flex items-center gap-3">
                          <OrgMark org={d.organization} size={30} />
                          <div className="min-w-0">
                            <p className="font-medium">{d.organization.name}</p>
                            <p className="text-[12px] text-ink-muted">{d.campaign?.title ?? "Where it's needed most"}</p>
                          </div>
                        </div>
                      </td>
                      <td className="text-ink-soft">{d.designation.name}</td>
                      <td className="whitespace-nowrap text-ink-soft">
                        {d.cardLast4 ? `${d.cardBrand} •••• ${d.cardLast4}` : METHOD_LABEL[d.method]}
                        {d.plan && <p className="text-[11px] text-ink-muted">Recurring</p>}
                      </td>
                      <td className="num whitespace-nowrap text-right font-medium">{money(d.amountCents + d.feeCoveredCents, { cents: true })}</td>
                      <td><StatusBadge status={d.status} /></td>
                      <td>
                        {d.receipt?.status === "ISSUED" ? (
                          <Link href={`/portal/receipts/${d.receipt.number}`} className="link inline-flex items-center gap-1 text-[13px]">
                            <Icon name="file" size={14} /> View
                          </Link>
                        ) : d.receipt?.status === "VOIDED" ? (
                          <span className="text-[12px] text-ink-muted">Voided</span>
                        ) : (
                          <span className="text-[12px] text-ink-faint">{d.status === "PENDING_REVIEW" ? "After review" : "—"}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={page} pages={Math.ceil(count / PAGE_SIZE)} hrefFor={(p) => `/portal/donations${qs({ year, org, page: p })}`} />
          </>
        ) : (
          <Empty icon="card" title="No donations found" action={<Link href="/portal/give" className="btn-primary">Make a gift</Link>}>
            {year || org ? "Try a different year or organization." : "When you give, every gift will be listed here."}
          </Empty>
        )}
      </div>
    </>
  );
}
