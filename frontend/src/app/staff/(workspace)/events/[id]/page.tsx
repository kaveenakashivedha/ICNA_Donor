import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteEventAction } from "~/actions/volunteering";
import { Flash, Icon, PageHeader } from "~/components/ui";
import { EventForm } from "~/components/volunteer-forms";
import { ApiError, apiGet } from "~/lib/api";
import { VOLUNTEER, accessToken, requireStaff } from "~/lib/auth";
import { param, type SearchParams } from "~/lib/form";
import { plural } from "~/lib/format";
import type { StaffEvent } from "~/lib/volunteering";

export const metadata: Metadata = { title: "Event" };

export default async function EventPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  await requireStaff(VOLUNTEER);
  const sp = await searchParams;
  const event = await apiGet<StaffEvent>(`/api/v1/events/manage/${encodeURIComponent((await params).id)}/`, await accessToken()).catch((error) => {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  });
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader back={{ href: "/staff/events", label: "Events" }} title={event.name} description={plural(event.jobs, "volunteer job")} actions={<Link href={`/staff/shifts/jobs/new?event=${event.id}`} className="btn-secondary"><Icon name="plus" size={15} /> Add a volunteer job</Link>} />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <EventForm event={event} />
      {event.jobs === 0 && (
        <details className="mt-4">
          <summary className="cursor-pointer text-[13px] font-medium text-ink-muted">Delete this event</summary>
          <form action={deleteEventAction} className="mt-3"><input type="hidden" name="id" value={event.id} /><button className="btn-danger btn-sm">Delete for good</button></form>
        </details>
      )}
    </div>
  );
}
