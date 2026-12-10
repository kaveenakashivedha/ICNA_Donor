import Link from "next/link";
import type { Metadata } from "next";
import { db } from "~/server/db";
import { requireDonor } from "~/server/auth";
import { Badge, Empty, Icon, OrgMark, PageHeader, StatusBadge } from "~/components/ui";
import { date, money } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "My receipts" };

export default async function ReceiptsPage({ searchParams }: { searchParams: SearchParams }) {
  const donor = await requireDonor();
  const sp = await searchParams;
  const [statements, receipts] = await Promise.all([
    db.annualStatement.findMany({ where: { donorId: donor.id }, orderBy: [{ year: "desc" }, { issuedAt: "desc" }], include: { organization: true } }),
    db.taxReceipt.findMany({ where: { donorId: donor.id }, orderBy: { issuedAt: "desc" }, include: { organization: true, donation: { include: { campaign: true } } } }),
  ]);
  const years = [...new Set(receipts.map((r) => r.donation.receivedAt.getFullYear()))].sort((a, b) => b - a);
  const year = Number(param(sp, "year")) || years[0];
  const shown = receipts.filter((r) => r.donation.receivedAt.getFullYear() === year);

  return (
    <>
      <PageHeader title="My receipts" description="Official tax receipts for each gift and a yearly statement from every organization you support." />

      <section className="mb-8">
        <h2 className="mb-3 text-[15px] font-semibold">Yearly giving statements</h2>
        {statements.length ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {statements.map((s) => (
              <Link key={s.id} href={`/portal/receipts/${s.number}`} className="card flex items-center gap-4 p-4 transition-shadow hover:shadow-lift">
                <OrgMark org={s.organization} size={42} />
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-medium text-ink-muted">{s.year} statement</p>
                  <p className="truncate font-semibold">{s.organization.name}</p>
                  <p className="num text-[13px] text-ink-muted">{money(s.totalCents)} · {s.giftCount} gifts</p>
                </div>
                <Icon name="download" size={18} className="text-brand-700" />
              </Link>
            ))}
          </div>
        ) : (
          <div className="card p-5 text-[13px] text-ink-muted">Statements are issued by each organization after the year ends. They'll appear here automatically.</div>
        )}
      </section>

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[15px] font-semibold">Gift receipts</h2>
          {years.length > 1 && (
            <nav className="flex gap-1" aria-label="Receipt year">
              {years.map((y) => (
                <Link key={y} href={`/portal/receipts?year=${y}`} aria-current={y === year ? "page" : undefined} className={`btn-sm btn ${y === year ? "bg-brand-700 text-white" : "btn-secondary"}`}>
                  {y}
                </Link>
              ))}
            </nav>
          )}
        </div>
        <div className="table-wrap">
          {shown.length ? (
            <div className="table-scroll">
              <table className="table">
                <thead>
                  <tr>
                    <th>Receipt</th>
                    <th>Organization</th>
                    <th>Gift date</th>
                    <th className="text-right">Amount</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.id}>
                      <td className="font-mono text-[12px]">{r.number}</td>
                      <td>
                        <p className="font-medium">{r.organization.name}</p>
                        <p className="text-[12px] text-ink-muted">{r.donation.campaign?.title ?? "General support"}</p>
                      </td>
                      <td className="whitespace-nowrap">{date(r.donation.receivedAt)}</td>
                      <td className="num text-right font-medium">{money(r.amountCents, { cents: true })}</td>
                      <td>{r.status === "ISSUED" ? <Badge tone="green" icon="check">Issued</Badge> : <StatusBadge status={r.status} />}</td>
                      <td className="text-right">
                        <Link href={`/portal/receipts/${r.number}`} className="btn-secondary btn-sm">
                          <Icon name="file" size={14} /> Open
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty icon="file" title="No receipts yet">Each tax-deductible gift gets its own receipt the moment it completes.</Empty>
          )}
        </div>
        {shown.length > 0 && <p className="mt-3 text-[12px] text-ink-muted">Showing {shown.length} receipts for gifts made in {year}.</p>}
      </section>
    </>
  );
}
