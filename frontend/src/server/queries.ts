import { db } from "~/server/db";

export async function campaignRaised(ids: number[]) {
  if (!ids.length) return new Map<number, { raised: number; donors: number }>();
  const sums = await db.donation.groupBy({
    by: ["campaignId"],
    where: { campaignId: { in: ids }, status: "SUCCEEDED" },
    _sum: { amountCents: true, feeCoveredCents: true },
  });
  const donors = await db.donation.findMany({
    where: { campaignId: { in: ids }, status: "SUCCEEDED" },
    distinct: ["campaignId", "donorId"],
    select: { campaignId: true },
  });
  const map = new Map<number, { raised: number; donors: number }>();
  for (const id of ids) map.set(id, { raised: 0, donors: 0 });
  for (const s of sums) if (s.campaignId) map.get(s.campaignId)!.raised = (s._sum.amountCents ?? 0) + (s._sum.feeCoveredCents ?? 0);
  for (const d of donors) if (d.campaignId) map.get(d.campaignId)!.donors++;
  return map;
}

export async function activeCampaigns(opts: { organizationId?: number; take?: number } = {}) {
  const campaigns = await db.campaign.findMany({
    where: { status: "ACTIVE", organization: { isActive: true }, ...(opts.organizationId ? { organizationId: opts.organizationId } : {}) },
    include: { organization: true },
    orderBy: [{ featured: "desc" }, { startsAt: "desc" }],
    take: opts.take,
  });
  const raised = await campaignRaised(campaigns.map((c) => c.id));
  return campaigns.map((c) => ({ ...c, ...raised.get(c.id)! }));
}

export function yearRange(year: number) {
  return { gte: new Date(year, 0, 1), lt: new Date(year + 1, 0, 1) };
}

export async function donorTotals(donorId: number, year: number) {
  const [thisYear, lastYear, lifetime] = await Promise.all(
    [yearRange(year), yearRange(year - 1), undefined].map((range) =>
      db.donation.aggregate({
        where: { donorId, status: "SUCCEEDED", ...(range ? { receivedAt: range } : {}) },
        _sum: { amountCents: true, feeCoveredCents: true },
        _count: { _all: true },
      }),
    ),
  );
  const total = (a: typeof thisYear) => (a!._sum.amountCents ?? 0) + (a!._sum.feeCoveredCents ?? 0);
  return {
    thisYear: total(thisYear),
    thisYearCount: thisYear!._count._all,
    lastYear: total(lastYear),
    lifetime: total(lifetime),
    lifetimeCount: lifetime!._count._all,
  };
}

export async function donorImpact(donorId: number, year?: number) {
  const gifts = await db.donation.findMany({
    where: { donorId, status: "SUCCEEDED", ...(year ? { receivedAt: yearRange(year) } : {}) },
    select: { amountCents: true, feeCoveredCents: true, campaign: { select: { category: true } }, organization: { select: { id: true, name: true, color: true, icon: true } } },
  });
  const byCategory = new Map<string, number>();
  const byOrg = new Map<number, { org: { id: number; name: string; color: string; icon: string }; total: number; count: number }>();
  for (const g of gifts) {
    const amount = g.amountCents + g.feeCoveredCents;
    const cat = g.campaign?.category ?? "COMMUNITY";
    byCategory.set(cat, (byCategory.get(cat) ?? 0) + amount);
    const entry = byOrg.get(g.organization.id) ?? { org: g.organization, total: 0, count: 0 };
    entry.total += amount;
    entry.count++;
    byOrg.set(g.organization.id, entry);
  }
  return {
    categories: [...byCategory.entries()].map(([category, total]) => ({ category, total })).sort((a, b) => b.total - a.total),
    organizations: [...byOrg.values()].sort((a, b) => b.total - a.total),
  };
}
