import type { Metadata } from "next";
import { db } from "~/server/db";
import { VOLUNTEER, requireStaff } from "~/server/auth";
import { EventForm } from "~/components/staff-forms";
import { Flash, PageHeader } from "~/components/ui";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "New event" };

export default async function NewEventPage({ searchParams }: { searchParams: SearchParams }) {
  const staff = await requireStaff(VOLUNTEER);
  const sp = await searchParams;
  const orgs = await db.organization.findMany({ where: { isActive: true }, orderBy: { name: "asc" } });
  return (
    <>
      <PageHeader back={{ href: "/staff/events", label: "Events" }} title="New event" />
      <Flash error={param(sp, "error")} />
      <div className="max-w-3xl"><EventForm orgs={orgs} locked={Boolean(staff.organizationId)} /></div>
    </>
  );
}
