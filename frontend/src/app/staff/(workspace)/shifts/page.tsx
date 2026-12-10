import Link from "next/link";
import type { Metadata } from "next";
import { db } from "~/server/db";
import { VOLUNTEER, orgScope, requireStaff } from "~/server/auth";
import { ShiftForm } from "~/components/staff-forms";
import { Empty, Flash, PageHeader, Stat, StatusBadge } from "~/components/ui";
import { date, hoursBetween, time } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Shifts & rosters" };

export default async function ShiftsPage({ searchParams }: { searchParams: SearchParams }) {
  const staff = await requireStaff(VOLUNTEER);
  const sp = await searchParams;
  const scope = orgScope(staff);
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const [shifts, orgs, events, attended] = await Promise.all([
    db.volunteerShift.findMany({
      where: { ...scope, endsAt: { gte: new Date(now.getTime() - 14 * 86_400_000) } },
      orderBy: { startsAt: "asc" },
      include: { organization: true, signups: { where: { status: { not: "CANCELLED" } }, select: { status: true } } },
    }),
    db.organization.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.event.findMany({ where: { ...scope, endsAt: { gte: now } }, orderBy: { startsAt: "asc" } }),
    db.shiftSignup.findMany({ where: { status: "ATTENDED", shift: { ...scope, startsAt: { gte: monthStart } } }, include: { shift: true } }),
  ]);
  const hours = Math.round(attended.reduce((s, a) => s + hoursBetween(a.shift.startsAt, a.shift.endsAt), 0));
  const upcoming = shifts.filter((s) => s.startsAt >= now);
  const toMark = shifts.filter((s) => s.endsAt < now && s.signups.some((x) => x.status === "SIGNED_UP")).length;

  return (
    <>
      <PageHeader title="Shifts & rosters" description="Publish volunteer shifts, see who's coming and record attendance." />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <div className="grid gap-4 md:grid-cols-3">
        <Stat label="Upcoming shifts" icon="calendar" value={upcoming.length} sub={`${upcoming.reduce((s, x) => s + Math.max(0, x.slots - x.signups.length), 0)} spots still open`} />
        <Stat label="Hours this month" icon="clock" value={hours} sub={`${attended.length} attended sign-ups`} />
        <Stat label="Attendance to record" icon="alert" value={toMark} tone={toMark ? "amber" : "white"} sub="Finished shifts with unmarked volunteers" />
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <section className="table-wrap">
          {shifts.length ? (
            <div className="table-scroll">
              <table className="table">
                <thead><tr><th>Shift</th><th>When</th><th className="text-right">Roster</th><th>Status</th></tr></thead>
                <tbody>
                  {shifts.map((s) => (
                    <tr key={s.id} className={s.endsAt < now ? "opacity-70" : undefined}>
                      <td><Link href={`/staff/shifts/${s.id}`} className="font-medium hover:text-brand-700">{s.title}</Link><p className="text-[12px] text-ink-muted">{s.organization.name} · {s.location}</p></td>
                      <td className="whitespace-nowrap">{date(s.startsAt)}<p className="text-[12px] text-ink-muted">{time(s.startsAt)}–{time(s.endsAt)}</p></td>
                      <td className="num text-right">{s.signups.length} / {s.slots}</td>
                      <td><StatusBadge status={s.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty icon="hand" title="No shifts yet">Use the form to publish your first shift.</Empty>
          )}
        </section>
        <div>
          <h2 className="mb-3 text-[15px] font-semibold">Publish a shift</h2>
          <ShiftForm orgs={orgs} events={events} locked={Boolean(staff.organizationId)} />
        </div>
      </div>
    </>
  );
}
