import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { replaceAction, voidAction } from "~/actions/receipts";
import { KeepForm } from "~/components/keep-form";
import { ReceiptDetails } from "~/components/receipt-details";
import { RefreshWhileWaiting } from "~/components/refresh-while-waiting";
import { Field, Flash, Icon, LabelBadge, PageHeader } from "~/components/ui";
import { ApiError, apiGet } from "~/lib/api";
import { FINANCE, accessToken, requireStaff } from "~/lib/auth";
import { param, type SearchParams } from "~/lib/form";
import { date, dateTime, money } from "~/lib/format";
import { RECEIPT_STATUS, type ReceiptDetail } from "~/lib/receipts";

export const metadata: Metadata = { title: "Tax receipt" };

export default async function StaffReceiptPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  await requireStaff(FINANCE);
  const sp = await searchParams;
  const r = await apiGet<ReceiptDetail>(`/api/v1/receipts/ledger/${encodeURIComponent((await params).id)}/`, await accessToken()).catch((error) => {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  });
  const link = (other: ReceiptDetail["replaces"]) => other && <Link href={`/staff/receipts/${other.id}`} className="link">{other.number}</Link>;
  const rows: [string, React.ReactNode][] = [
    ["Status", <LabelBadge key="s" labels={RECEIPT_STATUS} value={r.status} />],
    ["Donor", <>{r.donor_name}<span className="block whitespace-pre-line text-ink-muted">{r.donor_address}</span><span className="block text-ink-muted">{r.donor_email}</span></>],
    ["Gift", `${[r.donate_to, r.donation_type].filter(Boolean).join(" · ") || "General giving"}, ${date(r.donated_at)}`],
    ["Amount on receipt", money(r.amount_cents, { cents: true })],
    ["Issued by", r.issuer],
    ["Issued", dateTime(r.issued_at)],
  ];
  if (r.property_description) rows.push(["Gift in kind", r.property_description]);
  if (r.replaces) rows.push(["Replaces", link(r.replaces)]);
  if (r.status === "void") rows.push(["Cancelled", `${dateTime(r.voided_at)}. ${r.void_reason}`]);
  if (r.replaced_by) rows.push(["Replaced by", link(r.replaced_by)]);
  if (r.sharepoint_url) rows.push(["SharePoint", <a key="sp" href={r.sharepoint_url} className="link" target="_blank" rel="noreferrer">Open the file</a>]);

  return (
    <div className="mx-auto max-w-3xl">
      {r.status === "pending" && <RefreshWhileWaiting />}
      <PageHeader
        back={{ href: "/staff/receipts?view=all", label: "All receipts" }}
        title={r.number}
        actions={r.status !== "pending" && <a href={`/receipt/${r.id}`} className="btn-secondary"><Icon name="download" size={15} /> Download PDF</a>}
      />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      {r.needs_correction && (
        <p className="mb-5 rounded-lg border border-sun-100 bg-sun-50 px-4 py-3 text-[13px] text-sun-700">
          {r.eligible_cents
            ? `This receipt no longer matches its gift. The eligible amount is now ${money(r.eligible_cents, { cents: true })}, so replace it.`
            : r.gift_status === "disputed"
              ? "The donor's bank is disputing this payment. Cancel the receipt if the dispute is lost."
              : "The gift is no longer eligible, so cancel this receipt."}
        </p>
      )}
      <section className="card mb-6">
        <dl className="divide-y divide-line text-[13px]">
          {rows.map(([label, value]) => <div key={label} className="grid grid-cols-[140px_1fr] gap-4 px-5 py-2.5"><dt className="text-ink-muted">{label}</dt><dd className="num break-words">{value}</dd></div>)}
        </dl>
      </section>
      {r.status !== "void" && (r.own ? <p className="card card-pad text-ink-muted">This is your own giving, so another finance administrator must change this receipt.</p> : (
        <div className="space-y-4">
          {r.eligible_cents > 0 && (
            <details className="card card-pad" open={r.needs_correction}>
              <summary className="cursor-pointer font-semibold">Replace with a corrected receipt</summary>
              <p className="mb-4 mt-1 text-[13px] text-ink-muted">Cancels this one and issues a new number for {money(r.eligible_cents, { cents: true })}.</p>
              <KeepForm action={replaceAction} button="Replace receipt">
                <ReceiptDetails name={r.donor_name} address={r.donor_address} description={r.property_description} inKind={r.in_kind} amountCents={r.eligible_cents} />
                <Field label="Reason" name="reason" id="replace-reason" required maxLength={500} hint="The donor sees this." className="mt-4" />
                <input type="hidden" name="id" value={r.id} />
              </KeepForm>
            </details>
          )}
          <details className="card card-pad">
            <summary className="cursor-pointer font-semibold text-red-700">Cancel this receipt</summary>
            <p className="mb-4 mt-1 text-[13px] text-ink-muted">It stays on record, and its number is never used again.</p>
            <KeepForm action={voidAction} button="Cancel receipt" danger>
              <Field label="Reason" name="reason" required maxLength={500} hint="The donor sees this." />
              <input type="hidden" name="id" value={r.id} />
            </KeepForm>
          </details>
        </div>
      ))}
    </div>
  );
}
