import type { Metadata } from "next";
import Link from "next/link";
import { Badge, Empty, Flash, PageHeader, Progress, Stat } from "~/components/ui";
import { VolunteerTabs } from "~/components/volunteer-tabs";
import { ApiError, apiGet } from "~/lib/api";
import { VOLUNTEER, accessToken, requireStaff } from "~/lib/auth";
import { param, qs, type SearchParams } from "~/lib/form";
import { plural } from "~/lib/format";
import { addMonths, lastDay, thisMonth } from "~/lib/volunteering";

export const metadata: Metadata = { title: "Coverage and attendance" };

type Report = {
  open: number;
  confirmed: number;
  to_record: number;
  completed: number;
  no_shows: number;
  hours: number;
  jobs: { id: string; job: string; event: string; shifts: number; places: number; filled: number; open: number }[];
};

export default async function CoveragePage({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff(VOLUNTEER);
  const sp = await searchParams;
  const start = param(sp, "start") || `${thisMonth()}-01`;
  const end = param(sp, "end") || lastDay(addMonths(thisMonth(), 1));
  let report: Report | undefined;
  let refused: string | undefined;
  try {
    report = await apiGet<Report>(`/api/v1/volunteer/manage/report/${qs({ start, end })}`, await accessToken());
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 400)) throw error;
    refused = error.message;
  }
  return (
    <>
      <PageHeader title="Coverage and attendance" description="Which shifts still need people, and who came." />
      <VolunteerTabs current="/staff/shifts/report" />
      <form className="mb-5 flex flex-wrap items-end gap-3">
        <div><label htmlFor="start" className="label">From</label><input id="start" name="start" type="date" required defaultValue={start} className="input" /></div>
        <div><label htmlFor="end" className="label">To</label><input id="end" name="end" type="date" required defaultValue={end} className="input" /></div>
        <button className="btn-secondary">Show</button>
      </form>
      <Flash error={refused} />
      {report && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Stat label="Open places" icon="users" value={report.open} tone={report.open ? "amber" : "white"} sub="On shifts still to come" />
            <Stat label="Confirmed" icon="check" value={report.confirmed} sub="On shifts still to come" />
            <Stat label="Attendance to record" icon="alert" value={report.to_record} tone={report.to_record ? "amber" : "white"} sub="On shifts that started" />
            <Stat label="Completed" icon="checkCircle" value={report.completed} />
            <Stat label="No-shows" icon="x" value={report.no_shows} />
            <Stat label="Hours logged" icon="clock" value={report.hours} />
          </div>
          <div className="table-wrap mt-6">
            {report.jobs.length ? (
              <div className="table-scroll">
                <table className="table">
                  <thead><tr><th>Job</th><th className="text-right">Shifts</th><th>Coverage</th><th>Needs attention</th></tr></thead>
                  <tbody>
                    {report.jobs.map((j) => (
                      <tr key={j.id}>
                        <td><Link href={`/staff/shifts?job=${j.id}`} className="font-medium hover:text-brand-700">{j.job}</Link><p className="text-[12px] text-ink-muted">{j.event}</p></td>
                        <td className="num text-right">{j.shifts}</td>
                        <td className="min-w-40"><p className="num mb-1 text-[13px]">{j.filled} of {j.places}</p><Progress value={j.filled} goal={j.places} /></td>
                        <td>{j.open ? <Badge tone="amber">{plural(j.open, "place")} open</Badge> : <span className="text-ink-muted">None</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <Empty icon="calendar" title="No shifts in this period" />}
          </div>
        </>
      )}
    </>
  );
}
