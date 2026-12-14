import type { Metadata } from "next";
import Link from "next/link";
import { Empty, Icon, PageHeader, Pager, STATUS_LABEL, Select, StatusBadge } from "~/components/ui";
import { apiGet } from "~/lib/api";
import { FINANCE, accessToken, requireStaff } from "~/lib/auth";
import { PAGE_SIZE, type Page } from "~/lib/finance";
import { param, qs, type SearchParams } from "~/lib/form";
import { date, money, plural } from "~/lib/format";
import { giftName, type Donation } from "~/lib/giving";

export const metadata: Metadata = { title: "Donations" };

type LedgerDonation = Donation & { channel: string; donor_name: string; donor_email: string; payment_id: string | null };
const STATUSES = ["confirmed", "partially_refunded", "refunded", "disputed"];
const CHANNELS = ["online", "offline"];

export default async function StaffDonationsPage({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff(FINANCE);
  const sp = await searchParams;
  const oneOf = (name: string, values: string[]) => values.find((v) => v === param(sp, name)) ?? "";
  const filters = { q: param(sp, "q") ?? "", status: oneOf("status", STATUSES), channel: oneOf("channel", CHANNELS) };
  const page = Math.max(1, Math.floor(Number(param(sp, "page"))) || 1);
  const ledger = await apiGet<Page<LedgerDonation> & { total_cents: number }>(`/api/v1/donations/ledger/${qs({ ...filters, page })}`, await accessToken());

  return (
    <>
      <PageHeader title="Donations" description="Every online and approved offline gift." actions={<Link href="/staff/review/new" className="btn-primary"><Icon name="plus" size={15} /> Add offline giving</Link>} />
      <form className="card mb-4 grid items-end gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_auto]">
        <div><label htmlFor="q" className="label">Search</label><input id="q" name="q" defaultValue={filters.q} placeholder="Donor name or email" className="input" /></div>
        <Select label="Status" name="status" defaultValue={filters.status}><option value="">Any status</option>{STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</Select>
        <Select label="Channel" name="channel" defaultValue={filters.channel}><option value="">Online and offline</option><option value="online">Online</option><option value="offline">Offline</option></Select>
        <div className="flex gap-2"><button className="btn-secondary">Filter</button><Link href="/staff/donations" className="btn-ghost">Reset</Link></div>
      </form>
      <section className="table-wrap">
        <p className="flex flex-wrap justify-between gap-2 border-b border-line px-4 py-3 text-[13px] text-ink-muted">
          <span>{plural(ledger.count, "donation")}</span>
          <span>Total after refunds <span className="num font-semibold text-ink">{money(ledger.total_cents, { cents: true })}</span></span>
        </p>
        {ledger.results.length ? (
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>Date</th><th>Donor</th><th>Gift</th><th>Channel</th><th className="text-right">Amount</th><th>Status</th><th /></tr></thead>
              <tbody>
                {ledger.results.map((d) => (
                  <tr key={d.id}>
                    <td className="whitespace-nowrap text-ink-muted">{date(d.date)}</td>
                    <td><p className="font-medium">{d.donor_name || d.donor_email}</p><p className="text-[12px] text-ink-muted">{d.donor_email}</p></td>
                    <td><p>{giftName(d)}</p><p className="text-[12px] text-ink-muted">{[d.donate_to, d.donation_type].filter((v) => v && v !== giftName(d)).join(" · ")}</p></td>
                    <td className="capitalize">{d.channel}</td>
                    <td className="num whitespace-nowrap text-right font-medium">{money(d.amount_cents, { cents: true })}{d.refunded_cents > 0 && <span className="block text-[12px] font-normal text-ink-muted">{money(d.refunded_cents, { cents: true })} refunded</span>}</td>
                    <td><StatusBadge status={d.status} /></td>
                    <td className="text-right">{d.payment_id && <Link href={`/staff/refunds/${d.payment_id}`} className="btn-ghost btn-sm">Payment</Link>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty icon="card" title="No donations match">Try a different filter.</Empty>}
      </section>
      <Pager page={page} pages={Math.ceil(ledger.count / PAGE_SIZE)} hrefFor={(p) => `/staff/donations${qs({ ...filters, page: p })}`} />
    </>
  );
}
