import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { issueAction } from "~/actions/receipts";
import { KeepForm } from "~/components/keep-form";
import { ReceiptDetails } from "~/components/receipt-details";
import { PageHeader } from "~/components/ui";
import { ApiError, apiGet } from "~/lib/api";
import { FINANCE, accessToken, requireStaff } from "~/lib/auth";
import { date, money } from "~/lib/format";
import type { ReceiptGift } from "~/lib/receipts";

export const metadata: Metadata = { title: "Issue a receipt" };

export default async function IssueReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff(FINANCE);
  const g = await apiGet<ReceiptGift>(`/api/v1/receipts/gifts/${encodeURIComponent((await params).id)}/`, await accessToken()).catch((error) => {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  });
  if (g.receipt_id) redirect(`/staff/receipts/${g.receipt_id}`);
  const rows = [
    ["Gift", [g.donate_to, g.donation_type].filter(Boolean).join(" · ") || "General giving"],
    ["Received", date(g.date)],
    ["Eligible amount", money(g.eligible_cents, { cents: true }) + (g.refunded_cents ? ` (${money(g.amount_cents, { cents: true })} less ${money(g.refunded_cents, { cents: true })} refunded)` : "")],
    ["Issued by", g.issuer || "—"],
  ];

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader back={{ href: `/staff/receipts?year=${date(g.date).slice(-4)}`, label: "Tax receipts" }} title={`Receipt for ${g.donor_name || g.donor_email}`} />
      <section className="card mb-4">
        <dl className="divide-y divide-line text-[13px]">
          {rows.map(([label, value]) => <div key={label} className="grid grid-cols-[140px_1fr] gap-4 px-5 py-2.5"><dt className="text-ink-muted">{label}</dt><dd className="num break-words">{value}</dd></div>)}
        </dl>
      </section>
      {g.problem ? <p className="card card-pad text-ink-muted">{g.problem}</p> : (
        <KeepForm action={issueAction} button={g.live ? "Issue receipt" : "Issue sample receipt"} className="card card-pad">
          <ReceiptDetails name={g.donor_name} address={g.donor_address} inKind={g.in_kind} amountCents={g.eligible_cents} />
          <input type="hidden" name="id" value={g.id} />
        </KeepForm>
      )}
    </div>
  );
}
