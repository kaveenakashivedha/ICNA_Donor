import Link from "next/link";
import { LabelBadge } from "~/components/ui";
import { REFUND_STATUS, type Refund } from "~/lib/finance";
import { dateTime, money } from "~/lib/format";

export function RefundTable({ refunds, showDonor = false }: { refunds: Refund[]; showDonor?: boolean }) {
  return (
    <div className="table-scroll">
      <table className="table">
        <thead><tr><th>Date</th>{showDonor && <th>Donor</th>}<th>Reason</th><th className="text-right">Amount</th><th>Status</th></tr></thead>
        <tbody>
          {refunds.map((r) => (
            <tr key={r.id}>
              <td className="whitespace-nowrap text-ink-muted">{dateTime(r.created_at)}</td>
              {showDonor && <td><Link href={`/staff/refunds/${r.payment_id}`} className="link">{r.donor_name || r.donor_email}</Link></td>}
              <td><p>{r.reason || "—"}</p>{r.note && <p className="text-[12px] text-ink-muted">{r.note}</p>}</td>
              <td className="num whitespace-nowrap text-right font-medium">{money(r.amount_cents, { cents: true })}</td>
              <td><LabelBadge labels={REFUND_STATUS} value={r.status} />{r.error && <p className="mt-1 text-[12px] text-ink-muted">{r.error}</p>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
