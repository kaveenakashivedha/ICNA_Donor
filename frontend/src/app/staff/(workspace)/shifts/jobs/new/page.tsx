import type { Metadata } from "next";
import Link from "next/link";
import { Empty, PageHeader } from "~/components/ui";
import { JobForm } from "~/components/volunteer-forms";
import { apiGet } from "~/lib/api";
import { VOLUNTEER, accessToken, requireStaff } from "~/lib/auth";
import { param, type SearchParams } from "~/lib/form";
import type { StaffEvent } from "~/lib/volunteering";

export const metadata: Metadata = { title: "Create job" };

export default async function NewJobPage({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff(VOLUNTEER);
  const { results } = await apiGet<{ results: StaffEvent[] }>("/api/v1/events/manage/", await accessToken());
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader back={{ href: "/staff/shifts", label: "Volunteer administration" }} title="Create job" description="Add its shifts afterwards." />
      {results.length
        ? <JobForm events={results} eventId={param(await searchParams, "event")} />
        : <div className="card"><Empty icon="calendar" title="Create an event first" action={<Link href="/staff/events/new" className="btn-primary">New event</Link>}>Every volunteer job belongs to an event.</Empty></div>}
    </div>
  );
}
