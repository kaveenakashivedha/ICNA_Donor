import { StatusBadge } from "~/components/ui";
import { date, money } from "~/lib/format";
import { giftName, type Donation } from "~/lib/giving";

export function DonationTable({ donations }: { donations: Donation[] }) {
  return (
    <div className="table-scroll">
      <table className="table">
        <thead><tr><th>Date</th><th>Gift</th><th className="text-right">Amount</th><th>Status</th></tr></thead>
        <tbody>
          {donations.map((d) => (
            <tr key={d.id}>
              <td className="whitespace-nowrap text-ink-muted">{date(d.date)}</td>
              <td>
                <p className="font-medium">{giftName(d)}</p>
                <p className="text-[12px] text-ink-muted">{[d.donate_to, d.donation_type].filter((v) => v && v !== giftName(d)).join(" · ")}</p>
              </td>
              <td className="num whitespace-nowrap text-right font-medium">
                {money(d.amount_cents, { cents: true })}
                {d.refunded_cents > 0 && <span className="block text-[12px] font-normal text-ink-muted">{money(d.refunded_cents, { cents: true })} refunded</span>}
              </td>
              <td><StatusBadge status={d.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
