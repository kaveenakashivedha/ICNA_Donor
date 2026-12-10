import Link from "next/link";
import type { Metadata } from "next";
import { db } from "~/server/db";
import { FINANCE, orgScope, requireStaff } from "~/server/auth";
import { generateStatementsAction } from "~/app/actions/staff";
import { Empty, Flash, PageHeader, Stat, StatusBadge } from "~/components/ui";
import { date, money } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Receipts & statements" };

export default async function StaffReceiptsPage({ searchParams }: { searchParams: SearchParams }) {
  const staff = await requireStaff(FINANCE);
  const sp = await searchParams;
  const scope = orgScope(staff);
  const year = new Date().getFullYear();
  const [receipts, statements, issued, voided, missing, orgs] = await Promise.all([
    db.taxReceipt.findMany({ where: scope, orderBy: { issuedAt: "desc" }, take: 25, include: { donor: true, organization: true, donation: true } }),
    db.annualStatement.groupBy({ by: ["year", "organizationId"], where: scope, _count: { _all: true }, _sum: { totalCents: true }, orderBy: [{ year: "desc" }] }),
    db.taxReceipt.count({ where: { ...scope, status: "ISSUED", issuedAt: { gte: new Date(year, 0, 1) } } }),
    db.taxReceipt.count({ where: { ...scope, status: "VOIDED" } }),
    db.donation.count({ where: { ...scope, status: "SUCCEEDED", receipt: null, designation: { taxDeductible: true } } }),
    db.organization.findMany({ where: staff.organizationId ? { id: staff.organizationId } : {}, orderBy: { name: "asc" } }),
  ]);
  const orgName = new Map(orgs.map((o) => [o.id, o.name]));

  return (
    <>
      <PageHeader title="Receipts & statements" description="Gift receipts are issued automatically when a tax-deductible gift completes. Statements summarize a donor's year per organization." />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <div className="grid gap-4 md:grid-cols-3">
        <Stat label={`Receipts issued in ${year}`} icon="file" value={issued.toLocaleString("en-US")} />
        <Stat label="Voided receipts" icon="x" value={voided} sub="After refunds or corrections" />
        <Stat label="Missing receipts" icon="alert" value={missing} tone={missing ? "amber" : "green"} sub="Completed deductible gifts without one" href={missing ? "/staff/donations?status=SUCCEEDED" : undefined} linkLabel="Find them" />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_1.4fr]">
        <section className="card card-pad">
          <h2 className="text-[15px] font-semibold">Issue yearly statements</h2>
          <p className="mt-1 text-[13px] text-ink-muted">Creates or refreshes one statement per donor per organization and notifies each donor. Safe to run more than once.</p>
          <form action={generateStatementsAction} className="mt-4 flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="year" className="label">Year</label>
              <select id="year" name="year" defaultValue={year - 1} className="input w-28">
                {[year, year - 1, year - 2].map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>
            {!staff.organizationId && (
              <div>
                <label htmlFor="organizationId" className="label">Organization</label>
                <select id="organizationId" name="organizationId" className="input w-56">
                  <option value="">All organizations</option>
                  {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </div>
            )}
            <button className="btn-primary">Generate statements</button>
          </form>
          {statements.length > 0 && (
            <table className="table mt-6">
              <thead>
                <tr><th>Year</th><th>Organization</th><th className="text-right">Statements</th><th className="text-right">Total</th></tr>
              </thead>
              <tbody>
                {statements.map((s) => (
                  <tr key={`${s.year}-${s.organizationId}`}>
                    <td>{s.year}</td>
                    <td>{orgName.get(s.organizationId) ?? "—"}</td>
                    <td className="num text-right">{s._count._all}</td>
                    <td className="num text-right">{money(s._sum.totalCents ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="table-wrap">
          <h2 className="px-5 pt-5 text-[15px] font-semibold">Latest receipts</h2>
          {receipts.length ? (
            <div className="table-scroll mt-3">
              <table className="table">
                <tbody>
                  {receipts.map((r) => (
                    <tr key={r.id}>
                      <td><Link href={`/staff/receipts/${r.number}`} className="font-mono text-[12px] text-brand-700 hover:underline">{r.number}</Link></td>
                      <td>{r.donor.firstName} {r.donor.lastName}<p className="text-[12px] text-ink-muted">{r.organization.name}</p></td>
                      <td className="whitespace-nowrap text-ink-muted">{date(r.issuedAt)}</td>
                      <td className="num text-right">{money(r.amountCents, { cents: true })}</td>
                      <td><StatusBadge status={r.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty icon="file" title="No receipts yet" />
          )}
        </section>
      </div>
    </>
  );
}
