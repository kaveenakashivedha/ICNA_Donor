// @ts-nocheck
import { requireDonor } from "~/lib/auth";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ReceiptDocument, loadDocument } from "~/components/receipt-doc";
import { Icon } from "~/components/ui";

export const metadata: Metadata = { title: "Receipt" };

export default async function ReceiptPage({ params }: { params: Promise<{ number: string }> }) {
  const donor = await requireDonor();
  const doc = await loadDocument(decodeURIComponent((await params).number), donor.id);
  if (!doc) notFound();
  return (
    <>
      <Link href="/portal/receipts" className="no-print mb-4 inline-flex items-center gap-1 text-[13px] font-medium text-ink-muted hover:text-ink">
        <Icon name="chevronRight" size={14} className="rotate-180" /> My receipts
      </Link>
      <ReceiptDocument doc={doc} />
    </>
  );
}
