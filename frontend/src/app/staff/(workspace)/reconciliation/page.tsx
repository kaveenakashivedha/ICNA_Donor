import type { Metadata } from "next";
import Link from "next/link";
import { compareAction, resolveAction } from "~/actions/finance";
import { RefreshWhileWaiting } from "~/components/refresh-while-waiting";
import { Empty, Flash, Icon, LabelBadge, PageHeader, Pager, Stat } from "~/components/ui";
import { apiGet } from "~/lib/api";
import { FINANCE, accessToken, requireStaff } from "~/lib/auth";
import { PAGE_SIZE, PAYOUT_RESULT, words, type Reconciliation } from "~/lib/finance";
import { param, qs, type SearchParams } from "~/lib/form";
import { dateTime, money } from "~/lib/format";
import { calendarDate } from "~/lib/offline";

export const metadata: Metadata = { title: "Reconciliation" };

export default async function ReconciliationPage({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff(FINANCE);
  const sp = await searchParams;
  const page = Math.max(1, Math.floor(Number(param(sp, "page"))) || 1);
  const r = await apiGet<Reconciliation>(`/api/v1/payments/reconciliation/${qs({ page })}`, await accessToken());
  const running = r.latest_run?.status === "running";
  const problems = r.exception_count + r.missing_count;
  const amount = (cents: number, currency: string) => money(cents, { cents: true, currency });

  return (
    <>
      {running && <RefreshWhileWaiting />}
      <PageHeader
        title="Reconciliation"
        description="Compares the portal's payments with each payment service's records and bank payouts. Runs by itself every six hours."
        actions={<form action={compareAction}><button disabled={running} className="btn-primary"><Icon name="refresh" size={15} /> {running ? "Checking…" : "Check now"}</button></form>}
      />
      <Flash ok={running ? param(sp, "ok") : undefined} error={param(sp, "error") ?? (r.latest_run?.status === "failed" ? "The last check did not finish. Try again, or ask for help if it keeps failing." : undefined)} />
      <div className="grid gap-4 md:grid-cols-3">
        <Stat label="Differences to explain" icon="alert" value={problems} tone={problems ? "amber" : "green"} sub={r.last_checked ? `Last checked ${dateTime(r.last_checked)}` : "Not checked yet"} />
        <Stat label="Payments not yet paid out" icon="clock" value={r.waiting_count} sub="Still on ICNA's Stripe balance" />
        <Stat label="Payouts" icon="scale" value={r.count} sub="Transfers to the bank" />
      </div>

      {r.exception_count > 0 && (
        <section className="mt-6">
          <h2 className="mb-3 text-[15px] font-semibold">At the payment service, but different or missing in the portal{r.exception_count > r.exceptions.length && ` (first ${r.exceptions.length} of ${r.exception_count})`}</h2>
          <div className="space-y-3">
            {r.exceptions.map((e) => (
              <article key={e.id} className="card p-4 text-[13px]">
                <p className="font-semibold"><span className="num">{amount(e.amount_cents, e.currency)}</span> · {e.gateway} · {words(e.type)} · {dateTime(e.occurred_at)}</p>
                <p className="mt-1 text-ink-muted">
                  {e.match === "unknown" ? "The portal has no record of this." : `The portal recorded ${money(e.expected_cents ?? 0, { cents: true })}.`} {e.description} <span className="break-all">{e.reference}</span>
                </p>
                <form action={resolveAction} className="mt-3 flex flex-wrap gap-2">
                  <input type="hidden" name="id" value={e.id} />
                  <input name="note" required maxLength={500} placeholder="Explain the difference" aria-label="Explain the difference" className="input max-w-sm" />
                  <button className="btn-secondary">Mark as explained</button>
                </form>
              </article>
            ))}
          </div>
        </section>
      )}

      {r.missing_count > 0 && (
        <section className="mt-6">
          <h2 className="mb-3 text-[15px] font-semibold">In the portal, but not found at the payment service{r.missing_count > r.missing.length && ` (first ${r.missing.length} of ${r.missing_count})`}</h2>
          <ul className="card divide-y divide-line text-[13px]">
            {r.missing.map((p) => <li key={p.id} className="flex flex-wrap justify-between gap-2 px-4 py-3"><span>{p.donor_name || p.donor_email} · {p.gateway} · {dateTime(p.paid_at)} · <Link href={`/staff/refunds/${p.id}`} className="link">{p.reference}</Link></span><span className="num font-medium">{money(p.amount_cents, { cents: true })}</span></li>)}
          </ul>
        </section>
      )}

      <h2 className="mb-3 mt-6 text-[15px] font-semibold">Payouts to the bank</h2>
      <section className="table-wrap">
        {r.results.length ? (
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>Arrival</th><th>Payout</th><th className="text-right">Payments</th><th className="text-right">Fees</th><th className="text-right">Net</th><th className="text-right">Paid out</th><th>Result</th></tr></thead>
              <tbody>
                {r.results.map((p) => (
                  <tr key={p.id}>
                    <td className="whitespace-nowrap">{calendarDate(p.arrival_date)}</td>
                    <td className="text-[12px] text-ink-muted">{p.gateway} {p.reference}{p.result !== "manual" && <span className="block">{p.entries} entries</span>}</td>
                    <td className="num text-right">{p.result === "manual" ? "—" : amount(p.gross_cents, p.currency)}</td>
                    <td className="num text-right text-ink-muted">{p.result === "manual" ? "—" : amount(p.fee_cents, p.currency)}</td>
                    <td className="num text-right">{p.result === "manual" ? "—" : amount(p.net_cents, p.currency)}</td>
                    <td className="num text-right font-medium">{amount(p.amount_cents, p.currency)}</td>
                    <td><LabelBadge labels={PAYOUT_RESULT} value={p.result} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty icon="scale" title="No payouts yet">They appear after a payment service first sends money to ICNA&apos;s bank.</Empty>}
      </section>
      <Pager page={page} pages={Math.ceil(r.count / PAGE_SIZE)} hrefFor={(p) => `/staff/reconciliation${qs({ page: p })}`} />
    </>
  );
}
