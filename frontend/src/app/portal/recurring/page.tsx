import Link from "next/link";
import type { Metadata } from "next";
import { db } from "~/server/db";
import { requireDonor } from "~/server/auth";
import { setPlanStatusAction, updatePlanAmountAction, updatePlanCardAction } from "~/app/actions/portal";
import { Empty, Flash, Icon, OrgMark, PageHeader, StatusBadge } from "~/components/ui";
import { FREQUENCY_LABEL, FREQUENCY_UNIT, date, money } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Recurring giving" };

export default async function RecurringPage({ searchParams }: { searchParams: SearchParams }) {
  const donor = await requireDonor();
  const sp = await searchParams;
  const [plans, cards] = await Promise.all([
    db.recurringPlan.findMany({
      where: { donorId: donor.id },
      orderBy: [{ status: "asc" }, { startedAt: "desc" }],
      include: {
        organization: true,
        campaign: true,
        designation: true,
        card: true,
        donations: { where: { status: "SUCCEEDED" }, select: { amountCents: true, feeCoveredCents: true } },
      },
    }),
    db.paymentCard.findMany({ where: { donorId: donor.id }, orderBy: { createdAt: "desc" } }),
  ]);

  return (
    <>
      <PageHeader
        title="Recurring giving"
        description="Change the amount, switch cards, pause or cancel any recurring gift. Changes apply from the next scheduled gift."
        actions={
          <Link href="/portal/give?frequency=MONTHLY" className="btn-primary">
            <Icon name="plus" size={16} /> New recurring gift
          </Link>
        }
      />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />

      {plans.length ? (
        <div className="space-y-4">
          {plans.map((p) => {
            const given = p.donations.reduce((s, d) => s + d.amountCents + d.feeCoveredCents, 0);
            const live = p.status !== "CANCELLED";
            return (
              <article key={p.id} className={`card ${live ? "" : "opacity-70"}`}>
                <div className="flex flex-wrap items-start gap-4 p-5">
                  <OrgMark org={p.organization} size={44} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[16px] font-semibold">{p.campaign?.title ?? p.organization.name}</h2>
                      <StatusBadge status={p.status} />
                    </div>
                    <p className="text-[13px] text-ink-muted">
                      {p.organization.name} · {p.designation.name} · since {date(p.startedAt)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="num text-[22px] font-bold leading-none">
                      {money(p.amountCents)} <span className="text-[13px] font-medium text-ink-muted">{FREQUENCY_UNIT[p.frequency]}</span>
                    </p>
                    <p className="num mt-1 text-[12px] text-ink-muted">{money(given)} given so far</p>
                  </div>
                </div>
                <dl className="grid gap-4 border-t border-line px-5 py-4 text-[13px] sm:grid-cols-3">
                  <div>
                    <dt className="text-ink-muted">Frequency</dt>
                    <dd className="mt-0.5 font-medium">{FREQUENCY_LABEL[p.frequency]}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">Next gift</dt>
                    <dd className="mt-0.5 font-medium">{p.status === "ACTIVE" ? date(p.nextChargeAt) : p.status === "PAUSED" ? "Paused" : "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">Payment</dt>
                    <dd className="num mt-0.5 font-medium">{p.card ? `${p.card.brand} •••• ${p.card.last4}` : "No card on file"}</dd>
                  </div>
                </dl>
                {live && (
                  <div className="flex flex-col gap-4 border-t border-line bg-canvas/60 px-5 py-4 lg:flex-row lg:items-end">
                    <form action={updatePlanAmountAction} className="flex items-end gap-2">
                      <input type="hidden" name="planId" value={p.id} />
                      <div>
                        <label htmlFor={`amount-${p.id}`} className="label">Amount</label>
                        <div className="relative w-32">
                          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted">$</span>
                          <input id={`amount-${p.id}`} name="amount" inputMode="decimal" defaultValue={(p.amountCents / 100).toFixed(2)} className="input num pl-7" />
                        </div>
                      </div>
                      <button type="submit" className="btn-secondary">Update</button>
                    </form>
                    {cards.length > 0 && (
                      <form action={updatePlanCardAction} className="flex items-end gap-2">
                        <input type="hidden" name="planId" value={p.id} />
                        <div>
                          <label htmlFor={`card-${p.id}`} className="label">Card</label>
                          <select id={`card-${p.id}`} name="cardId" defaultValue={p.cardId ?? ""} className="input w-48">
                            {cards.map((c) => (
                              <option key={c.id} value={c.id}>{c.brand} •••• {c.last4}</option>
                            ))}
                          </select>
                        </div>
                        <button type="submit" className="btn-secondary">Switch</button>
                      </form>
                    )}
                    <div className="flex gap-2 lg:ml-auto">
                      <form action={setPlanStatusAction}>
                        <input type="hidden" name="planId" value={p.id} />
                        <input type="hidden" name="status" value={p.status === "PAUSED" ? "ACTIVE" : "PAUSED"} />
                        <button type="submit" className="btn-secondary">{p.status === "PAUSED" ? "Resume" : "Pause"}</button>
                      </form>
                      <form action={setPlanStatusAction}>
                        <input type="hidden" name="planId" value={p.id} />
                        <input type="hidden" name="status" value="CANCELLED" />
                        <button type="submit" className="btn-danger">Cancel gift</button>
                      </form>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <div className="card">
          <Empty icon="repeat" title="No recurring gifts" action={<Link href="/portal/give?frequency=MONTHLY" className="btn-primary">Start monthly giving</Link>}>
            Monthly gifts give organizations steady support they can plan around.
          </Empty>
        </div>
      )}
    </>
  );
}
