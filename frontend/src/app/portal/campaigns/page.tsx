import type { Metadata } from "next";
import { db } from "~/server/db";
import { requireDonor } from "~/server/auth";
import { activeCampaigns } from "~/server/queries";
import { CampaignCard } from "~/components/campaign-card";
import { PageHeader } from "~/components/ui";

export const metadata: Metadata = { title: "Campaigns" };

export default async function PortalCampaignsPage() {
  const donor = await requireDonor();
  const [campaigns, follows] = await Promise.all([activeCampaigns(), db.orgFollow.findMany({ where: { donorId: donor.id } })]);
  const followed = new Set(follows.map((f) => f.organizationId));
  const sorted = [...campaigns].sort((a, b) => Number(followed.has(b.organizationId)) - Number(followed.has(a.organizationId)));
  return (
    <>
      <PageHeader title="Campaigns" description="Appeals and programs from every organization on Kindred. Organizations you follow come first." />
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {sorted.map((c) => (
          <CampaignCard key={c.id} campaign={c} />
        ))}
      </div>
    </>
  );
}
