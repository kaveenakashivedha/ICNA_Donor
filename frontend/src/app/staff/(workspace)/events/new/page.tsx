import type { Metadata } from "next";
import { PageHeader } from "~/components/ui";
import { EventForm } from "~/components/volunteer-forms";
import { VOLUNTEER, requireStaff } from "~/lib/auth";

export const metadata: Metadata = { title: "New event" };

export default async function NewEventPage() {
  await requireStaff(VOLUNTEER);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader back={{ href: "/staff/events", label: "Events" }} title="New event" />
      <EventForm />
    </div>
  );
}
