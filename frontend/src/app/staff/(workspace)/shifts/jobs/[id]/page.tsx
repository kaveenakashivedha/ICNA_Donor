import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { deleteJobAction } from "~/actions/volunteering";
import { Flash, PageHeader } from "~/components/ui";
import { JobForm } from "~/components/volunteer-forms";
import { apiGet } from "~/lib/api";
import { VOLUNTEER, accessToken, requireStaff } from "~/lib/auth";
import { param, type SearchParams } from "~/lib/form";
import type { Job, StaffEvent } from "~/lib/volunteering";

export const metadata: Metadata = { title: "Edit job" };

export default async function JobPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  await requireStaff(VOLUNTEER);
  const { id } = await params;
  const sp = await searchParams;
  const token = await accessToken();
  const [jobs, events] = await Promise.all([
    apiGet<{ results: Job[] }>("/api/v1/volunteer/manage/", token),
    apiGet<{ results: StaffEvent[] }>("/api/v1/events/manage/", token),
  ]);
  const job = jobs.results.find((j) => j.id === id);
  if (!job) notFound();
  // Its own event may be over, so it is not among the upcoming ones
  const own = { id: job.event_id, name: job.event };
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader back={{ href: `/staff/shifts?job=${job.id}`, label: "Volunteer administration" }} title={job.name} />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <JobForm job={job} events={[own, ...events.results.filter((e) => e.id !== own.id)]} />
      <details className="mt-4">
        <summary className="cursor-pointer text-[13px] font-medium text-ink-muted">Delete this job</summary>
        <p className="mt-2 text-[13px] text-ink-muted">Only a job without shifts can be deleted.</p>
        <form action={deleteJobAction} className="mt-3"><input type="hidden" name="id" value={job.id} /><button className="btn-danger btn-sm">Delete for good</button></form>
      </details>
    </div>
  );
}
