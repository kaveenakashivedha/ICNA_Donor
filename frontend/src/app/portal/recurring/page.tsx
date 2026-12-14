import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { changeCardAction, changeScheduleAction } from "~/actions/recurring";
import { RefreshWhileWaiting } from "~/components/refresh-while-waiting";
import { Empty, Flash, Icon, LabelBadge, PageHeader } from "~/components/ui";
import { ApiError, apiGet, apiPut } from "~/lib/api";
import { accessToken, requireDonor } from "~/lib/auth";
import { FREQUENCY, SCHEDULE_STATUS, type Schedule } from "~/lib/finance";
import { msg, param, type SearchParams } from "~/lib/form";
import { date, money } from "~/lib/format";
import { giftName } from "~/lib/giving";
import { calendarDate } from "~/lib/offline";

export const metadata: Metadata = { title: "Recurring giving" };

const isId = (value?: string): value is string => /^[0-9a-f-]{36}$/i.test(value ?? "");

function Plan({ plan: p }: { plan: Schedule }) {
  const live = p.status !== "cancelled";
  const id = <input type="hidden" name="id" value={p.id} />;
  const change = (action: string, label: string, className: string) => (
    <form action={changeScheduleAction}>
      {id}
      <input type="hidden" name="action" value={action} />
      <button className={className}>{label}</button>
    </form>
  );
  return (
    <article className={`card ${live ? "" : "opacity-70"}`}>
      <div className="flex flex-wrap items-start justify-between gap-4 p-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[16px] font-semibold">{giftName(p)}</h2>
            <LabelBadge labels={SCHEDULE_STATUS} value={p.status} />
          </div>
          <p className="mt-1 text-[13px] text-ink-muted">{[p.donate_to, p.donation_type].filter((v) => v && v !== giftName(p)).concat(`since ${date(p.created_at)}`).join(" · ")}</p>
          <p className="mt-1 text-[13px]">
            {p.status === "active" && `Next gift on ${calendarDate(p.next_payment_date)}`}
            {p.status === "paused" && "No payments are taken while paused"}
            {p.status === "cancelled" && `Cancelled on ${date(p.cancelled_at)}`}
            {p.status === "past_due" && <span className="text-red-700">Your last payment did not go through. Please use another card.</span>}
          </p>
        </div>
        <div className="text-right">
          <p className="num text-[22px] font-bold leading-none">{money(p.amount_cents)} <span className="text-[13px] font-medium text-ink-muted">{FREQUENCY[p.frequency]?.unit}</span></p>
          <p className="num mt-1 text-[12px] text-ink-muted">{money(p.given_cents)} given so far</p>
        </div>
      </div>
      {live && (
        <div className="flex flex-wrap items-end gap-3 border-t border-line bg-canvas/60 px-5 py-4">
          <form action={changeScheduleAction} className="flex items-end gap-2">
            {id}
            <input type="hidden" name="action" value="change_amount" />
            <div>
              <label htmlFor={`amount-${p.id}`} className="label">Amount (CAD)</label>
              {/* The key shows the saved amount after each update */}
              <input key={p.amount_cents} id={`amount-${p.id}`} name="amount" inputMode="decimal" required defaultValue={(p.amount_cents / 100).toFixed(2)} className="input num w-28" />
            </div>
            <button className="btn-secondary">Update</button>
          </form>
          <form action={changeCardAction}>{id}<button className={p.status === "past_due" ? "btn-primary" : "btn-secondary"}>Change card</button></form>
          {p.status === "paused" ? change("resume", "Resume", "btn-secondary") : change("pause", "Pause", "btn-secondary")}
          <details>
            <summary className="btn-ghost cursor-pointer list-none text-red-700">Cancel</summary>
            <div className="mt-2">{change("cancel", "Yes, stop this recurring gift", "btn-danger")}</div>
          </details>
        </div>
      )}
    </article>
  );
}

export default async function RecurringPage({ searchParams }: { searchParams: SearchParams }) {
  const donor = await requireDonor();
  const sp = await searchParams;
  const token = await accessToken();

  // Back from Stripe with a new card
  const card = param(sp, "card");
  if (isId(card)) {
    let result = `ok=${msg("Your new card will be used from now on.")}`;
    try {
      await apiPut(`/api/v1/payments/subscriptions/${card}/card/`, { session_id: param(sp, "session") ?? "" }, token);
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      result = `error=${msg(error.message)}`;
    }
    redirect(`/portal/recurring?${result}`);
  }

  // Back from Stripe after starting a recurring gift. Asking for it also records the first payment.
  const started = param(sp, "started");
  const fresh = isId(started) ? await apiGet<Schedule>(`/api/v1/payments/subscriptions/${started}/`, token).catch(() => null) : null;
  const { results: plans } = await apiGet<{ results: Schedule[] }>("/api/v1/payments/subscriptions/", token);
  const setUp = <Link href="/portal/give?frequency=monthly" className="btn-primary"><Icon name="plus" size={16} /> New recurring gift</Link>;

  return (
    <>
      <PageHeader title="Recurring giving" description="Change the amount or card, pause or cancel at any time. Changes apply from your next gift." actions={setUp} />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      {fresh?.status === "pending" && <><RefreshWhileWaiting /><p role="status" className="card card-pad mb-5">Confirming your first payment. This usually takes a few seconds.</p></>}
      {fresh?.status === "active" && <Flash ok={`Thank you${donor.firstName ? `, ${donor.firstName}` : ""}! Your recurring gift has started.`} />}
      {plans.length ? (
        <div className="space-y-4">{plans.map((p) => <Plan key={p.id} plan={p} />)}</div>
      ) : (
        <div className="card"><Empty icon="repeat" title="No recurring gifts" action={setUp}>A regular gift gives steady support that ICNA can plan around.</Empty></div>
      )}
    </>
  );
}
