import type { Metadata } from "next";
import Link from "next/link";
import { approveAction, cancelReviewAction, returnReviewAction } from "~/actions/offline";
import { OfflineRecordCard } from "~/components/offline-record";
import { Empty, Flash, Icon, PageHeader, Pager } from "~/components/ui";
import { apiGet } from "~/lib/api";
import { FINANCE, accessToken, requireStaff } from "~/lib/auth";
import { param, qs, type SearchParams } from "~/lib/form";
import { OFFLINE_PAGE_SIZE, isKind, type Kind, type OfflinePage } from "~/lib/offline";

export const metadata: Metadata = { title: "Offline giving review" };

export default async function ReviewPage({ searchParams }: { searchParams: SearchParams }) {
  const staff = await requireStaff(FINANCE);
  const sp = await searchParams;
  const requested = param(sp, "kind");
  const kind: Kind = isKind(requested) ? requested : "gifts";
  const status = param(sp, "status") === "reviewed" ? "reviewed" : "pending";
  const page = Math.max(1, Math.floor(Number(param(sp, "page"))) || 1);
  const token = await accessToken();
  const load = (k: Kind, s: string, p: number) => apiGet<OfflinePage>(`/api/v1/donations/review/${k}/${qs({ status: s, page: p })}`, token);
  const [records, gifts, pledges] = await Promise.all([load(kind, status, page), load("gifts", "pending", 1), load("pledges", "pending", 1)]);

  const tabs: { label: string; kind: Kind; status: string }[] = [
    { label: `Donations to review (${gifts.count})`, kind: "gifts", status: "pending" },
    { label: `Pledges to review (${pledges.count})`, kind: "pledges", status: "pending" },
    { label: "Reviewed donations", kind: "gifts", status: "reviewed" },
    { label: "Reviewed pledges", kind: "pledges", status: "reviewed" },
  ];

  return (
    <>
      <PageHeader
        title="Offline giving review"
        description="Approve offline donations to make them tax eligible, or add giving on behalf of a donor."
        actions={<Link href="/staff/review/new" className="btn-primary"><Icon name="plus" size={15} /> Add offline giving</Link>}
      />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <nav aria-label="Records" className="mb-4 flex flex-wrap gap-2">
        {tabs.map((t) => {
          const current = t.kind === kind && t.status === status;
          return <Link key={t.label} href={`/staff/review${qs({ kind: t.kind, status: t.status })}`} aria-current={current ? "page" : undefined} className={`rounded-full border px-3.5 py-1.5 text-[13px] font-medium ${current ? "border-ink bg-ink text-white" : "border-line bg-white hover:bg-mist"}`}>{t.label}</Link>;
        })}
      </nav>
      {records.results.length ? (
        <div className="space-y-3">
          {records.results.map((r) => {
            const own = r.donor_id === staff.id;
            return (
              <OfflineRecordCard key={r.id} record={r} showDonor>
                {r.review_status === "pending" && (
                  <>
                    <Link href={`/staff/review/${r.kind}/${r.id}`} className="btn-secondary btn-sm">Edit</Link>
                    <form action={approveAction}>
                      <input type="hidden" name="kind" value={r.kind} />
                      <input type="hidden" name="id" value={r.id} />
                      <input type="hidden" name="version" value={r.version} />
                      <button className="btn-primary btn-sm" disabled={own}>Approve</button>
                    </form>
                    <details>
                      <summary className="btn-ghost btn-sm cursor-pointer list-none">Return</summary>
                      <form action={returnReviewAction} className="mt-2 flex flex-wrap gap-2">
                        <input type="hidden" name="kind" value={r.kind} />
                        <input type="hidden" name="id" value={r.id} />
                        <input name="note" required maxLength={500} placeholder="What should the donor change?" aria-label="What should the donor change?" className="input w-72" />
                        <button className="btn-secondary btn-sm">Return to donor</button>
                      </form>
                    </details>
                    <details>
                      <summary className="btn-ghost btn-sm cursor-pointer list-none text-red-700">Cancel</summary>
                      <form action={cancelReviewAction} className="mt-2 flex flex-wrap gap-2">
                        <input type="hidden" name="kind" value={r.kind} />
                        <input type="hidden" name="id" value={r.id} />
                        <input name="note" required maxLength={500} placeholder="Reason (the donor sees this)" aria-label="Reason for cancelling" className="input w-72" />
                        <button className="btn-danger btn-sm">Cancel record</button>
                      </form>
                    </details>
                    {own && <p className="self-center text-[12px] text-ink-muted">This is your own giving, so another finance administrator must approve it.</p>}
                  </>
                )}
              </OfflineRecordCard>
            );
          })}
        </div>
      ) : (
        <div className="card">
          <Empty icon="checkCircle" title={status === "pending" ? "Nothing waiting for review" : "Nothing reviewed yet"}>
            {status === "pending" ? "New records will show up here." : "Approved, returned and cancelled records will show up here."}
          </Empty>
        </div>
      )}
      <Pager page={page} pages={Math.ceil(records.count / OFFLINE_PAGE_SIZE)} hrefFor={(p) => `/staff/review${qs({ kind, status, page: p })}`} />
    </>
  );
}
