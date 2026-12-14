import type { Metadata } from "next";
import Link from "next/link";
import { cancelScheduleAction } from "~/actions/finance";
import { Empty, Flash, LabelBadge, PageHeader, Pager } from "~/components/ui";
import { apiGet } from "~/lib/api";
import { FINANCE, accessToken, requireStaff } from "~/lib/auth";
import { FREQUENCY, PAGE_SIZE, SCHEDULE_STATUS, type Page, type StaffSchedule } from "~/lib/finance";
import { param, qs, type SearchParams } from "~/lib/form";
import { date, money } from "~/lib/format";
import { calendarDate } from "~/lib/offline";

export const metadata: Metadata = { title: "Recurring giving" };

const TABS = ["active", "past_due", "paused", "cancelled"];

export default async function StaffRecurringPage({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff(FINANCE);
  const sp = await searchParams;
  const status = TABS.includes(param(sp, "status") ?? "") ? param(sp, "status")! : "active";
  const page = Math.max(1, Math.floor(Number(param(sp, "page"))) || 1);
  const plans = await apiGet<Page<StaffSchedule> & { counts: Record<string, number> }>(`/api/v1/payments/recurring/${qs({ status, page })}`, await accessToken());

  return (
    <>
      <PageHeader title="Recurring giving" description="Stripe charges these gifts on schedule and retries failed payments. Donors manage their own gifts." />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <nav aria-label="Status" className="mb-4 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Link key={t} href={`/staff/recurring${qs({ status: t })}`} aria-current={t === status ? "page" : undefined} className={`rounded-full border px-3.5 py-1.5 text-[13px] font-medium ${t === status ? "border-ink bg-ink text-white" : "border-line bg-white hover:bg-mist"}`}>
            {SCHEDULE_STATUS[t]?.label} ({plans.counts[t]})
          </Link>
        ))}
      </nav>
      <section className="table-wrap">
        {plans.results.length ? (
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>Donor</th><th>Gift</th><th className="text-right">Amount</th><th>Next payment</th><th>Status</th><th /></tr></thead>
              <tbody>
                {plans.results.map((p) => (
                  <tr key={p.id}>
                    <td><p className="font-medium">{p.donor_name || p.donor_email}</p><p className="text-[12px] text-ink-muted">{p.donor_email} · since {date(p.created_at)}</p></td>
                    <td>{[p.donate_to, p.donation_type, p.project].filter(Boolean).join(" · ") || "General giving"}</td>
                    <td className="num whitespace-nowrap text-right font-medium">{money(p.amount_cents)} <span className="font-normal text-ink-muted">{FREQUENCY[p.frequency]?.unit}</span><span className="block text-[12px] font-normal text-ink-muted">{money(p.given_cents)} so far</span></td>
                    <td className="whitespace-nowrap">{calendarDate(p.next_payment_date)}</td>
                    <td><LabelBadge labels={SCHEDULE_STATUS} value={p.status} /></td>
                    <td className="text-right">
                      {p.status !== "cancelled" && (
                        <details>
                          <summary className="btn-ghost btn-sm cursor-pointer list-none text-red-700">Cancel</summary>
                          <form action={cancelScheduleAction} className="mt-2"><input type="hidden" name="id" value={p.id} /><button className="btn-danger btn-sm">Yes, stop this gift</button></form>
                        </details>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty icon="repeat" title="No recurring gifts here" />}
      </section>
      <Pager page={page} pages={Math.ceil(plans.count / PAGE_SIZE)} hrefFor={(p) => `/staff/recurring${qs({ status, page: p })}`} />
    </>
  );
}
