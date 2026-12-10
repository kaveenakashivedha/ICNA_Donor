import Link from "next/link";
import type { Metadata } from "next";
import type { PlanStatus } from "@prisma/client";
import { db } from "~/server/db";
import { FINANCE, orgScope, requireStaff } from "~/server/auth";
import { chargeDuePlansAction, staffCancelPlanAction } from "~/app/actions/staff";
import { Empty, Flash, Icon, PageHeader, Stat, StatusBadge } from "~/components/ui";
import { FREQUENCY_UNIT, date, money } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Recurring plans" };

export default async function StaffRecurringPage({ searchParams }: { searchParams: SearchParams }) {
  const staff = await requireStaff(FINANCE);
  const sp = await searchParams;
  const status = (param(sp, "status") ?? "ACTIVE") as PlanStatus | "ALL";
  const scope = orgScope(staff);
  const [plans, due, counts, failedThisMonth] = await Promise.all([
    db.recurringPlan.findMany({
      where: { ...scope, ...(status !== "ALL" ? { status } : {}) },
      orderBy: { nextChargeAt: "asc" },
      take: 200,
      include: { donor: true, organization: true, card: true, designation: true },
    }),
    db.recurringPlan.count({ where: { ...scope, status: "ACTIVE", nextChargeAt: { lte: new Date() } } }),
    db.recurringPlan.groupBy({ by: ["status"], where: scope, _count: { _all: true } }),
    db.donation.count({ where: { ...scope, source: "RECURRING", status: "FAILED", receivedAt: { gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1) } } }),
  ]);
  const count = (s: PlanStatus) => counts.find((c) => c.status === s)?._count._all ?? 0;
  const tabs: [PlanStatus | "ALL", string][] = [["ACTIVE", "Active"], ["PAUSED", "Paused"], ["CANCELLED", "Cancelled"], ["ALL", "All"]];

  return (
    <>
      <PageHeader
        title="Recurring plans"
        description="Monthly, quarterly and yearly gifts. The scheduler charges plans when they fall due; you can also run it now."
        actions={
          <form action={chargeDuePlansAction}>
            <button className="btn-primary" disabled={!due}><Icon name="refresh" size={15} /> Charge {due} due plan{due === 1 ? "" : "s"}</button>
          </form>
        }
      />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <div className="mb-6 grid gap-4 md:grid-cols-3">
        <Stat label="Active plans" icon="repeat" value={count("ACTIVE")} sub={`${count("PAUSED")} paused`} />
        <Stat label="Due now" icon="clock" value={due} sub="Waiting for the next scheduler run" tone={due ? "amber" : "white"} />
        <Stat label="Failed this month" icon="alert" value={failedThisMonth} sub="Donors are notified to update their card" />
      </div>
      <nav className="mb-3 flex gap-1" aria-label="Plan status">
        {tabs.map(([s, label]) => (
          <Link key={s} href={`/staff/recurring?status=${s}`} aria-current={status === s ? "page" : undefined} className={`btn btn-sm ${status === s ? "bg-brand-700 text-white" : "btn-secondary"}`}>{label}</Link>
        ))}
      </nav>
      <div className="table-wrap">
        {plans.length ? (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Donor</th>
                  <th>Organization</th>
                  <th className="text-right">Amount</th>
                  <th>Card</th>
                  <th>Next charge</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {plans.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <Link href={`/staff/donors/${p.donorId}`} className="font-medium hover:text-brand-700">{p.donor.firstName} {p.donor.lastName}</Link>
                      <p className="text-[12px] text-ink-muted">since {date(p.startedAt)}</p>
                    </td>
                    <td>{p.organization.name}<p className="text-[12px] text-ink-muted">{p.designation.name}</p></td>
                    <td className="num whitespace-nowrap text-right font-medium">{money(p.amountCents)} <span className="text-ink-muted">{FREQUENCY_UNIT[p.frequency]}</span></td>
                    <td className="num whitespace-nowrap text-ink-soft">{p.card ? `${p.card.brand} ${p.card.last4}` : <span className="text-red-700">Missing</span>}</td>
                    <td className="whitespace-nowrap">{p.status === "ACTIVE" ? date(p.nextChargeAt) : "—"}</td>
                    <td><StatusBadge status={p.status} /></td>
                    <td className="text-right">
                      {p.status !== "CANCELLED" && (
                        <form action={staffCancelPlanAction}>
                          <input type="hidden" name="planId" value={p.id} />
                          <button className="btn-ghost btn-sm">Cancel</button>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty icon="repeat" title="No plans in this view" />
        )}
      </div>
    </>
  );
}
