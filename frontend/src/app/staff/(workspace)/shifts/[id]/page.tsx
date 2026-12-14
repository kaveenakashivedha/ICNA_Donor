import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { addVolunteerAction, attendanceAction, removeShiftAction, removeVolunteerAction } from "~/actions/volunteering";
import { KeepForm } from "~/components/keep-form";
import { Empty, Flash, Icon, PageHeader } from "~/components/ui";
import { ShiftForm } from "~/components/volunteer-forms";
import { ApiError, apiGet } from "~/lib/api";
import { VOLUNTEER, accessToken, requireStaff } from "~/lib/auth";
import { param, qs, type SearchParams } from "~/lib/form";
import { period, type Roster } from "~/lib/volunteering";

export const metadata: Metadata = { title: "Shift roster" };

type Person = { id: string; name: string; email: string };

export default async function ShiftPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  await requireStaff(VOLUNTEER);
  const sp = await searchParams;
  const q = param(sp, "q")?.trim() ?? "";
  const token = await accessToken();
  const [shift, found] = await Promise.all([
    apiGet<Roster>(`/api/v1/volunteer/manage/shifts/${encodeURIComponent((await params).id)}/`, token).catch((error) => {
      if (error instanceof ApiError && error.status === 404) notFound();
      throw error;
    }),
    q ? apiGet<{ results: Person[] }>(`/api/v1/donor/search/${qs({ q })}`, token) : { results: [] },
  ]);
  const onRoster = new Set(shift.roster.map((r) => r.volunteer_id));
  const recorded = shift.roster.map((r) => `${r.id}${r.status}${r.hours}`).join();

  return (
    <>
      <PageHeader back={{ href: `/staff/shifts?job=${shift.job_id}`, label: "Volunteer administration" }} title={shift.job} description={`${period(shift.starts_at, shift.ends_at)} · ${shift.event}${shift.location && ` · ${shift.location}`}`} />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      {shift.cancelled && <Flash error={`This shift is cancelled.${shift.cancel_reason && ` Reason: ${shift.cancel_reason}`}`} />}
      <div className="grid items-start gap-6 xl:grid-cols-[3fr_2fr]">
        <section className="card min-w-0">
          <div className="flex items-baseline justify-between gap-3 px-5 py-4">
            <h2 className="text-[15px] font-semibold">Roster</h2>
            <span className="num text-[13px] text-ink-muted">{shift.filled} of {shift.places} filled</span>
          </div>
          <div className="border-t border-line">
            {!shift.roster.length && <Empty icon="users" title="Nobody is on this roster" />}
            {shift.roster.length > 0 && !shift.started && (
              <ul className="divide-y divide-line">
                {shift.roster.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 px-5 py-3">
                    <div className="min-w-0"><p className="font-medium">{r.name || r.email}</p>{r.name && <p className="truncate text-[12px] text-ink-muted">{r.email}</p>}</div>
                    <form action={removeVolunteerAction}>
                      <input type="hidden" name="id" value={shift.id} />
                      <input type="hidden" name="signup" value={r.id} />
                      <input type="hidden" name="name" value={r.name || r.email} />
                      <button className="btn-ghost btn-sm" aria-label={`Remove ${r.name || r.email}`}>Remove</button>
                    </form>
                  </li>
                ))}
                <li className="px-5 py-3 text-[13px] text-ink-muted">Attendance can be recorded once the shift starts.</li>
              </ul>
            )}
            {shift.roster.length > 0 && shift.started && (
              // The key shows the saved values again after each save
              <KeepForm key={recorded} action={attendanceAction} button="Save attendance" className="card-pad">
                <ul className="space-y-4">
                  {shift.roster.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center gap-3">
                      <div className="min-w-40 flex-1"><p className="font-medium">{r.name || r.email}</p>{r.name && <p className="text-[12px] text-ink-muted">{r.email}</p>}</div>
                      <select name={`status-${r.id}`} defaultValue={r.status} aria-label={`Attendance of ${r.name || r.email}`} className="input w-40">
                        <option value="confirmed">Not recorded</option>
                        <option value="completed">Completed</option>
                        <option value="no_show">No-show</option>
                      </select>
                      <label className="flex items-center gap-2 text-[13px]"><input name={`hours-${r.id}`} type="number" step="0.25" min="0" max="24" defaultValue={Number(r.hours ?? shift.hours)} aria-label={`Hours of ${r.name || r.email}`} className="input num w-20" /> hours</label>
                      <input type="hidden" name="signup" value={r.id} />
                    </li>
                  ))}
                </ul>
                <p className="mt-4 text-[13px] text-ink-muted">Hours count only for people marked Completed.</p>
                <input type="hidden" name="id" value={shift.id} />
              </KeepForm>
            )}
          </div>
        </section>

        {!shift.cancelled && (
          <div className="space-y-4">
            <section className="card card-pad">
              <h2 className="text-[15px] font-semibold">Add someone</h2>
              {shift.open ? (
                <>
                  <p className="text-[13px] text-ink-muted">Finds people who have signed in to the portal.</p>
                  <form className="mt-3 flex gap-2">
                    <input name="q" defaultValue={q} required placeholder="Name or email" aria-label="Name or email" className="input" />
                    <button className="btn-secondary"><Icon name="search" size={16} /> Search</button>
                  </form>
                  {q && (
                    <ul className="mt-3 space-y-2">
                      {found.results.map((p) => (
                        <li key={p.id} className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 text-[13px]">
                          <span className="min-w-0"><span className="block font-medium">{p.name || p.email}</span>{p.name && <span className="block truncate text-ink-muted">{p.email}</span>}</span>
                          {onRoster.has(p.id) ? <span className="text-ink-muted">On the roster</span> : (
                            <form action={addVolunteerAction}>
                              <input type="hidden" name="id" value={shift.id} />
                              <input type="hidden" name="volunteer" value={p.id} />
                              <input type="hidden" name="name" value={p.name || p.email} />
                              <button className="btn-primary btn-sm" aria-label={`Add ${p.name || p.email}`}>Add</button>
                            </form>
                          )}
                        </li>
                      ))}
                      {!found.results.length && <li className="text-[13px] text-ink-muted">Nobody found.</li>}
                    </ul>
                  )}
                </>
              ) : <p className="mt-1 text-[13px] text-ink-muted">This shift is full.</p>}
            </section>
            {!shift.started && (
              <section className="card card-pad">
                <h2 className="mb-3 text-[15px] font-semibold">Change the shift</h2>
                <ShiftForm key={`${shift.starts_at}${shift.hours}${shift.places}`} jobId={shift.job_id} shift={shift} />
                {shift.filled > 0 && <p className="mt-3 text-[13px] text-ink-muted">If the time changes, everyone on the roster is told by email.</p>}
              </section>
            )}
            {(!shift.started || !shift.ever_joined) && (
              <details className="card card-pad">
                <summary className="cursor-pointer font-medium">{shift.ever_joined ? "Cancel this shift" : "Delete this shift"}</summary>
                <KeepForm action={removeShiftAction} button={shift.ever_joined ? "Cancel the shift" : "Delete for good"} danger className="mt-3">
                  {shift.ever_joined && (
                    <>
                      <label htmlFor="reason" className="label">Reason</label>
                      <textarea id="reason" name="reason" rows={3} maxLength={500} required={shift.filled > 0} className="input" />
                      <p className="hint">Volunteers see this in the email.</p>
                    </>
                  )}
                  <input type="hidden" name="id" value={shift.id} />
                  <input type="hidden" name="job" value={shift.job_id} />
                  <input type="hidden" name="cancel" value={String(shift.ever_joined)} />
                </KeepForm>
              </details>
            )}
          </div>
        )}
      </div>
    </>
  );
}
