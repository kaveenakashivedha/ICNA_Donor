import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { db } from "~/server/db";
import { ADMIN, requireStaff } from "~/server/auth";
import { campaignRaised } from "~/server/queries";
import { postCampaignUpdateAction } from "~/app/actions/staff";
import { CampaignForm } from "~/components/staff-forms";
import { Field, Flash, Icon, PageHeader, Progress, Stat, StatusBadge } from "~/components/ui";
import { date, money, percent, plural } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Campaign" };

export default async function CampaignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const staff = await requireStaff(ADMIN);
  const sp = await searchParams;
  const id = Number((await params).id);
  const campaign = Number.isInteger(id) ? await db.campaign.findUnique({ where: { id }, include: { organization: true, updates: { orderBy: { postedAt: "desc" } } } }) : null;
  if (!campaign) notFound();
  const [orgs, raisedMap, recent] = await Promise.all([
    db.organization.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    campaignRaised([campaign.id]),
    db.donation.findMany({ where: { campaignId: campaign.id, status: "SUCCEEDED" }, include: { donor: true }, orderBy: { receivedAt: "desc" }, take: 6 }),
  ]);
  const r = raisedMap.get(campaign.id)!;

  return (
    <>
      <PageHeader
        back={{ href: "/staff/campaigns", label: "Campaigns" }}
        title={<span className="flex items-center gap-3">{campaign.title}<StatusBadge status={campaign.status} /></span>}
        description={campaign.organization.name}
        actions={campaign.status === "ACTIVE" && <Link href={`/campaigns/${campaign.slug}`} className="btn-secondary" target="_blank"><Icon name="external" size={15} /> View public page</Link>}
      />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <div className="mb-6 grid gap-4 md:grid-cols-3">
        <Stat label="Raised" icon="heart" tone="green" value={money(r.raised)} sub={campaign.goalCents ? `${percent(r.raised, campaign.goalCents)}% of ${money(campaign.goalCents)}` : "Ongoing program"} />
        <Stat label="Donors" icon="users" value={r.donors} sub={`${plural(campaign.updates.length, "update")} posted`} />
        <Stat label="Runs" icon="calendar" value={date(campaign.startsAt)} sub={campaign.endsAt ? `until ${date(campaign.endsAt)}` : "No end date"} />
      </div>
      {campaign.goalCents ? <div className="mb-6"><Progress value={r.raised} goal={campaign.goalCents} color={campaign.organization.color} /></div> : null}
      <div className="grid gap-6 xl:grid-cols-[1.3fr_1fr]">
        <CampaignForm campaign={campaign} orgs={orgs} locked={Boolean(staff.organizationId)} />
        <div className="space-y-6">
          <section className="card card-pad">
            <h2 className="text-[15px] font-semibold">Post an update</h2>
            <p className="mt-1 text-[13px] text-ink-muted">Shown on the campaign page and sent to the portal of every donor who gave.</p>
            <form action={postCampaignUpdateAction} className="mt-4 space-y-3">
              <input type="hidden" name="campaignId" value={campaign.id} />
              <Field label="Headline" name="title" required placeholder="First 500 meal kits delivered" />
              <div>
                <label htmlFor="update-body" className="label">Update</label>
                <textarea id="update-body" name="body" rows={4} required className="input" />
              </div>
              <button className="btn-primary">Post and notify donors</button>
            </form>
            <ol className="mt-6 space-y-4 border-t border-line pt-4">
              {campaign.updates.map((u) => (
                <li key={u.id}>
                  <p className="text-[12px] text-ink-muted">{date(u.postedAt, "long")}</p>
                  <p className="text-[13px] font-medium">{u.title}</p>
                  <p className="mt-1 line-clamp-3 text-[13px] text-ink-soft">{u.body}</p>
                </li>
              ))}
              {!campaign.updates.length && <li className="text-[13px] text-ink-muted">No updates yet.</li>}
            </ol>
          </section>
          <section className="card card-pad">
            <h2 className="text-[15px] font-semibold">Latest gifts</h2>
            <ul className="mt-3 divide-y divide-line text-[13px]">
              {recent.map((d) => (
                <li key={d.id} className="flex justify-between gap-3 py-2.5">
                  <Link href={`/staff/donations/${d.reference}`} className="hover:text-brand-700">{d.isAnonymous ? "Anonymous" : `${d.donor.firstName} ${d.donor.lastName}`}<span className="block text-[12px] text-ink-muted">{date(d.receivedAt)}</span></Link>
                  <span className="num font-medium">{money(d.amountCents + d.feeCoveredCents)}</span>
                </li>
              ))}
              {!recent.length && <li className="py-2 text-ink-muted">No gifts yet.</li>}
            </ul>
          </section>
        </div>
      </div>
    </>
  );
}
