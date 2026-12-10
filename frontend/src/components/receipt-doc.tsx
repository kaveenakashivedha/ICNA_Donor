import { db } from "~/server/db";
import { yearRange } from "~/server/queries";
import { OrgMark } from "~/components/ui";
import { date, money } from "~/lib/format";
import { PrintButton } from "~/components/print-button";

export async function loadDocument(number: string, donorId?: number) {
  const receipt = await db.taxReceipt.findFirst({
    where: { number, ...(donorId ? { donorId } : {}) },
    include: { organization: true, donor: true, donation: { include: { designation: true, campaign: true } } },
  });
  if (receipt) return { kind: "receipt" as const, receipt };
  const statement = await db.annualStatement.findFirst({
    where: { number, ...(donorId ? { donorId } : {}) },
    include: { organization: true, donor: true },
  });
  if (!statement) return null;
  const gifts = await db.donation.findMany({
    where: { donorId: statement.donorId, organizationId: statement.organizationId, status: "SUCCEEDED", receivedAt: yearRange(statement.year), designation: { taxDeductible: true } },
    orderBy: { receivedAt: "asc" },
    include: { designation: true, receipt: true },
  });
  return { kind: "statement" as const, statement, gifts };
}

type Doc = NonNullable<Awaited<ReturnType<typeof loadDocument>>>;

export function ReceiptDocument({ doc }: { doc: Doc }) {
  const org = doc.kind === "receipt" ? doc.receipt.organization : doc.statement.organization;
  const donor = doc.kind === "receipt" ? doc.receipt.donor : doc.statement.donor;
  const address = [donor.addressLine1, [donor.city, donor.region, donor.postalCode].filter(Boolean).join(", "), donor.country].filter(Boolean);
  return (
    <div className="mx-auto max-w-3xl">
      <div className="no-print mb-4 flex justify-end">
        <PrintButton />
      </div>
      <article className="card overflow-hidden print:border-0 print:shadow-none">
        <header className="flex flex-wrap items-start justify-between gap-6 border-b border-line p-8" style={{ borderTop: `6px solid ${org.color}` }}>
          <div className="flex items-center gap-3">
            <OrgMark org={org} size={48} />
            <div>
              <p className="text-[17px] font-bold">{org.legalName}</p>
              <p className="text-[12px] text-ink-muted">Tax ID {org.taxId}</p>
              <p className="text-[12px] text-ink-muted">{org.addressLine1}, {org.city}, {org.region} {org.postalCode}</p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-muted">{doc.kind === "receipt" ? "Official tax receipt" : `${doc.statement.year} giving statement`}</p>
            <p className="mt-1 font-mono text-[15px] font-semibold">{doc.kind === "receipt" ? doc.receipt.number : doc.statement.number}</p>
            <p className="mt-1 text-[12px] text-ink-muted">Issued {date(doc.kind === "receipt" ? doc.receipt.issuedAt : doc.statement.issuedAt, "long")}</p>
          </div>
        </header>

        {doc.kind === "receipt" && doc.receipt.status === "VOIDED" && (
          <p className="border-b border-red-200 bg-red-50 px-8 py-3 text-[13px] font-medium text-red-800">
            This receipt was voided on {date(doc.receipt.voidedAt)}. {doc.receipt.voidReason}
          </p>
        )}

        <section className="grid gap-6 p-8 sm:grid-cols-2">
          <div>
            <p className="text-[12px] font-medium text-ink-muted">Donor</p>
            <p className="mt-1 font-semibold">{donor.firstName} {donor.lastName}</p>
            {address.map((line) => (
              <p key={line} className="text-[13px] text-ink-soft">{line}</p>
            ))}
            <p className="text-[13px] text-ink-soft">{donor.email}</p>
          </div>
          <div className="sm:text-right">
            <p className="text-[12px] font-medium text-ink-muted">{doc.kind === "receipt" ? "Eligible amount" : "Total eligible giving"}</p>
            <p className="num mt-1 text-[32px] font-bold leading-none">
              {money(doc.kind === "receipt" ? doc.receipt.amountCents : doc.statement.totalCents, { cents: true })}
            </p>
            {doc.kind === "statement" && <p className="mt-1 text-[13px] text-ink-muted">{doc.statement.giftCount} gifts in {doc.statement.year}</p>}
          </div>
        </section>

        {doc.kind === "receipt" ? (
          <dl className="num mx-8 divide-y divide-line rounded-lg border border-line text-[13px]">
            {[
              ["Date received", date(doc.receipt.donation.receivedAt, "long")],
              ["Gift reference", doc.receipt.donation.reference],
              ["Designation", doc.receipt.donation.designation.name],
              ["Campaign", doc.receipt.donation.campaign?.title ?? "General support"],
              ["Payment", doc.receipt.donation.cardLast4 ? `${doc.receipt.donation.cardBrand} •••• ${doc.receipt.donation.cardLast4}` : doc.receipt.donation.method.replace("_", " ").toLowerCase()],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 px-4 py-2.5">
                <dt className="text-ink-muted">{k}</dt>
                <dd className="text-right font-medium">{v}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <div className="mx-8 overflow-hidden rounded-lg border border-line">
            <table className="table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Reference</th>
                  <th>Designation</th>
                  <th className="text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {doc.gifts.map((g) => (
                  <tr key={g.id}>
                    <td>{date(g.receivedAt)}</td>
                    <td className="font-mono text-[12px]">{g.reference}</td>
                    <td>{g.designation.name}</td>
                    <td className="num text-right">{money(g.amountCents + g.feeCoveredCents, { cents: true })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <footer className="mt-8 border-t border-line bg-canvas px-8 py-6 text-[12px] leading-relaxed text-ink-muted">
          <p>{org.receiptNote}</p>
          <p className="mt-2">Please keep this document for your tax records. Questions? Contact {org.email} · {org.phone}</p>
        </footer>
      </article>
    </div>
  );
}
