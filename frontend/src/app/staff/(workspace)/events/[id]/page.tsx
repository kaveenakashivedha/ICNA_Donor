import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { db } from "~/server/db";
import { VOLUNTEER, canSeeOrg, requireStaff } from "~/server/auth";
import { EventForm } from "~/components/staff-forms";
import { Flash, PageHeader, StatusBadge } from "~/components/ui";
import { date, dateTime } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Event" };

export default async function EventPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const staff = await requireStaff(VOLUNTEER);
  const sp = await searchParams;
  const id = Number((await params).id);
  const event = Number.isInteger(id)
    ? await db.event.findUnique({ where: { id }, include: { rsvps: { include: { donor: true }, orderBy: { createdAt: "asc" } }, shifts: { include: { _count: { select: { signups: { where: { status: { in: ["SIGNED_UP", "ATTENDED"] } } } } } } } } })
    : null;
  if (!event || !canSeeOrg(staff, event.organizationId)) notFound();
  const orgs = await db.organization.findMany({ where: { isActive: true }, orderBy: { name: "asc" } });
  const going = event.rsvps.reduce((s, r) => s + 1 + r.guests, 0);

  return (
    <>
      <PageHeader back={{ href: "/staff/events", label: "Events" }} title={<span className="flex items-center gap-3">{event.title}<StatusBadge status={event.status} /></span>} description={`${date(event.startsAt, "long")} · ${going} attending${event.capacity ? ` of ${event.capacity}` : ""}`} />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <div className="grid gap-6 xl:grid-cols-[1.3fr_1fr]">
        <EventForm event={event} orgs={orgs} locked={Boolean(staff.organizationId)} />
        <div className="space-y-6">
          <section className="table-wrap">
            <h2 className="px-5 pt-5 text-[15px] font-semibold">RSVPs ({event.rsvps.length})</h2>
            <table className="table mt-3">
              <tbody>
                {event.rsvps.map((r) => (
                  <tr key={r.id}>
                    <td>{r.donor.firstName} {r.donor.lastName}<p className="text-[12px] text-ink-muted">{r.donor.email}</p></td>
                    <td className="num">{r.guests ? `+${r.guests}` : ""}</td>
                    <td className="text-[12px] text-ink-muted">{dateTime(r.createdAt)}</td>
                  </tr>
                ))}
                {!event.rsvps.length && <tr><td className="text-ink-muted">No RSVPs yet.</td></tr>}
              </tbody>
            </table>
          </section>
          <section className="card card-pad">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-semibold">Volunteer shifts</h2>
              <Link href="/staff/shifts" className="link text-[13px]">Add shift</Link>
            </div>
            <ul className="mt-3 divide-y divide-line text-[13px]">
              {event.shifts.map((s) => (
                <li key={s.id} className="flex justify-between py-2.5">
                  <Link href={`/staff/shifts/${s.id}`} className="font-medium hover:text-brand-700">{s.title}</Link>
                  <span className="num text-ink-muted">{s._count.signups} / {s.slots}</span>
                </li>
              ))}
              {!event.shifts.length && <li className="py-2 text-ink-muted">No shifts linked to this event.</li>}
            </ul>
          </section>
        </div>
      </div>
    </>
  );
}
