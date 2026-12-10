import Link from "next/link";
import type { Metadata } from "next";
import { db } from "~/server/db";
import { requireDonor } from "~/server/auth";
import { followAction } from "~/app/actions/portal";
import { Badge, Icon, OrgMark, PageHeader } from "~/components/ui";
import { date, money, plural } from "~/lib/format";

export const metadata: Metadata = { title: "My organizations" };

export default async function OrganizationsPage() {
  const donor = await requireDonor();
  const [orgs, follows, sums, lastGifts] = await Promise.all([
    db.organization.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, include: { _count: { select: { campaigns: { where: { status: "ACTIVE" } } } } } }),
    db.orgFollow.findMany({ where: { donorId: donor.id } }),
    db.donation.groupBy({ by: ["organizationId"], where: { donorId: donor.id, status: "SUCCEEDED" }, _sum: { amountCents: true, feeCoveredCents: true }, _count: { _all: true } }),
    db.donation.groupBy({ by: ["organizationId"], where: { donorId: donor.id, status: "SUCCEEDED" }, _max: { receivedAt: true } }),
  ]);
  const following = new Set(follows.map((f) => f.organizationId));
  const totals = new Map(sums.map((s) => [s.organizationId, { total: (s._sum.amountCents ?? 0) + (s._sum.feeCoveredCents ?? 0), count: s._count._all }]));
  const last = new Map(lastGifts.map((g) => [g.organizationId, g._max.receivedAt]));
  const mine = orgs.filter((o) => following.has(o.id) || totals.has(o.id));
  const others = orgs.filter((o) => !mine.includes(o));

  const Card = ({ o }: { o: (typeof orgs)[number] }) => {
    const t = totals.get(o.id);
    const follows = following.has(o.id);
    return (
      <article id={`org-${o.id}`} className="card flex scroll-mt-24 flex-col p-5">
        <div className="flex items-start gap-3">
          <OrgMark org={o} size={48} />
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">{o.name}</h2>
            <p className="text-[12px] text-ink-muted">{o.city}, {o.region}</p>
          </div>
          {follows && <Badge tone="green" icon="check">Following</Badge>}
        </div>
        <p className="mt-3 line-clamp-3 text-[13px] text-ink-muted">{o.description}</p>
        {t && (
          <dl className="num mt-4 grid grid-cols-2 gap-3 rounded-lg bg-canvas p-3 text-[13px]">
            <div>
              <dt className="text-[12px] text-ink-muted">You've given</dt>
              <dd className="font-semibold">{money(t.total)}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-ink-muted">Last gift</dt>
              <dd className="font-semibold">{date(last.get(o.id))}</dd>
            </div>
          </dl>
        )}
        <div className="mt-auto flex flex-wrap gap-2 pt-4">
          <Link href={`/portal/give?org=${o.slug}`} className="btn-primary btn-sm">
            <Icon name="heart" size={14} /> Give
          </Link>
          <Link href={`/campaigns?org=${o.slug}`} className="btn-secondary btn-sm">{plural(o._count.campaigns, "campaign")}</Link>
          <form action={followAction} className="ml-auto">
            <input type="hidden" name="organizationId" value={o.id} />
            <input type="hidden" name="intent" value={follows ? "unfollow" : "follow"} />
            <button type="submit" className="btn-ghost btn-sm">{follows ? "Unfollow" : "Follow"}</button>
          </form>
        </div>
      </article>
    );
  };

  return (
    <>
      <PageHeader title="My organizations" description="Nonprofits you give to or follow. Follow an organization to see its campaigns and events first." />
      {mine.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {mine.map((o) => (
            <Card key={o.id} o={o} />
          ))}
        </div>
      )}
      {others.length > 0 && (
        <>
          <h2 className="mb-3 mt-10 text-[15px] font-semibold">Discover more organizations</h2>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {others.map((o) => (
              <Card key={o.id} o={o} />
            ))}
          </div>
        </>
      )}
    </>
  );
}
