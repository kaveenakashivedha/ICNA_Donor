import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { db } from "~/server/db";
import { VOLUNTEER, canSeeOrg, requireStaff } from "~/server/auth";
import { attendanceAction } from "~/app/actions/staff";
import { ShiftForm } from "~/components/staff-forms";
import { Flash, PageHeader, StatusBadge } from "~/components/ui";
import { date, time } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Shift roster" };

export default async function ShiftPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const staff = await requireStaff(VOLUNTEER);
  const sp = await searchParams;
  const id = Number((await params).id);
  const shift = Number.isInteger(id) ? await db.volunteerShift.findUnique({ where: { id }, include: { signups: { include: { donor: true }, orderBy: { createdAt: "asc" } } } }) : null;
  if (!shift || !canSeeOrg(staff, shift.organizationId)) notFound();
  const [orgs, events] = await Promise.all([
    db.organization.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.event.findMany({ where: { organizationId: shift.organizationId }, orderBy: { startsAt: "desc" }, take: 30 }),
  ]);
  const active = shift.signups.filter((s) => s.status !== "CANCELLED");
  const started = shift.startsAt <= new Date();

  return (
    <>
      <PageHeader back={{ href: "/staff/shifts", label: "Shifts & rosters" }} title={shift.title} description={`${date(shift.startsAt, "long")} · ${time(shift.startsAt)}–${time(shift.endsAt)} · ${active.length} of ${shift.slots} volunteers`} />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <div className="grid gap-6 xl:grid-cols-[1fr_1fr]">
        <section className="table-wrap">
          <h2 className="px-5 pt-5 text-[15px] font-semibold">Roster</h2>
          <table className="table mt-3">
            <tbody>
              {shift.signups.map((s) => (
                <tr key={s.id} className={s.status === "CANCELLED" ? "opacity-50" : undefined}>
                  <td>{s.donor.firstName} {s.donor.lastName}<p className="text-[12px] text-ink-muted">{s.donor.email}{s.donor.phone ? ` · ${s.donor.phone}` : ""}</p></td>
                  <td><StatusBadge status={s.status} /></td>
                  <td className="text-right">
                    {started && s.status !== "CANCELLED" && (
                      <div className="flex justify-end gap-1">
                        {(["ATTENDED", "NO_SHOW"] as const).map((st) => (
                          <form key={st} action={attendanceAction}>
                            <input type="hidden" name="signupId" value={s.id} />
                            <input type="hidden" name="status" value={st} />
                            <button className={`btn-sm btn ${s.status === st ? "bg-brand-700 text-white" : "btn-secondary"}`}>{st === "ATTENDED" ? "Attended" : "No-show"}</button>
                          </form>
                        ))}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {!shift.signups.length && <tr><td className="text-ink-muted">No one has signed up yet.</td></tr>}
            </tbody>
          </table>
          {!started && active.length > 0 && <p className="border-t border-line px-5 py-3 text-[12px] text-ink-muted">Attendance can be recorded once the shift starts.</p>}
        </section>
        <ShiftForm shift={shift} orgs={orgs} events={events} locked={Boolean(staff.organizationId)} />
      </div>
    </>
  );
}
