import type { Metadata } from "next";
import { joinShiftAction, leaveShiftAction } from "~/actions/volunteering";
import { Badge, Empty, Flash, Icon, LabelBadge, PageHeader, Stat } from "~/components/ui";
import { apiGet } from "~/lib/api";
import { accessToken, requireDonor } from "~/lib/auth";
import { param, type SearchParams } from "~/lib/form";
import { date, plural } from "~/lib/format";
import { SIGNUP_STATUS, period, type CountedShift, type MyShift, type Shift } from "~/lib/volunteering";

export const metadata: Metadata = { title: "Volunteer" };

type Volunteering = { open: CountedShift[]; coming: MyShift[]; history: MyShift[]; completed: number; hours: number };

function ShiftCard({ shift, children }: { shift: Shift; children: React.ReactNode }) {
  return (
    <article className="card card-pad flex flex-col">
      <h3 className="font-semibold">{shift.job}</h3>
      <p className="text-[13px] text-ink-muted">{shift.event}</p>
      <p className="mt-3 flex items-center gap-1.5 text-[13px]"><Icon name="clock" size={14} /> {period(shift.starts_at, shift.ends_at)}</p>
      {shift.location && <p className="mt-1 flex items-center gap-1.5 text-[13px]"><Icon name="pin" size={14} /> {shift.location}</p>}
      {shift.description && <p className="mt-3 whitespace-pre-line text-[13px] text-ink-soft">{shift.description}</p>}
      <div className="mt-auto flex items-center justify-between gap-3 pt-4">{children}</div>
    </article>
  );
}

export default async function VolunteerPage({ searchParams }: { searchParams: SearchParams }) {
  await requireDonor();
  const sp = await searchParams;
  const v = await apiGet<Volunteering>("/api/v1/volunteer/", await accessToken());
  const joined = new Set(v.coming.map((s) => s.id));
  const open = v.open.filter((s) => !joined.has(s.id));
  return (
    <>
      <PageHeader title="Volunteer" description="Give your time. Join a shift and keep track of your hours." />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <div className="grid gap-4 md:grid-cols-3">
        <Stat label="Upcoming shifts" icon="calendar" value={v.coming.length} sub={v.coming[0] ? `Next: ${date(v.coming[0].starts_at)}` : "None yet"} />
        <Stat label="Hours volunteered" icon="clock" value={v.hours} sub="Recorded by the coordinator" />
        <Stat label="Shifts completed" icon="hand" value={v.completed} />
      </div>

      {v.coming.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-[15px] font-semibold">Your shifts</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {v.coming.map((s) => (
              <ShiftCard key={s.id} shift={s}>
                <Badge tone="green" icon="check">You are signed up</Badge>
                {s.can_leave && <form action={leaveShiftAction}><input type="hidden" name="id" value={s.id} /><button className="btn-ghost btn-sm" aria-label={`Leave ${s.job}`}>Leave shift</button></form>}
              </ShiftCard>
            ))}
          </div>
        </section>
      )}

      <section className="mt-8">
        <h2 className="mb-3 text-[15px] font-semibold">Open shifts</h2>
        {open.length ? (
          <div className="grid gap-4 md:grid-cols-2">
            {open.map((s) => (
              <ShiftCard key={s.id} shift={s}>
                <span className="text-[13px] text-ink-muted">{s.open ? `${plural(s.open, "place")} left` : "Full"}</span>
                {s.open > 0 && <form action={joinShiftAction}><input type="hidden" name="id" value={s.id} /><button className="btn-primary btn-sm" aria-label={`Join ${s.job}`}>Join shift</button></form>}
              </ShiftCard>
            ))}
          </div>
        ) : (
          <div className="card"><Empty icon="hand" title="No open shifts">New volunteer shifts are posted here.</Empty></div>
        )}
      </section>

      {v.history.length > 0 && (
        <section className="table-wrap mt-8">
          <h2 className="px-5 py-4 text-[15px] font-semibold">Past shifts</h2>
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>Shift</th><th>Date</th><th className="text-right">Hours</th><th>Status</th></tr></thead>
              <tbody>
                {v.history.map((s) => (
                  <tr key={s.id}>
                    <td><p className="font-medium">{s.job}</p><p className="text-[12px] text-ink-muted">{s.event}</p></td>
                    <td className="whitespace-nowrap">{date(s.starts_at)}</td>
                    <td className="num text-right">{s.logged_hours === null ? "—" : Number(s.logged_hours)}</td>
                    <td>{s.status === "confirmed" ? <Badge>Not recorded yet</Badge> : <LabelBadge labels={SIGNUP_STATUS} value={s.status} />}</td>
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
