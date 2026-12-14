// @ts-nocheck
import { ADMIN, requireStaff } from "~/lib/auth";
import type { Metadata } from "next";
import { OrganizationForm } from "~/components/staff-forms";
import { Flash, PageHeader } from "~/components/ui";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Onboard organization" };

export default async function NewOrganizationPage({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff(ADMIN);
  const sp = await searchParams;
  return (
    <>
      <PageHeader back={{ href: "/staff/organizations", label: "Organizations" }} title="Onboard an organization" description="A general fund designation is created automatically. Add campaigns and staff once it's saved." />
      <Flash error={param(sp, "error")} />
      <div className="max-w-3xl"><OrganizationForm /></div>
    </>
  );
}
