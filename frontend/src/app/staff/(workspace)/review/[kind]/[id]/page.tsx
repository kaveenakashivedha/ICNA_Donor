import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { OfflineForm } from "~/components/offline-form";
import { PageHeader } from "~/components/ui";
import { FINANCE, requireStaff } from "~/lib/auth";
import { today } from "~/lib/offline";
import { loadForEdit } from "~/lib/offline-edit";

export const metadata: Metadata = { title: "Edit offline record" };

export default async function EditReviewPage({ params }: { params: Promise<{ kind: string; id: string }> }) {
  await requireStaff(FINANCE);
  const { kind, id } = await params;
  const { record, options } = await loadForEdit("review", kind, id);
  const back = `/staff/review?kind=${record.kind}`;
  if (record.review_status !== "pending") redirect(`${back}&error=This+record+has+already+been+reviewed.`);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader back={{ href: back, label: "Offline giving review" }} title={record.kind === "gifts" ? "Edit offline donation" : "Edit pledge"} description={[record.donor_name, record.donor_email].filter(Boolean).join(" · ")} />
      <OfflineForm staff options={options} today={today()} record={record} />
    </div>
  );
}
