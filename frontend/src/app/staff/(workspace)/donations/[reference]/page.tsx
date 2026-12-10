import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { db } from "~/server/db";
import { FINANCE, canSeeOrg, requireStaff } from "~/server/auth";
import { issueReceiptAction, refundAction, reviewAction, voidReceiptAction } from "~/app/actions/staff";
import { Flash, Icon, OrgMark, PageHeader, StatusBadge } from "~/components/ui";
import { METHOD_LABEL, dateTime, money } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Donation" };

export default async function StaffDonationPage({ params, searchParams }: { params: Promise<{ reference: string }>; searchParams: SearchParams }) {
  const staff = await requireStaff(FINANCE);
  const sp = await searchParams;
  const reference = decodeURIComponent((await params).reference);
  const d = await db.donation.findUnique({
    where: { reference },
    include: { donor: true, organization: true, campaign: true, designation: true, plan: true, receipt: true, payout: true, submittedBy: true, reviewedBy: true },
  });
  if (!d || !canSeeOrg(staff, d.organizationId)) notFound();
  const events = await db.outboxEvent.findMany({ where: { aggregateId: d.reference }, orderBy: { createdAt: "asc" } });
  const audit = await db.auditLog.findMany({ where: { entityId: { in: [d.reference, d.receipt?.number ?? "-"] } }, orderBy: { createdAt: "asc" } });

  const rows: [string, React.ReactNode][] = [
    ["Donor", <Link key="d" href={`/staff/donors/${d.donorId}`} className="link">{d.donor.firstName} {d.donor.lastName} · {d.donor.email}</Link>],
    ["Organization", d.organization.name],
    ["Campaign", d.campaign?.title ?? "General support"],
    ["Designation", `${d.designation.name}${d.designation.taxDeductible ? "" : " (not tax-deductible)"}`],
    ["Channel", `${d.source.toLowerCase()}${d.plan ? ` · plan #${d.plan.id}` : ""}`],
    ["Method", d.cardLast4 ? `${d.cardBrand} •••• ${d.cardLast4}` : `${METHOD_LABEL[d.method]}${d.checkNumber ? ` #${d.checkNumber}` : ""}`],
    ["Received", dateTime(d.receivedAt)],
    ["Gift amount", money(d.amountCents, { cents: true })],
    ["Fee covered by donor", money(d.feeCoveredCents, { cents: true })],
    ["Processing fee", money(d.processingFeeCents, { cents: true })],
    ["Provider reference", d.providerRef ?? "—"],
    ["Payout", d.payout ? `${d.payout.reference} (${d.payout.status.toLowerCase()})` : "Not yet paid out"],
    ["Dedication", d.dedication === "NONE" ? "—" : `${d.dedication === "HONOR" ? "In honor of" : "In memory of"} ${d.dedicationName}`],
    ["Donor message", d.comment ?? "—"],
  ];
  if (d.submittedBy) rows.push(["Submitted by", `${d.submittedBy.name} · ${dateTime(d.receivedAt)}`]);
  if (d.reviewedBy) rows.push(["Reviewed by", `${d.reviewedBy.name} · ${dateTime(d.reviewedAt)}${d.reviewNote ? ` — ${d.reviewNote}` : ""}`]);
  if (d.failureReason) rows.push(["Failure", d.failureReason]);
  if (d.refundedAt) rows.push(["Refunded", `${dateTime(d.refundedAt)} — ${d.refundReason}`]);

  return (
    <>
      <PageHeader
        back={{ href: "/staff/donations", label: "Donations" }}
        title={<span className="flex flex-wrap items-center gap-3"><span className="font-mono">{d.reference}</span><StatusBadge status={d.status} /></span>}
        description={`${money(d.amountCents + d.feeCoveredCents, { cents: true })} to ${d.organization.name}`}
      />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <section className="card">
          <div className="flex items-center gap-3 border-b border-line p-5">
            <OrgMark org={d.organization} size={36} />
            <h2 className="text-[15px] font-semibold">Gift details</h2>
          </div>
          <dl className="divide-y divide-line text-[13px]">
            {rows.map(([k, v]) => (
              <div key={k} className="grid grid-cols-[160px_1fr] gap-4 px-5 py-2.5">
                <dt className="text-ink-muted">{k}</dt>
                <dd className="num break-words">{v}</dd>
              </div>
            ))}
          </dl>
        </section>

        <div className="space-y-4">
          {d.status === "PENDING_REVIEW" && (
            <section className="card card-pad">
              <h2 className="text-[15px] font-semibold">Finance review</h2>
              <p className="mt-1 text-[13px] text-ink-muted">Approving records the gift, issues a receipt and syncs it to the CRM.</p>
              <form action={reviewAction} className="mt-4 space-y-3">
                <input type="hidden" name="donationId" value={d.id} />
                <textarea name="note" rows={2} className="input" placeholder="Note (required to reject)" />
                <div className="flex gap-2">
                  <button name="decision" value="approve" className="btn-primary">Approve</button>
                  <button name="decision" value="reject" className="btn-danger">Reject</button>
                </div>
              </form>
            </section>
          )}

          <section className="card card-pad">
            <h2 className="text-[15px] font-semibold">Tax receipt</h2>
            {d.receipt ? (
              <>
                <p className="mt-2 flex items-center gap-2 text-[13px]">
                  <span className="font-mono">{d.receipt.number}</span> <StatusBadge status={d.receipt.status} />
                </p>
                <Link href={`/staff/receipts/${d.receipt.number}`} className="btn-secondary btn-sm mt-3">
                  <Icon name="file" size={14} /> View receipt
                </Link>
                {d.receipt.status === "ISSUED" && (
                  <form action={voidReceiptAction} className="mt-4 flex gap-2">
                    <input type="hidden" name="donationId" value={d.id} />
                    <input name="reason" className="input" placeholder="Reason to void" required />
                    <button className="btn-danger">Void</button>
                  </form>
                )}
              </>
            ) : (
              <form action={issueReceiptAction} className="mt-3">
                <input type="hidden" name="donationId" value={d.id} />
                <p className="text-[13px] text-ink-muted">No receipt issued.</p>
                {d.status === "SUCCEEDED" && d.designation.taxDeductible && <button className="btn-secondary btn-sm mt-3">Issue receipt</button>}
              </form>
            )}
          </section>

          {d.status === "SUCCEEDED" && (
            <section className="card card-pad">
              <h2 className="text-[15px] font-semibold">Refund</h2>
              <p className="mt-1 text-[13px] text-ink-muted">{d.method === "CARD" ? "Returns the full amount to the donor's card and voids the receipt." : "Marks the offline gift as returned and voids the receipt."}</p>
              <form action={refundAction} className="mt-3 flex gap-2">
                <input type="hidden" name="donationId" value={d.id} />
                <input name="reason" className="input" placeholder="Reason" required />
                <button className="btn-danger">Refund</button>
              </form>
            </section>
          )}

          <section className="card card-pad">
            <h2 className="text-[15px] font-semibold">Activity</h2>
            <ol className="mt-3 space-y-3 text-[13px]">
              {audit.map((a) => (
                <li key={`a${a.id}`} className="flex gap-2">
                  <Icon name="user" size={14} className="mt-0.5 text-ink-faint" />
                  <span><span className="font-medium">{a.action}</span> · {a.actor}<span className="block text-[12px] text-ink-muted">{dateTime(a.createdAt)}{a.detail ? ` — ${a.detail}` : ""}</span></span>
                </li>
              ))}
              {events.map((e) => (
                <li key={`e${e.id}`} className="flex gap-2">
                  <Icon name="link" size={14} className="mt-0.5 text-ink-faint" />
                  <span><span className="font-medium">{e.type}</span> → {e.target} <StatusBadge status={e.status} /><span className="block text-[12px] text-ink-muted">{dateTime(e.createdAt)}{e.lastError ? ` — ${e.lastError}` : ""}</span></span>
                </li>
              ))}
              {!audit.length && !events.length && <li className="text-ink-muted">No activity recorded.</li>}
            </ol>
          </section>
        </div>
      </div>
    </>
  );
}
