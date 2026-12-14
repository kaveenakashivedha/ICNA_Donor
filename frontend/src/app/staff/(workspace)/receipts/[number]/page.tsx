// @ts-nocheck
import { FINANCE, requireStaff } from "~/lib/auth";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ReceiptDocument, loadDocument } from "~/components/receipt-doc";
import { PageHeader } from "~/components/ui";

export const metadata: Metadata = { title: "Receipt" };

export default async function StaffReceiptPage({ params }: { params: Promise<{ number: string }> }) {
  const staff = await requireStaff(FINANCE);
  const doc = await loadDocument(decodeURIComponent((await params).number));
  if (!doc) notFound();
  const orgId = doc.kind === "receipt" ? doc.receipt.organizationId : doc.statement.organizationId;
  if (!canSeeOrg(staff, orgId)) notFound();
  return (
    <>
      <div className="no-print">
        <PageHeader back={{ href: "/staff/receipts", label: "Receipts & statements" }} title={doc.kind === "receipt" ? "Tax receipt" : "Yearly statement"} />
      </div>
      <ReceiptDocument doc={doc} />
    </>
  );
}
