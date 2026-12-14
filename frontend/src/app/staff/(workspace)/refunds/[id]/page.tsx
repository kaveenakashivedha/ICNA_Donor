import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { refundAction } from "~/actions/finance";
import { RefundTable } from "~/components/refund-table";
import { Field, Flash, PageHeader, Select } from "~/components/ui";
import { ApiError, apiGet } from "~/lib/api";
import { FINANCE, accessToken, requireStaff } from "~/lib/auth";
import type { ReceivedPayment, Refund } from "~/lib/finance";
import { param, type SearchParams } from "~/lib/form";
import { dateTime, money } from "~/lib/format";

export const metadata: Metadata = { title: "Refund a payment" };

type Detail = ReceivedPayment & { disputed: boolean; own: boolean; refunds: Refund[] };

export default async function RefundPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  await requireStaff(FINANCE);
  const sp = await searchParams;
  const { id } = await params;
  const p = await apiGet<Detail>(`/api/v1/payments/received/${encodeURIComponent(id)}/`, await accessToken()).catch((error) => {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  });
  const left = money(p.refundable_cents, { cents: true });
  const blocked = p.disputed
    ? "The donor's bank already took this payment back through a dispute, so it cannot be refunded."
    : p.own
      ? "This is your own payment, so another finance administrator must refund it."
      : !p.refundable_cents
        ? "Nothing is left to refund."
        : null;
  const rows = [
    ["Donor", [p.donor_name, p.donor_email].filter(Boolean).join(" · ")],
    ["Gift", [p.donate_to, p.donation_type, p.project].filter(Boolean).join(" · ") || "General giving"],
    ["Paid", `${money(p.amount_cents, { cents: true })} on ${dateTime(p.paid_at)}`],
    ["Can be refunded", left],
    [`${p.gateway} payment`, p.reference],
  ];

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader back={{ href: "/staff/refunds", label: "Refunds" }} title={`Refund ${p.donor_name || p.donor_email}`} />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <section className="card mb-4">
        <dl className="divide-y divide-line text-[13px]">
          {rows.map(([label, value]) => <div key={label} className="grid grid-cols-[140px_1fr] gap-4 px-5 py-2.5"><dt className="text-ink-muted">{label}</dt><dd className="num break-words">{value}</dd></div>)}
        </dl>
      </section>
      {blocked ? <p className="card card-pad text-ink-muted">{blocked}</p> : (
        // The key makes sure a double click or a resent form never refunds twice
        <form action={refundAction} className="card card-pad space-y-4">
          <input type="hidden" name="paymentId" value={p.id} />
          <input type="hidden" name="key" value={randomUUID()} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Refund amount (CAD)" name="amount" inputMode="decimal" required placeholder="0.00" hint={`Up to ${left}`} />
            <Select label="Reason" name="reason" required defaultValue="">
              <option value="" disabled>Choose a reason</option>
              <option value="donor_request">Donor asked for it</option>
              <option value="duplicate">Duplicate payment</option>
              <option value="wrong_amount">Wrong amount</option>
              <option value="fraudulent">Fraudulent payment</option>
              <option value="other">Other</option>
            </Select>
          </div>
          <Field label="Note" name="note" maxLength={500} hint="Required when the reason is Other. The donor does not see it." />
          {p.recurring && <p className="text-[13px] text-ink-muted">This is one payment of a recurring gift. Refunding it does not stop future payments.</p>}
          <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" required className="accent-brand-700" /> I have checked the donor and the amount. A refund cannot be undone.</label>
          <button className="btn-danger">Refund</button>
        </form>
      )}
      {p.refunds.length > 0 && <><h2 className="mb-3 mt-8 text-[15px] font-semibold">Refunds for this payment</h2><section className="table-wrap"><RefundTable refunds={p.refunds} /></section></>}
    </div>
  );
}
