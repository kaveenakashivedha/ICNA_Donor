import Link from "next/link";
import type { Metadata } from "next";
import { db } from "~/server/db";
import { VOLUNTEER, orgScope, requireStaff } from "~/server/auth";
import { Empty, Flash, Icon, PageHeader, StatusBadge } from "~/components/ui";
import { date, time } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Events" };

export default async function StaffEventsPage({ searchParams }: { searchParams: SearchParams }) {
  const staff = await requireStaff(VOLUNTEER);
  const sp = await searchParams;
  const past = param(sp, "view") === "past";
  const now = new Date();
  const events = await db.event.findMany({
    where: { ...orgScope(staff), ...(past ? { endsAt: { lt: now } } : { endsAt: { gte: now } }) },
    orderBy: { startsAt: past ? "desc" : "asc" },
    include: { organization: true, rsvps: { select: { guests: true } }, _count: { select: { shifts: true } } },
  });
  return (
    <>
      <PageHeader title="Events" description="Publish fundraisers and community events. Donors RSVP from their portal." actions={<Link href="/staff/events/new" className="btn-primary"><Icon name="plus" size={15} /> New event</Link>} />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <nav className="mb-3 flex gap-1" aria-label="Event period">
        <Link href="/staff/events" aria-current={!past ? "page" : undefined} className={`btn btn-sm ${!past ? "bg-brand-700 text-white" : "btn-secondary"}`}>Upcoming</Link>
        <Link href="/staff/events?view=past" aria-current={past ? "page" : undefined} className={`btn btn-sm ${past ? "bg-brand-700 text-white" : "btn-secondary"}`}>Past</Link>
      </nav>
      <div className="table-wrap">
        {events.length ? (
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>Event</th><th>When</th><th>Where</th><th className="text-right">Attending</th><th>Shifts</th><th>Status</th></tr></thead>
              <tbody>
                {events.map((e) => {
                  const going = e.rsvps.reduce((s, r) => s + 1 + r.guests, 0);
                  return (
                    <tr key={e.id} className="hover:bg-canvas/70">
                      <td><Link href={`/staff/events/${e.id}`} className="font-medium hover:text-brand-700">{e.title}</Link><p className="text-[12px] text-ink-muted">{e.organization.name}</p></td>
                      <td className="whitespace-nowrap">{date(e.startsAt)}<p className="text-[12px] text-ink-muted">{time(e.startsAt)}</p></td>
                      <td className="text-ink-soft">{e.location}</td>
                      <td className="num text-right">{going}{e.capacity ? <span className="text-ink-muted"> / {e.capacity}</span> : ""}</td>
                      <td className="num">{e._count.shifts}</td>
                      <td><StatusBadge status={e.status} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty icon="calendar" title={past ? "No past events" : "No upcoming events"} action={<Link href="/staff/events/new" className="btn-primary">Create an event</Link>} />
        )}
      </div>
    </>
  );
}
