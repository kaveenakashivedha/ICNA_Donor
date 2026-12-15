import type { Metadata } from "next";
import Link from "next/link";
import { cancelMyOfflineAction } from "~/actions/offline";
import { OfflineForm } from "~/components/offline-form";
import { OfflineRecordCard } from "~/components/offline-record";
import { CardHeader, Flash, PageHeader, Pager } from "~/components/ui";
import { apiGet } from "~/lib/api";
import { accessToken, requireDonor } from "~/lib/auth";
import { param, qs, type SearchParams } from "~/lib/form";
import type { DesignationOptions } from "~/lib/giving";
import { DONOR_CAN_CHANGE, GIVE_OFFLINE, OFFLINE_METHOD, OFFLINE_PAGE_SIZE, today, type OfflinePage, type OfflineRecord } from "~/lib/offline";

export const metadata: Metadata = { title: "Offline donations & pledges" };

function Records({ records }: { records: OfflineRecord[] }) {
  return (
    <div className="space-y-3">
      {records.map((r) => (
        <OfflineRecordCard key={r.id} record={r}>
          {DONOR_CAN_CHANGE.includes(r.review_status) && (
            <>
              <Link href={`/portal/offline/${r.kind}/${r.id}`} className="btn-secondary btn-sm">Edit</Link>
              <details>
                <summary className="btn-ghost btn-sm cursor-pointer list-none text-red-700">Cancel</summary>
                <form action={cancelMyOfflineAction} className="mt-2">
                  <input type="hidden" name="kind" value={r.kind} />
                  <input type="hidden" name="id" value={r.id} />
                  <button className="btn-danger btn-sm">Yes, cancel this record</button>
                </form>
              </details>
            </>
          )}
        </OfflineRecordCard>
      ))}
    </div>
  );
}

export default async function OfflinePage({ searchParams }: { searchParams: SearchParams }) {
  await requireDonor();
  const sp = await searchParams;
  const page = Math.max(1, Math.floor(Number(param(sp, "page"))) || 1);
  const token = await accessToken();
  // A page past the end of one list is simply empty, because the two lists differ in length
  const list = (kind: string) =>
    apiGet<OfflinePage>(`/api/v1/donations/offline/${kind}/${qs({ page })}`, token).catch((error) => {
      if (error?.status === 404 && page > 1) return { count: 0, results: [] };
      throw error;
    });
  const [options, gifts, pledges] = await Promise.all([
    apiGet<DesignationOptions>("/api/v1/donations/options/", token),
    list("gifts"),
    list("pledges"),
  ]);

  const method = param(sp, "method") ?? "";
  const start = GIVE_OFFLINE.includes(method)
    ? {
        method,
        amount: param(sp, "amount") ?? "",
        donate_to: param(sp, "donate_to") ?? "",
        donation_type: param(sp, "donation_type") ?? "",
        project: param(sp, "project") ?? "",
        message: param(sp, "message") ?? "",
      }
    : undefined;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Offline donations & pledges" description="Keep a record of cash, cheque, e-transfer, bank deposit or pay-later giving. These records are not tax eligible until Finance confirms them." />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      {start && (
        <p className="mb-4 rounded-lg border border-line bg-brand-50 p-4 text-[14px]">
          Make the {OFFLINE_METHOD[method].replace("Bank", "bank")} through your own bank, then add the payment reference below and submit. No money is taken here. Finance confirms your gift once it arrives.
        </p>
      )}
      {/* The key empties the form once a record is saved, so it is not sent twice */}
      <OfflineForm key={`${gifts.count}-${pledges.count}`} options={options} today={today()} start={start} />
      {gifts.results.length > 0 && <section className="mt-8"><CardHeader title="Your offline donations" icon="file" /><Records records={gifts.results} /></section>}
      {pledges.results.length > 0 && <section className="mt-8"><CardHeader title="Your pledges" icon="repeat" /><Records records={pledges.results} /></section>}
      <Pager page={page} pages={Math.ceil(Math.max(gifts.count, pledges.count) / OFFLINE_PAGE_SIZE)} hrefFor={(p) => `/portal/offline${qs({ page: p })}`} />
    </div>
  );
}
