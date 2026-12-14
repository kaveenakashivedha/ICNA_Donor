import type { Metadata } from "next";
import Link from "next/link";
import { compareAction } from "~/actions/finance";
import { Empty, Flash, Icon, LabelBadge, PageHeader } from "~/components/ui";
import { apiGet } from "~/lib/api";
import { FINANCE, accessToken, requireStaff } from "~/lib/auth";
import { DISPUTE_STATUS, words, type Dispute } from "~/lib/finance";
import { param, type SearchParams } from "~/lib/form";
import { dateTime, money } from "~/lib/format";

export const metadata: Metadata = { title: "Disputes" };

function Disputes({ disputes }: { disputes: Dispute[] }) {
  return (
    <div className="table-scroll">
      <table className="table">
        <thead><tr><th>Donor</th><th>Reason</th><th className="text-right">Amount</th><th>Answer by</th><th>Status</th><th /></tr></thead>
        <tbody>
          {disputes.map((d) => (
            <tr key={d.id}>
              <td><Link href={`/staff/refunds/${d.payment_id}`} className="link">{d.donor_name || d.donor_email}</Link></td>
              <td>{words(d.reason)}</td>
              <td className="num whitespace-nowrap text-right font-medium">{money(d.amount_cents, { cents: true })}</td>
              <td className={`whitespace-nowrap ${d.overdue ? "text-ink-muted" : ""}`}>{dateTime(d.evidence_due_by)}</td>
              <td><LabelBadge labels={DISPUTE_STATUS} value={d.status} /></td>
              <td className="text-right"><a href={d.gateway_url} target="_blank" rel="noreferrer" className="btn-secondary btn-sm">Open in {d.gateway} <Icon name="external" size={13} /></a></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function DisputesPage({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff(FINANCE);
  const sp = await searchParams;
  const d = await apiGet<{ last_checked: string | null; needs_action: Dispute[]; others: Dispute[] }>("/api/v1/payments/disputes/", await accessToken());
  return (
    <>
      <PageHeader
        title="Payment disputes"
        description="A dispute starts when a donor asks their bank or PayPal to take a payment back. Answer with evidence at the payment service before the deadline."
        actions={<form action={compareAction}><input type="hidden" name="back" value="/staff/disputes" /><button className="btn-secondary"><Icon name="refresh" size={15} /> Check now</button></form>}
      />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <p className="mb-4 text-[13px] text-ink-muted">Last checked: {d.last_checked ? dateTime(d.last_checked) : "never"}</p>
      <h2 className="mb-3 text-[15px] font-semibold">Needs an answer</h2>
      <section className="table-wrap">{d.needs_action.length ? <Disputes disputes={d.needs_action} /> : <Empty icon="checkCircle" title="Nothing needs an answer" />}</section>
      {d.others.length > 0 && <><h2 className="mb-3 mt-8 text-[15px] font-semibold">Other disputes</h2><section className="table-wrap"><Disputes disputes={d.others} /></section></>}
    </>
  );
}
