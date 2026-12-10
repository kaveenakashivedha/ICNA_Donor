import Link from "next/link";
import type { Metadata } from "next";
import { db } from "~/server/db";
import { activeCampaigns } from "~/server/queries";
import { CampaignCard } from "~/components/campaign-card";
import { Empty } from "~/components/ui";
import { CATEGORY_LABEL } from "~/lib/format";
import { param, qs, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Campaigns" };
export const dynamic = "force-dynamic";

export default async function CampaignsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const orgSlug = param(sp, "org");
  const category = param(sp, "category");
  const organizations = await db.organization.findMany({ where: { isActive: true }, orderBy: { name: "asc" } });
  const org = organizations.find((o) => o.slug === orgSlug);
  const all = await activeCampaigns({ organizationId: org?.id });
  const campaigns = category ? all.filter((c) => c.category === category) : all;
  const categories = [...new Set(all.map((c) => c.category))];

  const chip = (active: boolean) =>
    `inline-flex h-9 items-center rounded-full border px-3.5 text-[13px] font-medium transition-colors ${
      active ? "border-brand-700 bg-brand-700 text-white" : "border-line bg-white text-ink-soft hover:border-ink-faint"
    }`;

  return (
    <div className="container-page py-12">
      <p className="eyebrow">Campaigns & programs</p>
      <h1 className="mt-2 text-[30px] font-bold">Find a cause to support</h1>
      <p className="mt-2 max-w-2xl text-ink-muted">Time-bound appeals and ongoing programs from every member organization. Every gift is receipted by the organization you give to.</p>

      <div className="mt-8 flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          <Link href={`/campaigns${qs({ category })}`} className={chip(!org)}>
            All organizations
          </Link>
          {organizations.map((o) => (
            <Link key={o.id} href={`/campaigns${qs({ org: o.slug, category })}`} className={chip(org?.id === o.id)}>
              {o.name}
            </Link>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/campaigns${qs({ org: orgSlug })}`} className={chip(!category)}>
            All causes
          </Link>
          {categories.map((c) => (
            <Link key={c} href={`/campaigns${qs({ org: orgSlug, category: c })}`} className={chip(category === c)}>
              {CATEGORY_LABEL[c] ?? c}
            </Link>
          ))}
        </div>
      </div>

      {campaigns.length ? (
        <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {campaigns.map((c) => (
            <CampaignCard key={c.id} campaign={c} />
          ))}
        </div>
      ) : (
        <div className="card mt-8">
          <Empty title="No campaigns match" action={<Link href="/campaigns" className="btn-secondary">Show all campaigns</Link>}>
            Try another organization or cause.
          </Empty>
        </div>
      )}
    </div>
  );
}
