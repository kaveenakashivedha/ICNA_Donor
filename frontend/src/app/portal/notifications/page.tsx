import type { Metadata } from "next";
import { Empty, PageHeader, Pager } from "~/components/ui";
import { apiGet } from "~/lib/api";
import { accessToken, requireDonor } from "~/lib/auth";
import { PAGE_SIZE, type Page } from "~/lib/finance";
import { param, qs, type SearchParams } from "~/lib/form";
import { dateTime } from "~/lib/format";

export const metadata: Metadata = { title: "Notifications" };

type Notice = { id: string; subject: string; body: string; created_at: string };

export default async function NotificationsPage({ searchParams }: { searchParams: SearchParams }) {
  await requireDonor();
  const page = Math.max(1, Math.floor(Number(param(await searchParams, "page"))) || 1);
  const notices = await apiGet<Page<Notice>>(`/api/v1/communications/mine/${qs({ page })}`, await accessToken());
  return (
    <>
      <PageHeader title="Notifications" description="Everything the portal has written to you." />
      <div className="card">
        {notices.results.length ? (
          <ul className="divide-y divide-line">
            {notices.results.map((n) => (
              <li key={n.id}>
                <details className="px-5 py-4">
                  <summary className="cursor-pointer font-medium">{n.subject}<span className="block text-[12px] font-normal text-ink-muted">{dateTime(n.created_at)}</span></summary>
                  <p className="mt-3 whitespace-pre-line break-words text-[13px] text-ink-soft">{n.body}</p>
                </details>
              </li>
            ))}
          </ul>
        ) : <Empty icon="bell" title="No notifications">Receipts and updates about your giving will appear here.</Empty>}
      </div>
      <Pager page={page} pages={Math.ceil(notices.count / PAGE_SIZE)} hrefFor={(p) => `/portal/notifications${qs({ page: p })}`} />
    </>
  );
}
