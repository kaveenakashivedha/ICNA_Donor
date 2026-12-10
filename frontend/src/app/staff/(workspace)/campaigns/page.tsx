import Link from "next/link";
import type { Metadata } from "next";
import { db } from "~/server/db";
import { ADMIN, requireStaff } from "~/server/auth";
import { campaignRaised } from "~/server/queries";
import { Badge, Flash, Icon, PageHeader, Progress, StatusBadge } from "~/components/ui";
import { CATEGORY_LABEL, date, money, percent, plural } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Campaigns" };

const TABS = [
  { key: "ACTIVE", label: "Active" },
  { key: "DRAFT", label: "Drafts" },
  { key: "CLOSED", label: "Closed" },
] as const;

export default async function StaffCampaignsPage({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff(ADMIN);
  const sp = await searchParams;
  const tab = TABS.find((t) => t.key === param(sp, "status"))?.key ?? "ACTIVE";
  const [campaigns, counts] = await Promise.all([
    db.campaign.findMany({ where: { status: tab }, include: { organization: true, _count: { select: { updates: true } } }, orderBy: [{ featured: "desc" }, { startsAt: "desc" }] }),
    db.campaign.groupBy({ by: ["status"], _count: true }),
  ]);
  const raised = await campaignRaised(campaigns.map((c) => c.id));
  const count = new Map(counts.map((c) => [c.status, c._count]));

  return (
    <>
      <PageHeader title="Campaigns" description="Appeals and ongoing programs donors can give to. Updates you post notify every donor who gave." actions={<Link href="/staff/campaigns/new" className="btn-primary"><Icon name="plus" size={15} /> New campaign</Link>} />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <nav className="mb-3 flex gap-1" aria-label="Campaign status">
        {TABS.map((t) => (
          <Link key={t.key} href={`/staff/campaigns?status=${t.key}`} aria-current={tab === t.key ? "page" : undefined} className={`btn btn-sm ${tab === t.key ? "bg-brand-700 text-white" : "btn-secondary"}`}>
            {t.label} <span className="num opacity-70">{count.get(t.key) ?? 0}</span>
          </Link>
        ))}
      </nav>
      <div className="table-wrap">
        <div className="table-scroll">
          <table className="table">
            <thead><tr><th>Campaign</th><th>Cause</th><th className="min-w-[200px]">Progress</th><th className="text-right">Donors</th><th>Dates</th><th>Status</th></tr></thead>
            <tbody>
              {campaigns.map((c) => {
                const r = raised.get(c.id)!;
                return (
                  <tr key={c.id}>
                    <td>
                      <Link href={`/staff/campaigns/${c.id}`} className="font-medium hover:text-brand-700">{c.title}</Link>
                      {c.featured && <span className="ml-2"><Badge tone="green">Featured</Badge></span>}
                      <p className="text-[12px] text-ink-muted">{c.organization.name} · {plural(c._count.updates, "update")}</p>
                    </td>
                    <td className="text-ink-soft">{CATEGORY_LABEL[c.category] ?? c.category}</td>
                    <td>
                      <p className="num text-[13px]"><span className="font-semibold">{money(r.raised)}</span>{c.goalCents ? <span className="text-ink-muted"> of {money(c.goalCents)} · {percent(r.raised, c.goalCents)}%</span> : <span className="text-ink-muted"> raised</span>}</p>
                      {c.goalCents ? <div className="mt-1.5"><Progress value={r.raised} goal={c.goalCents} color={c.organization.color} /></div> : null}
                    </td>
                    <td className="num text-right">{r.donors}</td>
                    <td className="whitespace-nowrap text-[12px] text-ink-muted">{date(c.startsAt)}{c.endsAt ? ` – ${date(c.endsAt)}` : " · ongoing"}</td>
                    <td><StatusBadge status={c.status} /></td>
                  </tr>
                );
              })}
              {!campaigns.length && <tr><td colSpan={6} className="py-10 text-center text-ink-muted">Nothing here yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
