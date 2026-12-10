import type { Metadata } from "next";
import { db } from "~/server/db";
import { FINANCE, orgScope, requireStaff } from "~/server/auth";
import { importPayoutAction, reconcilePayoutAction } from "~/app/actions/staff";
import { Empty, Flash, Icon, PageHeader, Stat, StatusBadge } from "~/components/ui";
import { date, money } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Reconciliation" };

export default async function ReconciliationPage({ searchParams }: { searchParams: SearchParams }) {
  const staff = await requireStaff(FINANCE);
  const sp = await searchParams;
  const scope = orgScope(staff);
  const [payouts, unsettled, orgs] = await Promise.all([
    db.payout.findMany({
      where: scope,
      orderBy: { arrivalDate: "desc" },
      take: 30,
      include: { organization: true, donations: { select: { amountCents: true, feeCoveredCents: true, status: true } } },
    }),
    db.donation.aggregate({ where: { ...scope, method: "CARD", status: "SUCCEEDED", payoutId: null }, _sum: { amountCents: true, feeCoveredCents: true }, _count: { _all: true } }),
    db.organization.findMany({ where: staff.organizationId ? { id: staff.organizationId } : { isActive: true }, orderBy: { name: "asc" } }),
  ]);
  const open = payouts.filter((p) => p.status !== "RECONCILED");

  return (
    <>
      <PageHeader title="Reconciliation" description="Match payment-provider payouts against the gift ledger. Payouts that don't match are flagged for follow-up." />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <div className="grid gap-4 md:grid-cols-3">
        <Stat label="Card gifts not yet paid out" icon="clock" value={money((unsettled._sum.amountCents ?? 0) + (unsettled._sum.feeCoveredCents ?? 0))} sub={`${unsettled._count._all} gifts`} />
        <Stat label="Payouts to reconcile" icon="scale" value={open.filter((p) => p.status === "PENDING").length} tone={open.length ? "amber" : "green"} />
        <Stat label="Discrepancies" icon="alert" value={open.filter((p) => p.status === "DISCREPANCY").length} />
      </div>

      <section className="card card-pad mt-6">
        <h2 className="text-[15px] font-semibold">Import payout</h2>
        <p className="mt-1 text-[13px] text-ink-muted">Pulls the next payout from the payment provider and attaches the settled card gifts it covers.</p>
        <form action={importPayoutAction} className="mt-4 flex flex-wrap items-end gap-3">
          {!staff.organizationId && (
            <div>
              <label htmlFor="organizationId" className="label">Organization</label>
              <select id="organizationId" name="organizationId" className="input w-64">
                {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </div>
          )}
          <button className="btn-secondary"><Icon name="download" size={15} /> Import payout</button>
        </form>
      </section>

      <section className="table-wrap mt-6">
        {payouts.length ? (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Payout</th>
                  <th>Arrival</th>
                  <th className="text-right">Gross</th>
                  <th className="text-right">Fees</th>
                  <th className="text-right">Net</th>
                  <th className="text-right">Ledger</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {payouts.map((p) => {
                  const ledger = p.donations.filter((d) => d.status === "SUCCEEDED").reduce((s, d) => s + d.amountCents + d.feeCoveredCents, 0);
                  const diff = p.grossCents - ledger;
                  return (
                    <tr key={p.id}>
                      <td>
                        <p className="font-mono text-[12px]">{p.reference}</p>
                        <p className="text-[12px] text-ink-muted">{p.organization.name} · {p.donations.length} gifts</p>
                      </td>
                      <td className="whitespace-nowrap">{date(p.arrivalDate)}</td>
                      <td className="num text-right">{money(p.grossCents, { cents: true })}</td>
                      <td className="num text-right text-ink-muted">{money(p.feesCents, { cents: true })}</td>
                      <td className="num text-right font-medium">{money(p.netCents, { cents: true })}</td>
                      <td className={`num text-right ${diff ? "font-semibold text-red-700" : ""}`}>
                        {money(ledger, { cents: true })}
                        {diff !== 0 && <p className="text-[11px]">{diff > 0 ? "+" : ""}{money(diff, { cents: true })} difference</p>}
                      </td>
                      <td>
                        <StatusBadge status={p.status} />
                        {p.note && <p className="mt-1 max-w-[180px] text-[11px] text-ink-muted">{p.note}</p>}
                      </td>
                      <td className="text-right">
                        {p.status !== "RECONCILED" && (
                          <form action={reconcilePayoutAction} className="flex items-center justify-end gap-2">
                            <input type="hidden" name="payoutId" value={p.id} />
                            {diff !== 0 && <input name="note" className="input h-8 w-40 text-[12px]" placeholder="Discrepancy note" />}
                            <button className="btn-secondary btn-sm">{diff === 0 ? "Reconcile" : "Flag"}</button>
                          </form>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty icon="scale" title="No payouts yet">Import a payout to start reconciling.</Empty>
        )}
      </section>
    </>
  );
}
