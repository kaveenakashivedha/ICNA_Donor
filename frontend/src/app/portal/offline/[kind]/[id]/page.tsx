import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { OfflineForm } from "~/components/offline-form";
import { PageHeader } from "~/components/ui";
import { loadForEdit } from "~/lib/offline-edit";
import { requireDonor } from "~/lib/auth";
import { DONOR_CAN_CHANGE, today } from "~/lib/offline";

export const metadata: Metadata = { title: "Edit offline record" };

export default async function EditOfflinePage({ params }: { params: Promise<{ kind: string; id: string }> }) {
  await requireDonor();
  const { kind, id } = await params;
  const { record, options } = await loadForEdit("offline", kind, id);
  if (!DONOR_CAN_CHANGE.includes(record.review_status)) redirect("/portal/offline?error=Finance+has+already+reviewed+this+record.");
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader back={{ href: "/portal/offline", label: "Offline donations & pledges" }} title={record.kind === "gifts" ? "Edit offline donation" : "Edit pledge"} />
      {record.review_note && <p className="mb-4 rounded-lg bg-sun-50 px-4 py-3 text-[13px] text-sun-700">Finance asked: {record.review_note}</p>}
      <OfflineForm options={options} today={today()} record={record} />
    </div>
  );
}
