import type { ReactNode } from "react";
import { Badge } from "~/components/ui";
import { money } from "~/lib/format";
import { OFFLINE_METHOD, PLEDGE_FREQUENCY, REVIEW_STATUS, TAX_STATUS, calendarDate, type OfflineRecord } from "~/lib/offline";

/** One offline gift or pledge, with its review state and any actions. */
export function OfflineRecordCard({ record: r, showDonor = false, children }: { record: OfflineRecord; showDonor?: boolean; children?: ReactNode }) {
  const status = REVIEW_STATUS[r.review_status];
  const where = [r.donate_to, r.donation_type, r.project].filter(Boolean).join(" · ") || "No destination";
  return (
    <article className="rounded-xl border border-line bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">
          <span className="num">{money(r.amount_cents, { cents: true })}</span> · {r.kind === "gifts" ? OFFLINE_METHOD[r.method] : PLEDGE_FREQUENCY[r.frequency]}
        </h3>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>
      {showDonor && <p className="mt-1 text-[13px]">{r.donor_name && `${r.donor_name} · `}{r.donor_email}</p>}
      <p className="mt-1 text-[13px] text-ink-muted">{where}</p>
      <p className="text-[13px] text-ink-muted">
        {r.kind === "gifts"
          ? `Paid ${calendarDate(r.received_date)} · ${TAX_STATUS[r.tax_status]}`
          : `Next expected ${calendarDate(r.next_expected_date)}${r.end_date ? ` · Ends ${calendarDate(r.end_date)}` : ""}`}
        {showDonor && r.submitted_by === "staff" && " · Entered by Finance"}
      </p>
      {r.kind === "gifts" && r.notes && <p className="mt-2 whitespace-pre-line break-words text-[13px]">Reference: {r.notes}</p>}
      {r.message && <p className="mt-2 whitespace-pre-line break-words text-[13px]">Message: {r.message}</p>}
      {r.review_note && <p className="mt-2 break-words text-[13px]">Finance note: {r.review_note}</p>}
      {r.kind === "gifts" && r.proof_file_name && (
        <p className="mt-2 break-all text-[13px]">Proof: <a href={`/proof/${r.id}`} className="link">{r.proof_file_name}</a></p>
      )}
      {children && <div className="mt-3 flex flex-wrap items-start gap-2">{children}</div>}
    </article>
  );
}
