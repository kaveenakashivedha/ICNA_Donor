import type { Metadata } from "next";
import Link from "next/link";
import { RefundTable } from "~/components/refund-table";
import { Empty, PageHeader, Pager } from "~/components/ui";
import { apiGet } from "~/lib/api";
import { FINANCE, accessToken, requireStaff } from "~/lib/auth";
import { PAGE_SIZE, type Page, type ReceivedPayment, type Refund } from "~/lib/finance";
import { param, qs, type SearchParams } from "~/lib/form";
import { dateTime, money } from "~/lib/format";

export const metadata: Metadata = { title: "Refunds" };

export default async function RefundsPage({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff(FINANCE);
  const sp = await searchParams;
  const q = param(sp, "q") ?? "";
  const page = Math.max(1, Math.floor(Number(param(sp, "page"))) || 1);
  const token = await accessToken();
  const [payments, refunds] = await Promise.all([
    apiGet<Page<ReceivedPayment>>(`/api/v1/payments/received/${qs({ q, page })}`, token),
    apiGet<Page<Refund>>("/api/v1/payments/refunds/", token),
  ]);

  return (
    <>
      <PageHeader title="Refunds" description="Find an online payment to refund all or part of it. Offline gifts are not refunded here." />
      <section className="table-wrap">
        <form className="flex gap-2 p-4">
          <input name="q" defaultValue={q} placeholder="Donor name, email or Stripe payment ID" aria-label="Search payments" className="input max-w-sm" />
          <button className="btn-secondary">Search</button>
        </form>
        {payments.results.length ? (
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>Paid</th><th>Donor</th><th>Gift</th><th className="text-right">Paid</th><th className="text-right">Can be refunded</th><th /></tr></thead>
              <tbody>
                {payments.results.map((p) => (
                  <tr key={p.id}>
                    <td className="whitespace-nowrap text-ink-muted">{dateTime(p.paid_at)}</td>
                    <td><p className="font-medium">{p.donor_name || p.donor_email}</p><p className="text-[12px] text-ink-muted">{p.donor_email}</p></td>
                    <td>{p.donate_to || "General giving"}{p.recurring && <span className="block text-[12px] text-ink-muted">Recurring</span>}</td>
                    <td className="num whitespace-nowrap text-right">{money(p.amount_cents, { cents: true })}</td>
                    <td className="num whitespace-nowrap text-right font-medium">{money(p.refundable_cents, { cents: true })}</td>
                    <td className="text-right"><Link href={`/staff/refunds/${p.id}`} className="btn-secondary btn-sm">Open</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty icon="card" title="No payments found" />}
      </section>
      <Pager page={page} pages={Math.ceil(payments.count / PAGE_SIZE)} hrefFor={(p) => `/staff/refunds${qs({ q, page: p })}`} />
      <h2 className="mb-3 mt-8 text-[15px] font-semibold">{refunds.count > refunds.results.length ? `Latest ${refunds.results.length} of ${refunds.count} refunds` : "Refunds made"}</h2>
      <section className="table-wrap">{refunds.results.length ? <RefundTable refunds={refunds.results} showDonor /> : <Empty icon="refresh" title="No refunds yet" />}</section>
    </>
  );
}
