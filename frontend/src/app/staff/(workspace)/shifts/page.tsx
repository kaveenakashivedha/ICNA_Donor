import type { Metadata } from "next";
import Link from "next/link";
import { publishJobAction } from "~/actions/volunteering";
import { Badge, Empty, Flash, Icon, PageHeader, Stat } from "~/components/ui";
import { ShiftForm } from "~/components/volunteer-forms";
import { VolunteerTabs } from "~/components/volunteer-tabs";
import { apiGet } from "~/lib/api";
import { VOLUNTEER, accessToken, requireStaff } from "~/lib/auth";
import { param, qs, type SearchParams } from "~/lib/form";
import { plural } from "~/lib/format";
import { period, type CountedShift, type Job } from "~/lib/volunteering";

export const metadata: Metadata = { title: "Volunteer administration" };

function ShiftTable({ shifts }: { shifts: CountedShift[] }) {
  return (
    <div className="table-scroll">
      <table className="table">
        <thead><tr><th>Shift</th><th>Coverage</th><th><span className="sr-only">Action</span></th></tr></thead>
        <tbody>
          {shifts.map((s) => (
            <tr key={s.id}>
              <td>{period(s.starts_at, s.ends_at)}<p className="text-[12px] text-ink-muted">{plural(s.hours, "hour")}</p></td>
              <td className="num whitespace-nowrap">{s.filled} of {s.places} filled</td>
              <td className="text-right"><Link href={`/staff/shifts/${s.id}`} className="btn-secondary btn-sm">Open</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function VolunteerAdministrationPage({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff(VOLUNTEER);
  const sp = await searchParams;
  const token = await accessToken();
  const { results: jobs } = await apiGet<{ results: Job[] }>("/api/v1/volunteer/manage/", token);
  const q = param(sp, "q")?.trim() ?? "";
  const status = param(sp, "status") ?? "";
  const shown = jobs.filter((j) => `${j.name} ${j.event}`.toLowerCase().includes(q.toLowerCase()) && (!status || j.is_published === (status === "published")));
  const job = jobs.find((j) => j.id === param(sp, "job")) ?? shown[0];
  const shifts = job ? (await apiGet<{ results: CountedShift[] }>(`/api/v1/volunteer/manage/jobs/${job.id}/`, token)).results : [];
  const now = Date.now();
  const coming = shifts.filter((s) => Date.parse(s.ends_at) >= now).reverse();
  const past = shifts.filter((s) => Date.parse(s.ends_at) < now);
  const total = (key: "shifts" | "open" | "filled") => jobs.reduce((sum, j) => sum + j[key], 0);

  return (
    <>
      <PageHeader title="Volunteer administration" description="Create jobs, schedule shifts and keep their rosters." actions={<Link href="/staff/shifts/jobs/new" className="btn-primary"><Icon name="plus" size={15} /> Create job</Link>} />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <VolunteerTabs current="/staff/shifts" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Volunteer jobs" icon="hand" value={jobs.length} sub={`${jobs.filter((j) => j.is_published).length} published`} />
        <Stat label="Scheduled shifts" icon="calendar" value={total("shifts")} sub="Still to come" />
        <Stat label="Open places" icon="users" value={total("open")} />
        <Stat label="Places filled" icon="checkCircle" value={total("filled")} />
      </div>
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[320px_1fr]">
        <section className="card">
          <form className="flex flex-wrap gap-2 border-b border-line p-4">
            <input name="q" defaultValue={q} placeholder="Search jobs or events" aria-label="Search jobs or events" className="input" />
            <select name="status" defaultValue={status} aria-label="Status" className="input flex-1">
              <option value="">All jobs</option>
              <option value="published">Published</option>
              <option value="draft">Draft</option>
            </select>
            <button className="btn-secondary">Filter</button>
          </form>
          <ul className="p-2">
            {shown.map((j) => (
              <li key={j.id}>
                <Link href={`/staff/shifts${qs({ q, status, job: j.id })}`} aria-current={j.id === job?.id ? "true" : undefined} className="block rounded-lg px-3 py-2.5 hover:bg-mist aria-[current=true]:bg-brand-50">
                  <span className="flex items-center justify-between gap-2"><span className="font-medium">{j.name}</span><Badge tone={j.is_published ? "green" : "gray"}>{j.is_published ? "Published" : "Draft"}</Badge></span>
                  <span className="mt-0.5 block text-[12px] text-ink-muted">{j.event}</span>
                  <span className="block text-[12px] text-ink-muted">{plural(j.shifts, "shift")} to come, {plural(j.open, "open place")}</span>
                </Link>
              </li>
            ))}
            {!shown.length && <li className="px-3 py-6 text-center text-[13px] text-ink-muted">{jobs.length ? "No jobs match." : "No jobs yet."}</li>}
          </ul>
        </section>

        {job ? (
          <section className="card min-w-0">
            <div className="card-pad flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-[17px] font-semibold">{job.name}</h2>
                <p className="text-[13px] text-ink-muted">{job.event}{job.location && `, ${job.location}`}</p>
                <div className="mt-2">
                  {job.is_published && job.event_published && <Badge tone="green" icon="check">Visible to donors</Badge>}
                  {job.is_published && !job.event_published && <p className="text-[13px] text-sun-700">Donors cannot see this job until its event is published. <Link href={`/staff/events/${job.event_id}`} className="font-medium underline">Open the event</Link></p>}
                  {!job.is_published && <Badge>Hidden from donors</Badge>}
                </div>
              </div>
              <div className="flex gap-2">
                <form action={publishJobAction}>
                  <input type="hidden" name="id" value={job.id} />
                  <input type="hidden" name="publish" value={String(!job.is_published)} />
                  <button className={`btn-sm ${job.is_published ? "btn-secondary" : "btn-primary"}`}>{job.is_published ? "Unpublish" : "Publish"}</button>
                </form>
                <Link href={`/staff/shifts/jobs/${job.id}`} className="btn-secondary btn-sm">Edit job</Link>
              </div>
              {job.description && <p className="w-full whitespace-pre-line text-[13px] text-ink-soft">{job.description}</p>}
            </div>
            {/* The key closes and clears the form once a shift is added */}
            <details key={`${job.id}-${shifts.length}`} className="border-t border-line px-5 py-4">
              <summary className="cursor-pointer font-medium text-brand-700">Add shift</summary>
              <div className="mt-4"><ShiftForm jobId={job.id} /></div>
            </details>
            <div className="border-t border-line">
              {coming.length ? <ShiftTable shifts={coming} /> : <Empty icon="calendar" title="No shifts have been scheduled" />}
            </div>
            {past.length > 0 && (
              <details className="border-t border-line">
                <summary className="cursor-pointer px-5 py-4 text-[13px] font-medium text-ink-muted">Past shifts ({past.length})</summary>
                <ShiftTable shifts={past} />
              </details>
            )}
          </section>
        ) : (
          <section className="card"><Empty icon="hand" title="Choose or create a job">A job belongs to an event. Its shifts are what volunteers join.</Empty></section>
        )}
      </div>
    </>
  );
}
