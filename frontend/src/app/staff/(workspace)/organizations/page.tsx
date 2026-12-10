import Link from "next/link";
import type { Metadata } from "next";
import { db } from "~/server/db";
import { ADMIN, requireStaff } from "~/server/auth";
import { yearRange } from "~/server/queries";
import { Badge, Flash, Icon, OrgMark, PageHeader } from "~/components/ui";
import { money } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Organizations" };

export default async function OrganizationsPage({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff(ADMIN);
  const sp = await searchParams;
  const year = new Date().getFullYear();
  const [orgs, sums] = await Promise.all([
    db.organization.findMany({
      orderBy: { name: "asc" },
      include: { _count: { select: { campaigns: { where: { status: "ACTIVE" } }, designations: { where: { isActive: true } }, followers: true, staff: true } } },
    }),
    db.donation.groupBy({ by: ["organizationId"], where: { status: "SUCCEEDED", receivedAt: yearRange(year) }, _sum: { amountCents: true, feeCoveredCents: true } }),
  ]);
  const raised = new Map(sums.map((s) => [s.organizationId, (s._sum.amountCents ?? 0) + (s._sum.feeCoveredCents ?? 0)]));

  return (
    <>
      <PageHeader title="Organizations" description="Every nonprofit on the platform shares one donor identity. Donors can give to any of them from a single portal." actions={<Link href="/staff/organizations/new" className="btn-primary"><Icon name="plus" size={15} /> Onboard organization</Link>} />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <div className="grid gap-4 md:grid-cols-2">
        {orgs.map((o) => (
          <Link key={o.id} href={`/staff/organizations/${o.id}`} className="card card-pad group flex gap-4 transition hover:border-brand-200 hover:shadow-lift">
            <OrgMark org={o} size={48} />
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="truncate font-semibold group-hover:text-brand-700">{o.name}</h2>
                  <p className="truncate text-[12px] text-ink-muted">{o.legalName} · EIN {o.taxId}</p>
                </div>
                {!o.isActive && <Badge tone="gray">Inactive</Badge>}
              </div>
              <dl className="mt-4 grid grid-cols-3 gap-2 text-[12px]">
                <div><dt className="text-ink-muted">Raised {year}</dt><dd className="num mt-0.5 text-[15px] font-semibold">{money(raised.get(o.id) ?? 0)}</dd></div>
                <div><dt className="text-ink-muted">Live campaigns</dt><dd className="num mt-0.5 text-[15px] font-semibold">{o._count.campaigns}</dd></div>
                <div><dt className="text-ink-muted">Followers</dt><dd className="num mt-0.5 text-[15px] font-semibold">{o._count.followers}</dd></div>
              </dl>
            </div>
          </Link>
        ))}
      </div>
    </>
  );
}
