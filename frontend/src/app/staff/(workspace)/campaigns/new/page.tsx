import type { Metadata } from "next";
import { db } from "~/server/db";
import { ADMIN, requireStaff } from "~/server/auth";
import { CampaignForm } from "~/components/staff-forms";
import { Flash, PageHeader } from "~/components/ui";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "New campaign" };

export default async function NewCampaignPage({ searchParams }: { searchParams: SearchParams }) {
  const staff = await requireStaff(ADMIN);
  const sp = await searchParams;
  const orgs = await db.organization.findMany({ where: { isActive: true }, orderBy: { name: "asc" } });
  return (
    <>
      <PageHeader back={{ href: "/staff/campaigns", label: "Campaigns" }} title="New campaign" />
      <Flash error={param(sp, "error")} />
      <div className="max-w-3xl"><CampaignForm orgs={orgs} locked={Boolean(staff.organizationId)} /></div>
    </>
  );
}
