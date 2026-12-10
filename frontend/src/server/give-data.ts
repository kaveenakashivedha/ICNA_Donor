import { db } from "~/server/db";
import type { GiveOrg } from "~/components/give-form";

export async function giveOrgs(): Promise<GiveOrg[]> {
  const orgs = await db.organization.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
    include: {
      designations: { where: { isActive: true }, orderBy: { sortOrder: "asc" } },
      campaigns: { where: { status: "ACTIVE" }, orderBy: [{ featured: "desc" }, { title: "asc" }] },
    },
  });
  return orgs
    .filter((o) => o.designations.length > 0)
    .map((o) => ({
      id: o.id,
      slug: o.slug,
      name: o.name,
      color: o.color,
      feePercent: Number(o.feePercent),
      feeFixedCents: o.feeFixedCents,
      designations: o.designations.map((d) => ({ id: d.id, name: d.name, description: d.description, taxDeductible: d.taxDeductible })),
      campaigns: o.campaigns.map((c) => ({ id: c.id, slug: c.slug, title: c.title })),
    }));
}

export async function giftSummary(reference: string, donorId?: number) {
  return db.donation.findFirst({
    where: { reference, status: "SUCCEEDED", ...(donorId ? { donorId } : {}) },
    include: { organization: true, campaign: true, designation: true, plan: true, receipt: true, donor: { select: { email: true, firstName: true } } },
  });
}
