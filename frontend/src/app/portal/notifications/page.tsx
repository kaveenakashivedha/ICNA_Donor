import Link from "next/link";
import type { Metadata } from "next";
import { db } from "~/server/db";
import { requireDonor } from "~/server/auth";
import { markNotificationsReadAction } from "~/app/actions/portal";
import { Empty, Icon, PageHeader } from "~/components/ui";
import { dateTime } from "~/lib/format";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const donor = await requireDonor();
  const items = await db.notification.findMany({ where: { donorId: donor.id }, orderBy: { createdAt: "desc" }, take: 50 });
  const unread = items.filter((n) => !n.readAt).length;
  return (
    <>
      <PageHeader
        title="Notifications"
        description={unread ? `${unread} unread` : "You're all caught up."}
        actions={
          unread > 0 && (
            <form action={markNotificationsReadAction}>
              <button type="submit" className="btn-secondary">
                <Icon name="check" size={15} /> Mark all as read
              </button>
            </form>
          )
        }
      />
      <div className="card">
        {items.length ? (
          <ul className="divide-y divide-line">
            {items.map((n) => {
              const body = (
                <div className="flex gap-3 px-5 py-4">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.readAt ? "bg-transparent" : "bg-brand-600"}`} aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className={`text-[14px] ${n.readAt ? "" : "font-semibold"}`}>{n.title}</p>
                    <p className="text-[13px] text-ink-muted">{n.body}</p>
                    <p className="mt-1 text-[12px] text-ink-faint">{dateTime(n.createdAt)}</p>
                  </div>
                  {n.href && <Icon name="chevronRight" size={16} className="mt-1 text-ink-faint" />}
                </div>
              );
              return <li key={n.id}>{n.href ? <Link href={n.href} className="block hover:bg-canvas">{body}</Link> : body}</li>;
            })}
          </ul>
        ) : (
          <Empty icon="bell" title="No notifications">Receipts, reminders and updates will appear here.</Empty>
        )}
      </div>
    </>
  );
}
