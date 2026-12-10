import type { Metadata } from "next";
import { db } from "~/server/db";
import { requireDonor } from "~/server/auth";
import { shiftAction } from "~/app/actions/portal";
import { Empty, Flash, Icon, OrgMark, PageHeader, Stat, StatusBadge } from "~/components/ui";
import { date, hoursBetween, time } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Volunteer" };

export default async function VolunteerPage({ searchParams }: { searchParams: SearchParams }) {
  const donor = await requireDonor();
  const sp = await searchParams;
  const now = new Date();
  const [open, mine] = await Promise.all([
    db.volunteerShift.findMany({
      where: { status: "PUBLISHED", startsAt: { gte: now } },
      orderBy: { startsAt: "asc" },
      include: { organization: true, event: true, signups: { where: { status: { in: ["SIGNED_UP", "ATTENDED"] } }, select: { donorId: true } } },
    }),
    db.shiftSignup.findMany({
      where: { donorId: donor.id, status: { not: "CANCELLED" } },
      orderBy: { shift: { startsAt: "desc" } },
      include: { shift: { include: { organization: true } } },
    }),
  ]);
  const upcoming = mine.filter((s) => s.shift.startsAt >= now && s.status === "SIGNED_UP");
  const past = mine.filter((s) => s.shift.startsAt < now);
  const hours = Math.round(past.filter((s) => s.status === "ATTENDED").reduce((sum, s) => sum + hoursBetween(s.shift.startsAt, s.shift.endsAt), 0) * 10) / 10;
  const joined = new Set(upcoming.map((s) => s.shiftId));

  return (
    <>
      <PageHeader title="Volunteer" description="Give your time. Sign up for shifts and keep track of your volunteer hours." />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <div className="grid gap-4 md:grid-cols-3">
        <Stat label="Upcoming shifts" icon="calendar" value={upcoming.length} sub={upcoming[0] ? `Next: ${date(upcoming[0].shift.startsAt)}` : "None booked"} />
        <Stat label="Hours volunteered" icon="clock" value={hours} sub="From attended shifts" />
        <Stat label="Shifts attended" icon="hand" value={past.filter((s) => s.status === "ATTENDED").length} sub="Thank you!" tone="green" />
      </div>

      {upcoming.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-[15px] font-semibold">Your upcoming shifts</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {upcoming.map((s) => (
              <div key={s.id} className="card flex items-center gap-4 p-4">
                <OrgMark org={s.shift.organization} size={40} />
                <div className="min-w-0 flex-1 text-[13px]">
                  <p className="font-semibold">{s.shift.title}</p>
                  <p className="text-ink-muted">{date(s.shift.startsAt, "long")} · {time(s.shift.startsAt)}–{time(s.shift.endsAt)}</p>
                  <p className="text-ink-muted">{s.shift.location}</p>
                </div>
                <form action={shiftAction}>
                  <input type="hidden" name="shiftId" value={s.shiftId} />
                  <input type="hidden" name="intent" value="leave" />
                  <button type="submit" className="btn-ghost btn-sm">Leave</button>
                </form>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="mt-8">
        <h2 className="mb-3 text-[15px] font-semibold">Open shifts</h2>
        {open.length ? (
          <div className="table-wrap">
            <div className="table-scroll">
              <table className="table">
                <thead>
                  <tr>
                    <th>Shift</th>
                    <th>When</th>
                    <th>Where</th>
                    <th>Spots</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {open.map((s) => {
                    const left = s.slots - s.signups.length;
                    return (
                      <tr key={s.id}>
                        <td>
                          <div className="flex items-center gap-3">
                            <OrgMark org={s.organization} size={30} />
                            <div>
                              <p className="font-medium">{s.title}</p>
                              <p className="text-[12px] text-ink-muted">{s.organization.name}{s.event ? ` · ${s.event.title}` : ""}</p>
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap">
                          <p>{date(s.startsAt)}</p>
                          <p className="text-[12px] text-ink-muted">{time(s.startsAt)} – {time(s.endsAt)}</p>
                        </td>
                        <td className="text-ink-soft"><span className="inline-flex items-center gap-1"><Icon name="pin" size={13} />{s.location}</span></td>
                        <td className="num whitespace-nowrap">{left > 0 ? `${left} of ${s.slots}` : <span className="text-ink-muted">Full</span>}</td>
                        <td className="text-right">
                          {joined.has(s.id) ? (
                            <span className="text-[13px] font-medium text-brand-700">Signed up</span>
                          ) : (
                            <form action={shiftAction}>
                              <input type="hidden" name="shiftId" value={s.id} />
                              <button type="submit" disabled={left <= 0} className="btn-primary btn-sm">Sign up</button>
                            </form>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="card"><Empty icon="hand" title="No open shifts">New volunteer opportunities are posted here.</Empty></div>
        )}
      </section>

      {past.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-[15px] font-semibold">History</h2>
          <div className="table-wrap">
            <table className="table">
              <tbody>
                {past.map((s) => (
                  <tr key={s.id}>
                    <td className="font-medium">{s.shift.title}</td>
                    <td className="text-ink-muted">{s.shift.organization.name}</td>
                    <td className="whitespace-nowrap">{date(s.shift.startsAt)}</td>
                    <td className="num">{hoursBetween(s.shift.startsAt, s.shift.endsAt).toFixed(1)} h</td>
                    <td><StatusBadge status={s.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
